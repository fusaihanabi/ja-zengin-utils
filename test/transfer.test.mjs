import assert from "node:assert/strict"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import {
  createZenginFile, createZenginRecord, inspectZenginFile, inspectZenginStream, MAX_TOTAL_AMOUNT, MAX_TRANSFER_AMOUNT,
  parseZenginFile, parseZenginRecord,
  normalizeZenginKana, summarizeZenginFile, validateBankAccount, validateRecipientName, validateZenginFile,
  ZENGIN_RECORD_LENGTH, zenginRecordLayouts,
} from "../dist/index.js"
import { sampleTransfer } from "../docs/sample.mjs"

const { header, records } = sampleTransfer
const [first, second] = records
const kiraboshi = { profile: "kiraboshi-business-net" }
const ascii = value => Buffer.from(value, "ascii")
const bytesFrom = (...parts) => Uint8Array.from(Buffer.concat(parts.map(part => typeof part === "string" ? ascii(part) : part)))
function ok(result) {
  assert.equal(result.ok, true, JSON.stringify(result.issues))
  return result.value
}
function issues(result) {
  assert.equal(result.ok, false)
  return result.issues
}
function updated(record, offset, value) {
  const next = record.slice()
  next.set(typeof value === "string" ? ascii(value) : value, offset)
  return next
}

// Independently assembled from the published field widths and single-byte byte chart.
const headerBytes = bytesFrom("12100000000021", Buffer.from("b629c3ded3b9b2d8", "hex"),
  " ".repeat(32), "04250000", " ".repeat(15), "000", " ".repeat(15), "10000001", " ".repeat(17))
const detailBytes = bytesFrom("20000", " ".repeat(15), "000", " ".repeat(15), "000010000002",
  Buffer.from("c3ded320b6c5", "hex"), " ".repeat(24), "00000125000",
  "DEMO000001", " ".repeat(10), "7", " ".repeat(8))
const secondBytes = bytesFrom("20000", " ".repeat(15), "000", " ".repeat(15), "000020000003",
  Buffer.from("cadfb2dbc2c420bbddccdfd9", "hex"), " ".repeat(18), "00000048000",
  "TEST/002", " ".repeat(12), "7Y", " ".repeat(7))
const trailerBytes = bytesFrom("8000002000000017300", " ".repeat(101))
const endBytes = bytesFrom("9", " ".repeat(119))
const golden = bytesFrom(headerBytes, detailBytes, secondBytes, trailerBytes, endBytes)

test("fixed-width golden file has exact wire bytes and round-trips metadata and leading zeros", () => {
  for (const bytes of [headerBytes, detailBytes, secondBytes, trailerBytes, endBytes]) assert.equal(bytes.length, 120)
  assert.deepEqual(ok(createZenginFile(sampleTransfer)), golden)
  const parsed = ok(parseZenginFile(golden))
  assert.deepEqual(parsed.header, header)
  assert.deepEqual(parsed.records, records.map(record => ({ ...record, transferClassification: "7" })))
  assert.deepEqual(parsed.trailer, { type: "trailer", count: 2, totalAmount: 17300n })
  assert.deepEqual(parsed.framing, { lineEnding: "none", finalNewline: false, eof: false })
  assert.deepEqual(ok(createZenginFile(parsed, parsed.framing)), golden)
  assert.deepEqual(ok(summarizeZenginFile(parsed)), { count: 2, totalAmount: 17300n })
  assert.deepEqual(validateZenginFile(golden), { ok: true, value: undefined })
})

test("single-record I/O handles every record type and rejects wrong lengths", () => {
  for (const record of [headerBytes, detailBytes, trailerBytes, endBytes]) {
    const parsed = ok(parseZenginRecord(record))
    assert.deepEqual(ok(createZenginRecord(parsed)), record)
  }
  for (const bytes of [endBytes.subarray(1), bytesFrom(endBytes, " ")]) {
    assert.deepEqual(issues(parseZenginRecord(bytes)), [
      { code: "invalid_length", recordNumber: 1, byteOffset: 0, expected: 120, actual: bytes.length },
    ])
  }
  assert.equal(ZENGIN_RECORD_LENGTH, 120)
  assert.equal(zenginRecordLayouts.data.recipientName.offset, 50)
})

