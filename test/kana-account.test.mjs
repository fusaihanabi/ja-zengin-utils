import assert from "node:assert/strict"
import { test } from "node:test"
import {
  formatAccountNumber, formatCorporateAbbreviation, isAccountNumber, isBankCode, isBranchCode,
  isZenginKanaCharacter, normalizeZenginKana, validateBankAccount, validateZenginKana,
} from "../dist/index.js"
import { sampleTransfer } from "../docs/sample.mjs"

test("normalization is explicit and reports replacements with original UTF-16 offsets", () => {
  const result = normalizeZenginKana("Ａがっぽー・ｶ゙🙂ｚ")
  assert.equal(result.value, "Aｶﾞﾂﾎﾟ-.ｶﾞ🙂Z")
  assert.deepEqual(result.changes, [
    { index: 0, before: "Ａ", after: "A" }, { index: 1, before: "が", after: "ｶﾞ" },
    { index: 2, before: "っ", after: "ﾂ" }, { index: 3, before: "ぽ", after: "ﾎﾟ" },
    { index: 4, before: "ー", after: "-" }, { index: 5, before: "・", after: "." },
    { index: 7, before: "゙", after: "ﾞ" }, { index: 10, before: "ｚ", after: "Z" },
  ])
  assert.deepEqual(result.validation, { ok: false, byteLength: null, issues: [{ code: "invalid_character", index: 10 }] })
})

test("normalization leaves unconfirmed readings, compatibility characters and spaces alone", () => {
  const result = normalizeZenginKana(" 株式会社㍿①ßﾃﾞﾓ  ")
  assert.equal(result.value, " 株式会社㍿①ßﾃﾞﾓ  ")
  assert.deepEqual(result.changes, [])
  assert.equal(result.validation.ok, false)
  const options = { expandSmallKana: false, replaceLongVowelMark: false, replaceMiddleDot: false }
  assert.equal(normalizeZenginKana("ャー・", options).value, "ｬー・")
})

test("voice marks consume separate bytes, with no truncation", () => {
  assert.deepEqual(validateZenginKana("ｶﾞﾊﾟ", { maxBytes: 4 }), { ok: true, byteLength: 4 })
  assert.deepEqual(normalizeZenginKana("ガパ", { maxBytes: 3 }).validation, {
    ok: false, byteLength: 4, issues: [{ code: "field_overflow", expected: 3, actual: 4 }],
  })
  assert.deepEqual(validateZenginKana("   ", { allowEmpty: false }).issues, [{ code: "required_field" }])
  assert.equal(validateZenginKana("ｱ", { maxBytes: -1 }).issues[0].code, "invalid_option")
})

test("account names, branch names, and EDI have distinct character repertoires", () => {
  assert.equal(validateZenginKana("ｦ (ｶ).A-").ok, true)
  assert.equal(validateZenginKana("ｦ (ｶ).A-", { profile: "branchName" }).ok, false)
  assert.equal(validateZenginKana("ｦ", { profile: "kiraboshiRecipient" }).ok, false)
  assert.equal(validateZenginKana("A/｢B｣\\C", { profile: "edi" }).ok, true)
  assert.equal(validateZenginKana("A/｢B｣\\C").ok, false)
  for (const character of ["", "AB", "ｬ", "ｰ", "･", "a", "\n", "🙂", ",", "\ud800"]) {
    assert.equal(isZenginKanaCharacter(character), false)
  }
  assert.equal(isZenginKanaCharacter("ﾊ"), true)
  assert.equal(isZenginKanaCharacter("A", "toString"), false)
})

test("corporate tokens require an explicit type and placement", () => {
  assert.equal(formatCorporateAbbreviation("株式会社", "start"), "ｶ)")
  assert.equal(formatCorporateAbbreviation("合同会社", "middle"), "(ﾄﾞ)")
  assert.equal(formatCorporateAbbreviation("営業所", "end"), "(ｴｲ")
  assert.equal(formatCorporateAbbreviation("未確認種別", "end"), undefined)
})

test("account identifiers remain exact ASCII strings and padding is opt-in", () => {
  assert.ok(isBankCode("0000"))
  assert.ok(isBranchCode("000"))
  assert.ok(isAccountNumber("0000002"))
  assert.equal(isBankCode(0), false)
  assert.equal(isBranchCode("00\n"), false)
  assert.equal(isAccountNumber("００００００２"), false)
  assert.deepEqual(formatAccountNumber("02"), { ok: true, value: "0000002" })
  for (const number of [2, "0-2", "2\n", "", "12345678"]) assert.equal(formatAccountNumber(number).ok, false)
})

test("account validation returns safe field issues and applies the chosen deposit policy", () => {
  const account = sampleTransfer.records[0].recipient
  assert.equal(validateBankAccount(account).ok, true)
  assert.deepEqual(validateBankAccount({ ...account, accountNumber: "0-002", recipientName: "非公開" })
    .issues.map(({ code, field }) => [code, field]), [
    ["invalid_format", "accountNumber"], ["invalid_character", "recipientName"],
    ["invalid_character", "recipientName"], ["invalid_character", "recipientName"],
  ])
  assert.equal(validateBankAccount({ ...account, depositType: "9" }).issues[0].code, "invalid_deposit_type")
  assert.equal(validateBankAccount({ ...account, depositType: "9" }, { profile: "kiraboshi-business-net" }).ok, true)
  assert.equal(validateBankAccount({ ...account, recipientName: "ﾃﾞﾓ " }).issues[0].code, "invalid_padding")
})