test("name and code fields at their maximum widths stop at their published byte boundaries", () => {
  const bankName = "ｶﾞ".repeat(7) + "A"
  const branchName = "ﾊﾟ".repeat(7) + "B"
  const payerName = "ﾃﾞ".repeat(20)
  const recipientName = "ﾌﾟ".repeat(15)
  const originator = { ...header.originator, bankCode: "0123", branchCode: "045", accountNumber: "0006789" }
  const head = ok(createZenginRecord({ ...header, payerName, originator, bankName, branchName }))
  assert.deepEqual(head.subarray(14, 54), bytesFrom(Buffer.from("c3de".repeat(20), "hex")))
  assert.deepEqual(head.subarray(54, 62), bytesFrom("04250123"))
  assert.deepEqual(head.subarray(62, 77), bytesFrom(Buffer.from("b6de".repeat(7), "hex"), "A"))
  assert.deepEqual(head.subarray(77, 80), bytesFrom("045"))
  assert.deepEqual(head.subarray(80, 95), bytesFrom(Buffer.from("cadf".repeat(7), "hex"), "B"))
  assert.deepEqual(head.subarray(95, 104), bytesFrom("10006789 "))
  const detail = ok(createZenginRecord({
    ...first, bankName, branchName, recipient: { ...first.recipient, recipientName },
    reference: { type: "customer", code1: "1234567890", code2: "ABCDEFGHIJ" },
  }))
  assert.deepEqual(detail.subarray(50, 80), bytesFrom(Buffer.from("ccdf".repeat(15), "hex")))
  assert.deepEqual(detail.subarray(80, 113), bytesFrom("000001250001234567890ABCDEFGHIJ7 "))
  assert.deepEqual(detail.subarray(113, 120), bytesFrom(" ".repeat(7)))
  assert.deepEqual(ok(createZenginRecord(ok(parseZenginRecord(head)))), head)
  assert.deepEqual(ok(createZenginRecord(ok(parseZenginRecord(detail)))), detail)
})

test("numeric and reserved padding are checked at the first offending byte", () => {
  for (const [record, offset, value, field] of [
    [headerBytes, 5, " ", "payerCode"], [detailBytes, 46, " ", "accountNumber"],
    [detailBytes, 38, "1", "clearingHouseCode"], [detailBytes, 90, "2", "newCode"],
    [trailerBytes, 21, "X", "reserved"], [endBytes, 119, "0", "reserved"],
  ]) {
    const [issue] = issues(parseZenginRecord(updated(record, offset, value)))
    assert.equal(issue.code, "invalid_padding")
    assert.equal(issue.field, field)
    assert.equal(issue.byteOffset, offset)
  }
  assert.equal(issues(parseZenginRecord(updated(detailBytes, 50, " "))).some(issue => issue.code === "invalid_padding"), true)
  assert.equal(issues(parseZenginRecord(updated(detailBytes, 50, " ".repeat(30))))[0].code, "required_field")
  assert.equal(issues(parseZenginRecord(updated(detailBytes, 45, "X")))[0].field, "accountNumber")
})

test("transfer type, deposit type, calendar and account format errors are distinct", () => {
  assert.equal(issues(parseZenginRecord(updated(headerBytes, 1, "11")))[0].code, "unsupported_transfer_type")
  assert.equal(issues(parseZenginRecord(updated(headerBytes, 0, "5")))[0].code, "invalid_record_type")
  assert.equal(issues(parseZenginRecord(updated(detailBytes, 42, "8")))[0].code, "invalid_deposit_type")
  assert.equal(issues(createZenginRecord({ ...header, transferDate: "0230" }))[0].code, "invalid_date")
  assert.equal(createZenginRecord({ ...header, transferDate: "0229" }).ok, true)
  assert.equal(issues(createZenginRecord({ ...first, recipient: { ...first.recipient, accountNumber: 2 } }))[0].field, "accountNumber")
  assert.equal(issues(createZenginRecord({ ...first, recipient: { ...first.recipient, accountNumber: "00000002" } }))[0].code, "field_overflow")
})

test("UTF-8, UTF-16 BOM, EBCDIC and double-byte Shift_JIS are rejected", () => {
  for (const prefix of [[0xef, 0xbb, 0xbf], [0xff, 0xfe], [0xfe, 0xff], [0, 0, 0xfe, 0xff]]) {
    assert.equal(issues(parseZenginFile(bytesFrom(Uint8Array.from(prefix), golden)))[0].code, "unsupported_encoding")
  }
  assert.equal(issues(parseZenginRecord(updated(headerBytes, 3, "1")))[0].code, "unsupported_encoding")
  assert.equal(issues(parseZenginRecord(updated(headerBytes, 0, Uint8Array.of(0xf1))))[0].code, "unsupported_encoding")
  for (const bad of [Buffer.from("ﾃﾞ", "utf8"), Uint8Array.of(0x83, 0x65)]) {
    const [issue] = issues(parseZenginFile(updated(golden, 170, bad)))
    assert.deepEqual([issue.code, issue.recordNumber, issue.recordType, issue.field, issue.byteOffset],
      ["unsupported_encoding", 2, "data", "recipientName", 170])
  }
})

test("JIS names and EDI distinguish the yen byte, kana marks and ambiguous source encodings", () => {
  const candidate = normalizeZenginKana("￥ｶﾞﾊﾟ", { profile: "edi" })
  assert.equal(candidate.value, "\\ｶﾞﾊﾟ")
  const bytes = ok(createZenginRecord({ ...second, reference: { type: "edi", information: candidate.value } }))
  assert.deepEqual([...bytes.subarray(91, 96)], [0x5c, 0xb6, 0xde, 0xca, 0xdf])
  assert.equal(ok(parseZenginRecord(bytes)).reference.information, candidate.value)
  assert.equal(issues(parseZenginRecord(updated(detailBytes, 50, [0x5c])))[0].code, "invalid_character")
  const ambiguous = Buffer.from("µ", "utf8")
  assert.deepEqual([...ambiguous], [0xc2, 0xb5])
  const record = ok(parseZenginRecord(updated(detailBytes, 50, ambiguous)))
  assert.ok(record.recipient.recipientName.startsWith("ﾂｵ"))
})

test("binary entry points accept byte views and reject text and non-byte containers", () => {
  const padded = bytesFrom("**", golden, "**")
  assert.equal(parseZenginFile(padded.subarray(2, -2)).ok, true)
  assert.equal(parseZenginFile(Buffer.from(golden)).ok, true)
  const otherRealm = runInNewContext("new Uint8Array(bytes)", { bytes: endBytes })
  assert.equal(parseZenginRecord(otherRealm).ok, true)
  const wide = new Uint16Array(endBytes)
  Object.defineProperty(wide, Symbol.toStringTag, { value: "Uint8Array" })
  for (const input of [Buffer.from(endBytes).toString("ascii"), Array.from(endBytes), wide, endBytes.buffer, null]) {
    assert.equal(issues(parseZenginRecord(input))[0].code, "invalid_format")
    assert.equal(issues(parseZenginFile(input))[0].code, "invalid_format")
  }
  assert.equal(issues(parseZenginFile(golden, { profile: null }))[0].code, "invalid_option")
})

test("record diagnostics contain field metadata without the original financial values", () => {
  const bad = { ...first, recipient: { ...first.recipient, accountNumber: "006-777", recipientName: "秘密名義" } }
  const result = issues(createZenginFile({ header, records: [bad] }, { lineEnding: "crlf" }))
  assert.equal(result[0].recordNumber, 2)
  assert.equal(result[0].byteOffset, 168)
  assert.doesNotMatch(JSON.stringify(result), /006-777|秘密名義|秘密/)
})

test("text creation and account diagnostics report UTF-16 input indexes", () => {
  const detail = { ...first, recipient: { ...first.recipient, recipientName: "A😀*" } }
  const file = { header, records: [detail] }
  for (const [result, byteOffset] of [
    [validateRecipientName(detail.recipient.recipientName), undefined],
    [validateBankAccount(detail.recipient), undefined],
    [createZenginRecord(detail), 50],
    [createZenginFile(file), 170],
    [createZenginFile(file, { lineEnding: "crlf" }), 172],
  ]) {
    const diagnostics = issues(result)
    assert.deepEqual(diagnostics.map(issue => [issue.code, issue.field, issue.inputIndex, issue.byteOffset]), [
      ["invalid_character", "recipientName", 1, byteOffset],
      ["invalid_character", "recipientName", 3, byteOffset],
    ])
    assert.doesNotMatch(JSON.stringify(diagnostics), /😀|\*/u)
  }
})

test("recipient name preflight matches account, record and file validation in both profiles", () => {
  const thirtyBytes = "ｶﾞ".repeat(15)
  for (const [recipientName, chibaOutcome, kiraboshiOutcome] of [
    [" ABC", "invalid_padding", 4],
    ["ABC ", "invalid_padding", "invalid_padding"],
    ["A B", 3, 3],
    ["A/B", "invalid_character", 3],
    ["ｦ", 1, "invalid_character"],
    ["", "required_field", "required_field"],
    ["   ", "required_field", "required_field"],
    [thirtyBytes, 30, 30],
    [thirtyBytes + "A", "field_overflow", "field_overflow"],
    [null, "invalid_format", "invalid_format"],
  ]) {
    const detail = { ...first, recipient: { ...first.recipient, recipientName } }
    for (const [options, outcome] of [[{ profile: "chiba-web-eb" }, chibaOutcome], [kiraboshi, kiraboshiOutcome]]) {
      const name = validateRecipientName(recipientName, options)
      const account = validateBankAccount(detail.recipient, options)
      const record = createZenginRecord(detail, options)
      const file = createZenginFile({ header, records: [detail] }, options)
      if (typeof outcome === "number") {
        assert.deepEqual(ok(name), { byteLength: outcome })
        assert.equal(account.ok, true)
        assert.equal(ok(parseZenginRecord(ok(record), options)).recipient.recipientName, recipientName)
        assert.equal(ok(parseZenginFile(ok(file), options)).records[0].recipient.recipientName, recipientName)
      } else {
        const nameIssues = issues(name)
        assert.deepEqual(nameIssues.map(({ code, field }) => [code, field]), [[outcome, "recipientName"]])
        assert.deepEqual(issues(account), nameIssues)
        for (const result of [record, file]) {
          assert.deepEqual(issues(result).map(({ recordNumber, recordType, byteOffset, ...issue }) => issue), nameIssues)
        }
      }
    }
  }
})

test("recipient name validation uses the default bank profile and reports input positions", () => {
  assert.deepEqual(validateRecipientName("A B"), { ok: true, value: { byteLength: 3 } })
  const [invalid] = issues(validateRecipientName("/A"))
  assert.deepEqual(invalid, { code: "invalid_character", field: "recipientName", expected: "accountName", inputIndex: 0 })
  assert.deepEqual(issues(validateRecipientName("A", { profile: "accountName" })), [{ code: "invalid_option", field: "profile" }])
})

test("input indexes are present for EDI text and omitted on overflow and parsing", () => {
  const [ediIssue] = issues(createZenginRecord({ ...second, reference: { type: "edi", information: "*AB" } }))
  assert.deepEqual([ediIssue.code, ediIssue.field, ediIssue.inputIndex, ediIssue.byteOffset], ["invalid_character", "ediInformation", 0, 91])

  const detail = { ...first, recipient: { ...first.recipient, recipientName: "A".repeat(31) } }
  const [overflow] = issues(createZenginRecord(detail))
  assert.equal(overflow.code, "field_overflow")
  assert.equal(Object.hasOwn(overflow, "inputIndex"), false)

  const [readIssue] = issues(parseZenginFile(updated(golden, 170, "AB*")))
  assert.deepEqual([readIssue.code, readIssue.field, readIssue.byteOffset], ["invalid_character", "recipientName", 172])
  assert.equal(Object.hasOwn(readIssue, "inputIndex"), false)
})

test("amount and count use positive bigint detail amounts and enforce wire widths", () => {
  assert.equal(ok(parseZenginRecord(ok(createZenginRecord({ ...first, amount: MAX_TRANSFER_AMOUNT })))).amount, MAX_TRANSFER_AMOUNT)
  for (const amount of [0n, -1n, 1, 1.5, "1"]) assert.equal(issues(createZenginRecord({ ...first, amount }))[0].code, "invalid_amount")
  assert.equal(issues(parseZenginRecord(updated(detailBytes, 80, "0000000000")))[0].code, "invalid_amount")
  assert.equal(issues(createZenginRecord({ ...first, amount: MAX_TRANSFER_AMOUNT + 1n }))[0].code, "field_overflow")
  assert.equal(createZenginRecord({ type: "trailer", count: 999999, totalAmount: MAX_TOTAL_AMOUNT }).ok, true)
  assert.equal(issues(createZenginRecord({ type: "trailer", count: 1000000, totalAmount: MAX_TOTAL_AMOUNT }))[0].field, "count")
  assert.equal(issues(createZenginRecord({ type: "trailer", count: 1, totalAmount: MAX_TOTAL_AMOUNT + 1n }))[0].field, "totalAmount")
})

test("file generation detects a total beyond the trailer width while summaries stay exact", () => {
  const records = Array.from({ length: 101 }, () => ({ ...first, amount: MAX_TRANSFER_AMOUNT }))
  assert.equal(ok(summarizeZenginFile({ records })).totalAmount, 101n * MAX_TRANSFER_AMOUNT)
  const [issue] = issues(createZenginFile({ header, records }))
  assert.deepEqual([issue.code, issue.field, issue.recordNumber, issue.byteOffset], ["field_overflow", "totalAmount", 103, 12247])
  assert.equal(issues(summarizeZenginFile({ records: [{ ...first, amount: -1n }] }))[0].code, "invalid_amount")
})

test("text overflow and noncanonical input are rejected before writing any bytes", () => {
  assert.equal(createZenginRecord({ ...first, recipient: { ...first.recipient, recipientName: "ﾃﾞ".repeat(15) } }).ok, true)
  for (const [name, code] of [["ﾃﾞ".repeat(15) + "A", "field_overflow"], [" デモ", "invalid_character"], ["ﾃﾞﾓ ", "invalid_padding"]]) {
    assert.equal(issues(createZenginRecord({ ...first, recipient: { ...first.recipient, recipientName: name } }))[0].code, code)
  }
  assert.equal(issues(createZenginRecord({ ...header, payerName: "ｱ".repeat(41) }))[0].field, "payerName")
})

test("omitted optional fields default while explicit null values fail validation", () => {
  const invalidRecords = [
    [{ ...header, bankName: null }, "bankName"],
    [{ ...header, branchName: null }, "branchName"],
    [{ ...first, bankName: null }, "bankName"],
    [{ ...first, transferClassification: null }, "transferClassification"],
    [{ ...first, reference: { type: "customer", code1: null } }, "customerCode1"],
  ]
  for (const [record, field] of invalidRecords) {
    assert.deepEqual(issues(createZenginRecord(record)).map(issue => [issue.code, issue.field]), [["invalid_format", field]])
  }
  assert.equal(issues(createZenginFile({ header, records: null }))[0].field, "records")
  assert.equal(issues(summarizeZenginFile({ records: null }))[0].field, "records")
})

test("EDI and customer references share bytes with a checked discriminator", () => {
  assert.equal(ok(parseZenginRecord(detailBytes)).reference.code1, "DEMO000001")
  assert.equal(ok(parseZenginRecord(secondBytes)).reference.information, "TEST/002")
  assert.equal(issues(parseZenginRecord(updated(secondBytes, 112, "N")))[0].code, "invalid_reference")
  assert.equal(issues(createZenginRecord({ ...second, reference: { type: "edi", information: "A,B" } }))[0].code, "invalid_character")
  assert.equal(issues(createZenginRecord({ ...second, reference: { type: "edi", information: "TEST", code1: "DEMO" } }))[0].code, "invalid_reference")
  const withSymbols = { ...second, reference: { type: "edi", information: " TEST/｢A｣\\B" } }
  const bytes = ok(createZenginRecord(withSymbols))
  assert.equal(bytes[100], 0x5c)
  assert.equal(ok(parseZenginRecord(bytes)).reference.information, withSymbols.reference.information)
})

test("every EDI character round-trips against the platform Shift_JIS decoder", async () => {
  const { zenginKanaProfiles } = await import("../dist/index.js")
  const decoder = new TextDecoder("shift_jis", { fatal: true })
  for (const character of zenginKanaProfiles.edi) {
    const information = character + "X"
    const bytes = ok(createZenginRecord({ ...second, reference: { type: "edi", information } }))
    assert.equal(decoder.decode(bytes.subarray(91, 93)), information)
    assert.equal(ok(parseZenginRecord(bytes)).reference.information, information)
  }
})

test("file structure checks missing sections, order, and duplicate structural records", () => {
  for (const [parts, code] of [
    [[], "missing_record"], [[headerBytes], "missing_record"], [[headerBytes, detailBytes], "missing_record"],
    [[headerBytes, detailBytes, trailerBytes], "missing_record"], [[headerBytes, trailerBytes, endBytes], "record_order"],
    [[detailBytes, headerBytes, trailerBytes, endBytes], "record_order"],
    [[headerBytes, headerBytes, detailBytes, trailerBytes, endBytes], "duplicate_record"],
    [[headerBytes, detailBytes, trailerBytes, trailerBytes, endBytes], "duplicate_record"],
    [[golden, endBytes], "duplicate_record"],
  ]) assert.equal(issues(parseZenginFile(bytesFrom(...parts)))[0].code, code)
  assert.equal(issues(createZenginFile({ header, records: [] }))[0].code, "missing_record")
  assert.equal(issues(createZenginFile({ header, records: Array(1000000) }))[0].code, "field_overflow")
  assert.equal(issues(parseZenginFile(golden.subarray(0, -1)))[0].code, "invalid_length")
})

test("trailer count and amount mismatches are independently reported", () => {
  const wrong = updated(golden, 361, "000003000000017301")
  assert.deepEqual(issues(validateZenginFile(wrong)).map(({ code, byteOffset }) => [code, byteOffset]),
    [["count_mismatch", 361], ["amount_mismatch", 367]])
  assert.equal(issues(validateZenginFile(updated(golden, 361, "000003")))[0].code, "count_mismatch")
  assert.equal(issues(validateZenginFile(updated(golden, 367, "000000017301")))[0].code, "amount_mismatch")
})

test("file inspection reports verified totals and framing without retaining record details", () => {
  for (const writeOptions of [
    {},
    { lineEnding: "crlf", finalNewline: true },
    { ...kiraboshi, lineEnding: "none", finalNewline: true, finalLineEnding: "lf", eof: true },
    { ...kiraboshi, lineEnding: "mixed", recordSeparators: ["crlf", "none", "lf", "cr"],
      finalNewline: true, finalLineEnding: "cr", eof: true },
  ]) {
    const bytes = ok(createZenginFile(sampleTransfer, writeOptions))
    const readOptions = { profile: writeOptions.profile }
    const parsed = ok(parseZenginFile(bytes, readOptions))
    const { count, totalAmount } = parsed.trailer
    const { recordSeparators, ...framing } = parsed.framing
    assert.deepEqual(ok(inspectZenginFile(bytes, readOptions)), { count, totalAmount, framing })
  }
})

test("file inspection and validation preserve diagnostic details and order", () => {
  const mixed = ok(createZenginFile(sampleTransfer, {
    ...kiraboshi, lineEnding: "mixed", recordSeparators: ["crlf", "crlf", "lf", "crlf"],
    finalNewline: true, finalLineEnding: "cr", eof: true,
  }))
  for (const [bytes, options, codes] of [
    ["text", {}, ["invalid_format"]],
    [golden, { profile: "unknown" }, ["invalid_option"]],
    [golden.subarray(0, -1), {}, ["invalid_length"]],
    [golden.subarray(0, -ZENGIN_RECORD_LENGTH), {}, ["missing_record"]],
    [bytesFrom(headerBytes, trailerBytes, endBytes), {}, ["record_order"]],
    [bytesFrom(golden, endBytes), {}, ["duplicate_record"]],
    [updated(golden, 170, "*"), {}, ["invalid_character"]],
    [updated(golden, 361, "000003000000017301"), {}, ["count_mismatch", "amount_mismatch"]],
    [golden, { ...kiraboshi, finalNewline: "require" }, ["invalid_line_ending"]],
    [mixed, { ...kiraboshi, lineEnding: "crlf" }, ["invalid_line_ending"]],
    [mixed, { ...kiraboshi, finalNewline: "forbid" }, ["invalid_line_ending"]],
    [mixed, { ...kiraboshi, eof: "forbid" }, ["invalid_eof"]],
    [mixed.subarray(0, -1), { ...kiraboshi, eof: "require" }, ["invalid_eof"]],
  ]) {
    const parsed = parseZenginFile(bytes, options)
    assert.deepEqual(issues(parsed).map(issue => issue.code), codes)
    assert.deepEqual(validateZenginFile(bytes, options), parsed)
    assert.deepEqual(inspectZenginFile(bytes, options), parsed)
  }
})

async function* chunks(...parts) {
  yield* parts
}

test("stream inspection matches byte inspection at every split position", async () => {
  const crlf = ok(createZenginFile(sampleTransfer, { lineEnding: "crlf", finalNewline: true }))
  const mixed = ok(createZenginFile(sampleTransfer, {
    ...kiraboshi, lineEnding: "mixed", recordSeparators: ["none", "crlf", "cr", "lf"],
    finalNewline: true, finalLineEnding: "crlf", eof: true,
  }))
  const empty = new Uint8Array(0)
  for (const [bytes, options] of [
    [empty, {}], [golden, {}], [crlf, {}],
    [mixed, { ...kiraboshi, finalNewline: "require", eof: "require" }],
    [mixed.subarray(0, -1), { ...kiraboshi, eof: "require" }],
    [bytesFrom(mixed, "X"), kiraboshi], [bytesFrom(mixed, Uint8Array.of(0x1a)), kiraboshi],
    [bytesFrom(golden, endBytes), {}], [bytesFrom(golden, endBytes.subarray(0, -1)), {}],
    [bytesFrom(Uint8Array.of(0, 0, 0xfe, 0xff), golden), {}],
    [crlf.subarray(0, ZENGIN_RECORD_LENGTH + 1), { lineEnding: "crlf" }],
    [golden.subarray(0, -1), {}], [updated(golden, 170, "*"), {}],
    [updated(golden, 361, "000003000000017301"), {}],
  ]) {
    const expected = inspectZenginFile(bytes, options)
    for (let offset = 0; offset <= bytes.length; offset++) {
      const actual = await inspectZenginStream(chunks(bytes.subarray(0, offset), empty, bytes.subarray(offset)), options)
      assert.deepEqual(actual, expected, `split at byte ${offset}`)
    }
  }
})

test("stream inspection handles one-byte chunks and buffers reused by the producer", async () => {
  const bytes = ok(createZenginFile(sampleTransfer, {
    ...kiraboshi, lineEnding: "crlf", finalNewline: true, finalLineEnding: "lf", eof: true,
  }))
  for (const size of [1, 37]) {
    async function* reusedChunks() {
      const chunk = Buffer.alloc(size)
      for (let offset = 0; offset < bytes.length; offset += size) {
        const part = bytes.subarray(offset, offset + size)
        chunk.set(part)
        yield chunk.subarray(0, part.length)
      }
    }
    assert.deepEqual(await inspectZenginStream(reusedChunks(), kiraboshi), inspectZenginFile(bytes, kiraboshi))
  }
})

test("stream inspection closes early on format errors and distinguishes source errors", async () => {
  assert.equal(issues(await inspectZenginStream([golden]))[0].code, "invalid_format")
  assert.deepEqual(issues(await inspectZenginStream(chunks(golden.subarray(0, 7), "text"))), [
    { code: "invalid_format", expected: "Uint8Array", byteOffset: 7 },
  ])

  let opened = false
  async function* unopened() { opened = true; yield golden }
  assert.equal(issues(await inspectZenginStream(unopened(), { lineEnding: "lf" }))[0].code, "invalid_option")
  assert.equal(opened, false)

  let closed = false
  async function* malformed() {
    try {
      yield updated(golden, 170, "*")
      assert.fail("The remainder of the source should not be requested")
    } finally {
      closed = true
    }
  }
  assert.equal(issues(await inspectZenginStream(malformed()))[0].code, "invalid_character")
  assert.equal(closed, true)

  async function* withBom() {
    yield Uint8Array.of(0xff, 0xfe)
    assert.fail("A complete BOM can be rejected before requesting more bytes")
  }
  assert.equal(issues(await inspectZenginStream(withBom()))[0].code, "unsupported_encoding")

  const error = new Error("read failed after the end record")
  async function* interrupted() { yield golden; throw error }
  await assert.rejects(inspectZenginStream(interrupted()), caught => caught === error)
})

test("framing variants round-trip with explicit final newline and EOF policies", () => {
  const endings = { none: [], crlf: [13, 10], cr: [13], lf: [10] }
  for (const [lineEnding, separator] of Object.entries(endings)) {
    for (const finalNewline of lineEnding === "none" ? [false] : [false, true]) {
      for (const eof of [false, true]) {
        const options = { ...kiraboshi, lineEnding, finalNewline, eof }
        const bytes = ok(createZenginFile(sampleTransfer, options))
        assert.deepEqual([...bytes.subarray(120, 120 + separator.length)], separator)
        const parsed = ok(parseZenginFile(bytes, {
          ...kiraboshi, finalNewline: finalNewline ? "require" : "forbid", eof: eof ? "require" : "forbid",
        }))
        assert.deepEqual(parsed.framing, { lineEnding, finalNewline, eof })
        assert.deepEqual(ok(createZenginFile(parsed, { ...kiraboshi, ...parsed.framing })), bytes)
      }
    }
  }
})

test("Kiraboshi auto parsing preserves mixed separators and a distinct end-record newline", () => {
  const options = {
    ...kiraboshi, lineEnding: "mixed", recordSeparators: ["none", "crlf", "lf", "cr"],
    finalNewline: true, finalLineEnding: "lf", eof: true,
  }
  const bytes = ok(createZenginFile(sampleTransfer, options))
  const decoded = ok(parseZenginFile(bytes, kiraboshi))
  const { profile, ...framing } = options
  assert.deepEqual(decoded.framing, framing)
  assert.deepEqual(ok(createZenginFile(decoded, { profile, ...decoded.framing })), bytes)
  assert.equal(issues(parseZenginFile(bytes, { profile, lineEnding: "none" }))[0].code, "invalid_line_ending")
  assert.equal(issues(createZenginFile(sampleTransfer, { ...options, recordSeparators: [] }))[0].field, "recordSeparators")
  assert.equal(issues(createZenginFile(sampleTransfer, { ...options, profile: "chiba-web-eb" }))[0].field, "lineEnding")
  const noInterRecordNewline = ok(createZenginFile(sampleTransfer, { profile, finalNewline: true, finalLineEnding: "cr" }))
  assert.deepEqual(ok(parseZenginFile(noInterRecordNewline, { profile })).framing,
    { lineEnding: "none", finalNewline: true, finalLineEnding: "cr", eof: false })
})

test("late separator changes validate and preserve all parsed boundaries", () => {
  const data = { header, records: Array(20).fill(first) }
  const framing = {
    lineEnding: "mixed", recordSeparators: [...Array(data.records.length + 1).fill("crlf"), "lf"],
    finalNewline: true, finalLineEnding: "cr", eof: true,
  }
  const bytes = ok(createZenginFile(data, { ...kiraboshi, ...framing }))
  const options = { ...kiraboshi, finalNewline: "require", eof: "require" }
  assert.deepEqual(validateZenginFile(bytes, options), { ok: true, value: undefined })
  const parsed = ok(parseZenginFile(bytes, options))
  assert.equal(parsed.records.length, data.records.length)
  assert.deepEqual(parsed.framing, framing)
  assert.deepEqual(ok(createZenginFile(parsed, { ...kiraboshi, ...parsed.framing })), bytes)
})

test("Kiraboshi explicit inter-record separators permit an independent final newline", () => {
  for (const lineEnding of ["none", "crlf"]) {
    const bytes = ok(createZenginFile(sampleTransfer, { ...kiraboshi, lineEnding, finalNewline: true, finalLineEnding: "lf" }))
    const readOptions = { ...kiraboshi, lineEnding }
    for (const finalNewline of ["allow", "require"]) {
      const parsed = ok(parseZenginFile(bytes, { ...readOptions, finalNewline }))
      assert.deepEqual(parsed.framing, { lineEnding, finalNewline: true, finalLineEnding: "lf", eof: false })
      assert.deepEqual(ok(createZenginFile(parsed, { ...kiraboshi, ...parsed.framing })), bytes)
    }
    const [forbidden] = issues(validateZenginFile(bytes, { ...readOptions, finalNewline: "forbid" }))
    assert.deepEqual([forbidden.code, forbidden.recordType, forbidden.byteOffset], ["invalid_line_ending", "end", bytes.length - 1])
  }

  const [missing] = issues(parseZenginFile(golden, { ...kiraboshi, lineEnding: "none", finalNewline: "require" }))
  assert.deepEqual([missing.code, missing.recordType, missing.byteOffset], ["invalid_line_ending", "end", golden.length])
})

test("Chiba requires a final newline to match the inter-record separator", () => {
  const bytes = ok(createZenginFile(sampleTransfer, { lineEnding: "crlf" }))
  const [different] = issues(parseZenginFile(bytesFrom(bytes, "\n"), { lineEnding: "crlf" }))
  assert.deepEqual([different.code, different.recordType, different.byteOffset], ["invalid_line_ending", "end", bytes.length])
  assert.equal(issues(parseZenginFile(bytesFrom(golden, "\r\n"), { lineEnding: "none" }))[0].code, "invalid_line_ending")
  assert.equal(issues(parseZenginFile(golden, { lineEnding: "none", finalNewline: "require" }))[0].code, "invalid_option")
})

test("unexpected, unsupported, interior and extra separators and EOF markers are rejected", () => {
  const crlf = ok(createZenginFile(sampleTransfer, { lineEnding: "crlf", finalNewline: true }))
  assert.equal(parseZenginFile(crlf, { lineEnding: "crlf", finalNewline: "require" }).ok, true)
  assert.equal(issues(parseZenginFile(crlf, { finalNewline: "forbid" }))[0].code, "invalid_line_ending")
  assert.equal(issues(parseZenginFile(bytesFrom(crlf.subarray(0, 242), "\n", crlf.subarray(244)), { ...kiraboshi, lineEnding: "crlf" }))[0].code, "invalid_line_ending")
  assert.equal(issues(parseZenginFile(updated(golden, 25, "\n")))[0].code, "invalid_length")
  assert.equal(issues(parseZenginFile(bytesFrom(golden, Uint8Array.of(0x1a))))[0].code, "invalid_eof")
  assert.equal(issues(parseZenginFile(bytesFrom(golden, " "), kiraboshi))[0].code, "trailing_data")
  assert.equal(issues(parseZenginFile(bytesFrom(golden, Uint8Array.of(0x1a, 0x1a)), kiraboshi))[0].code, "invalid_eof")
  assert.equal(issues(parseZenginFile(bytesFrom(headerBytes, Uint8Array.of(0x1a), golden.subarray(120)), kiraboshi))[0].code, "invalid_eof")
  assert.equal(issues(parseZenginFile(golden, { ...kiraboshi, eof: "require" }))[0].code, "invalid_eof")
  assert.equal(issues(createZenginFile(sampleTransfer, { lineEnding: "lf" }))[0].code, "invalid_option")
  assert.equal(issues(parseZenginFile(bytesFrom(headerBytes, "\n", golden.subarray(120))))[0].code, "invalid_line_ending")
})

test("profiles control payer name requirement and recipient codes and symbols", () => {
  const headerWithoutPayer = { ...header, payerName: "" }
  assert.equal(issues(createZenginRecord(headerWithoutPayer))[0].code, "required_field")
  assert.equal(createZenginRecord(headerWithoutPayer, kiraboshi).ok, true)
  const detail = { ...first, recipient: { ...first.recipient, depositType: "9", recipientName: "ｶ/A" } }
  const bytes = ok(createZenginRecord(detail, kiraboshi))
  assert.equal(ok(parseZenginRecord(bytes, kiraboshi)).transferClassification, "0")
  assert.equal(ok(parseZenginRecord(updated(bytes, 111, "7"), kiraboshi)).transferClassification, "7")
  assert.equal(issues(parseZenginRecord(bytes))[0].code, "invalid_deposit_type")
  assert.equal(issues(parseZenginFile(golden, { profile: "unknown" }))[0].code, "invalid_option")
})

test("Kiraboshi preserves leading space in C names and applies trailing space padding", () => {
  const payerName = " ﾃﾞﾓ"
  const recipientName = " ﾊﾟｲﾛﾂﾄ"
  const bankName = " ﾃﾞﾓ"
  const detail = {
    ...first, bankName, recipient: { ...first.recipient, recipientName },
    reference: { type: "customer", code1: " Dｱ8" },
  }
  const fileBytes = ok(createZenginFile({ header: { ...header, payerName }, records: [detail] }, kiraboshi))
  const parsed = ok(parseZenginFile(fileBytes, kiraboshi))
  assert.equal(fileBytes[14], 0x20)
  assert.equal(fileBytes[170], 0x20)
  assert.deepEqual([...fileBytes.subarray(211, 216)], [0x20, 0x44, 0xb1, 0x38, 0x20])
  assert.equal(parsed.header.payerName, payerName)
  assert.equal(parsed.records[0].recipient.recipientName, recipientName)
  assert.equal(parsed.records[0].bankName, bankName)
  assert.deepEqual(ok(createZenginFile(parsed, { ...kiraboshi, ...parsed.framing })), fileBytes)
  assert.equal(validateBankAccount(detail.recipient, kiraboshi).ok, true)
  assert.equal(issues(validateBankAccount(detail.recipient))[0].code, "invalid_padding")
  assert.equal(issues(validateBankAccount({ ...detail.recipient, recipientName: recipientName + " " }, kiraboshi))[0].code,
    "invalid_padding")
  assert.equal(issues(createZenginRecord({ ...detail, recipient: { ...detail.recipient, recipientName: "   " } }, kiraboshi))
    .find(issue => issue.field === "recipientName").code, "required_field")
})

test("file diagnostics identify the end boundary and the unmet newline rule", () => {
  const missing = issues(parseZenginFile(golden, { ...kiraboshi, finalNewline: "require" }))[0]
  assert.deepEqual(missing, {
    code: "invalid_line_ending", expected: "final newline", actual: "none", recordType: "end", recordNumber: 5, byteOffset: 600,
  })
  const framed = ok(createZenginFile(sampleTransfer, { lineEnding: "crlf", finalNewline: true }))
  const forbidden = issues(parseZenginFile(framed, { finalNewline: "forbid" }))[0]
  assert.deepEqual(forbidden, {
    code: "invalid_line_ending", expected: "none", actual: "crlf", recordType: "end", recordNumber: 5, byteOffset: 608,
  })
  const shifted = bytesFrom("**", updated(framed, 201, "\n"), "**").subarray(2, -2)
  const interior = issues(parseZenginFile(shifted))[0]
  assert.deepEqual([interior.code, interior.recordType, interior.recordNumber, interior.byteOffset], ["invalid_length", "data", 2, 201])
})
