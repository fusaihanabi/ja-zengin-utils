import { hasDigitWidth, recipientNameRules, validateTransferText } from "./account.js"
import type { BankAccount, RecipientBankAccount, TransferTextRules } from "./account.js"
import { decodeJisByte, encodeJisText, hasUnicodeBom, isByteArray } from "./encoding.js"
import { failure, success } from "./errors.js"
import type { RecordType, ZenginErrorCode, ZenginIssue, ZenginResult } from "./errors.js"
import { ZENGIN_RECORD_LENGTH, zenginRecordLayouts } from "./layout.js"
import type { ZenginFieldLayout } from "./layout.js"
import { getProfile } from "./profiles.js"
import type { TransferClassification, ZenginProfileDefinition, ZenginRecordOptions } from "./profiles.js"

export interface ZenginHeaderRecord {
  readonly type: "header"
  readonly payerCode: string
  readonly payerName: string
  /** Month and day as MMDD. */
  readonly transferDate: string
  readonly originator: BankAccount
  readonly bankName?: string
  readonly branchName?: string
}

export type TransferReference =
  | { readonly type: "customer"; readonly code1?: string; readonly code2?: string; readonly information?: never }
  | { readonly type: "edi"; readonly information: string; readonly code1?: never; readonly code2?: never }

export interface ZenginDataRecord {
  readonly type: "data"
  readonly recipient: RecipientBankAccount
  readonly amount: bigint
  readonly bankName?: string
  readonly branchName?: string
  readonly transferClassification?: TransferClassification
  readonly reference?: TransferReference
}

export interface ZenginTrailerRecord {
  readonly type: "trailer"
  readonly count: number
  readonly totalAmount: bigint
}

export interface ZenginEndRecord {
  readonly type: "end"
}

export type ZenginRecord = ZenginHeaderRecord | ZenginDataRecord | ZenginTrailerRecord | ZenginEndRecord

const recordTypeBytes = Object.freeze({ header: 0x31, data: 0x32, trailer: 0x38, end: 0x39 })
export const MAX_TRANSFER_AMOUNT = 9_999_999_999n
export const MAX_TOTAL_AMOUNT = 999_999_999_999n
export const MAX_TRANSFER_COUNT = 999_999

export function getRecordType(byte: number): RecordType | undefined {
  switch (byte) {
    case recordTypeBytes.header: return "header"
    case recordTypeBytes.data: return "data"
    case recordTypeBytes.trailer: return "trailer"
    case recordTypeBytes.end: return "end"
  }
}

interface RecordLocation {
  readonly recordNumber: number
  readonly byteOffset: number
}

const standalone = { recordNumber: 1, byteOffset: 0 }

function isTransferDate(value: string): boolean {
  if (!hasDigitWidth(value, 4)) return false
  const month = Number(value.slice(0, 2))
  const day = Number(value.slice(2, 4))
  const daysPerMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return month >= 1 && month <= 12 && day >= 1 && day <= daysPerMonth[month - 1]
}

class RecordFields {
  readonly issues: ZenginIssue[] = []

  constructor(
    readonly bytes: Uint8Array,
    readonly reading: boolean,
    readonly type: RecordType,
    readonly location: RecordLocation,
  ) {}

  issue(field: ZenginFieldLayout, code: ZenginErrorCode,
    details: Pick<ZenginIssue, "expected" | "actual" | "inputIndex"> = {}, index = 0): void {
    this.issues.push({ ...details, code, recordType: this.type, recordNumber: this.location.recordNumber,
      field: field.name, byteOffset: this.location.byteOffset + field.offset + index })
  }

  read(field: ZenginFieldLayout): string | undefined {
    let value = ""
    for (let index = 0; index < field.length; index++) {
      const character = decodeJisByte(this.bytes[field.offset + index])
      if (character === undefined) {
        this.issue(field, "unsupported_encoding", { expected: "single-byte JIS data", actual: "disallowed byte" }, index)
        return undefined
      }
      value += character
    }
    return value
  }

  literal(field: ZenginFieldLayout, value: string, code: ZenginErrorCode = "invalid_padding"): void {
    if (!this.reading) {
      encodeJisText(this.bytes, field.offset, value)
      return
    }
    const actual = this.read(field)
    if (actual !== undefined && actual !== value) {
      const index = [...actual].findIndex((character, offset) => character !== value.charAt(offset))
      this.issue(field, code, { expected: value.trim() || "ASCII spaces", actual: "different bytes" }, index)
    }
  }

  digits(field: ZenginFieldLayout, input?: string): string {
    const value = this.reading ? this.read(field) : input
    if (value === undefined && this.reading) return ""
    if (typeof value !== "string" || !hasDigitWidth(value, field.length)) {
      const index = typeof value === "string" ? value.search(/\D/) : -1
      if (typeof value === "string" && index === -1 && value.length > field.length) {
        this.issue(field, "field_overflow", { expected: field.length, actual: value.length })
        return ""
      }
      this.issue(field, this.reading && index >= 0 && value?.charAt(index) === " " ? "invalid_padding" : "invalid_format",
        { expected: `${field.length} ASCII digits`, actual: typeof value === "string" ? "invalid digit format" : typeof value },
        Math.max(index, 0))
      return ""
    }
    if (!this.reading) encodeJisText(this.bytes, field.offset, value)
    return value
  }

  choice<T extends string>(field: ZenginFieldLayout, choices: readonly T[], input: T | undefined, code: ZenginErrorCode): T {
    const value = this.reading ? this.read(field) : input
    for (const choice of choices) {
      if (value === choice) {
        if (!this.reading) encodeJisText(this.bytes, field.offset, choice)
        return choice
      }
    }
    if (value !== undefined || !this.reading) this.issue(field, code, { expected: choices.join("|"), actual: "invalid code" })
    return choices[0]
  }

  text(field: ZenginFieldLayout, input: string | undefined, rules: TransferTextRules): string {
    const raw = this.reading ? this.read(field) : input
    if (raw === undefined && this.reading) return ""
    if (typeof raw !== "string") {
      this.issue(field, "invalid_format", { expected: "string", actual: typeof raw })
      return ""
    }
    const value = this.reading ? raw.replace(/ +$/, "") : raw
    const issues = validateTransferText(value, field.length, rules)
    for (const { code, index, ...details } of issues) {
      this.issue(field, code, {
        ...details,
        ...(!this.reading && code === "invalid_character" && index !== undefined ? { inputIndex: index } : {}),
      }, this.reading ? index : undefined)
    }
    if (issues.length > 0) return ""
    if (!this.reading) encodeJisText(this.bytes, field.offset, value.padEnd(field.length, " "))
    return value
  }

  amount(field: ZenginFieldLayout, input: bigint | undefined, min: bigint, max: bigint): bigint {
    if (this.reading) {
      const digits = this.digits(field)
      if (!digits) return 0n
      const value = BigInt(digits)
      if (value < min) this.issue(field, "invalid_amount", { expected: "positive whole yen", actual: "zero" })
      return value
    }
    if (typeof input !== "bigint" || input < min) {
      this.issue(field, "invalid_amount", { expected: min === 0n ? "nonnegative bigint yen" : "positive bigint yen",
        actual: typeof input === "bigint" ? "out of range" : typeof input })
      return 0n
    }
    if (input > max) {
      this.issue(field, "field_overflow", { expected: field.length, actual: "too many digits" })
      return 0n
    }
    encodeJisText(this.bytes, field.offset, input.toString().padStart(field.length, "0"))
    return input
  }

  count(field: ZenginFieldLayout, input: number | undefined): number {
    if (this.reading) return Number(this.digits(field))
    if (typeof input !== "number" || !Number.isSafeInteger(input) || input < 0) {
      this.issue(field, "invalid_format", { expected: "nonnegative integer count", actual: "invalid count" })
      return 0
    }
    if (input > MAX_TRANSFER_COUNT) {
      this.issue(field, "field_overflow", { expected: field.length, actual: "too many digits" })
      return 0
    }
    encodeJisText(this.bytes, field.offset, input.toString().padStart(field.length, "0"))
    return input
  }
}

function header(fields: RecordFields, profile: ZenginProfileDefinition, input?: ZenginHeaderRecord): ZenginHeaderRecord {
  const spec = zenginRecordLayouts.header
  fields.literal(spec.transferType, "21", "unsupported_transfer_type")
  fields.literal(spec.encoding, "0", "unsupported_encoding")
  const payerCode = fields.digits(spec.payerCode, input?.payerCode)
  const payerName = fields.text(spec.payerName, input?.payerName, {
    kanaProfile: "accountName", allowEmpty: !profile.payerNameRequired, allowLeadingSpace: profile.allowsLeadingNameSpace,
  })
  const transferDate = fields.digits(spec.transferDate, input?.transferDate)
  if (transferDate && !isTransferDate(transferDate)) {
    fields.issue(spec.transferDate, "invalid_date", { expected: "valid MMDD", actual: "invalid calendar date" })
  }
  const bankCode = fields.digits(spec.bankCode, input?.originator?.bankCode)
  const { bankName: inputBankName = "", branchName: inputBranchName = "" } = input ?? {}
  const bankName = fields.text(spec.bankName, inputBankName, {
    kanaProfile: "bankName", allowEmpty: true, allowLeadingSpace: profile.allowsLeadingNameSpace,
  })
  const branchCode = fields.digits(spec.branchCode, input?.originator?.branchCode)
  const branchName = fields.text(spec.branchName, inputBranchName, { kanaProfile: "branchName", allowEmpty: true })
  const depositType = fields.choice(spec.depositType, profile.originatorDepositTypes, input?.originator?.depositType, "invalid_deposit_type")
  const accountNumber = fields.digits(spec.accountNumber, input?.originator?.accountNumber)
  fields.literal(spec.reserved, " ".repeat(spec.reserved.length))
  return { type: "header", payerCode, payerName, transferDate, originator: { bankCode, branchCode, depositType, accountNumber },
    ...(bankName ? { bankName } : {}), ...(branchName ? { branchName } : {}) }
}

function data(fields: RecordFields, profile: ZenginProfileDefinition, input?: ZenginDataRecord): ZenginDataRecord {
  const spec = zenginRecordLayouts.data
  const bankCode = fields.digits(spec.bankCode, input?.recipient?.bankCode)
  const { bankName: inputBankName = "", branchName: inputBranchName = "",
    transferClassification: inputClassification = profile.defaultTransferClassification } = input ?? {}
  const bankName = fields.text(spec.bankName, inputBankName, {
    kanaProfile: "bankName", allowEmpty: true, allowLeadingSpace: profile.allowsLeadingNameSpace,
  })
  const branchCode = fields.digits(spec.branchCode, input?.recipient?.branchCode)
  const branchName = fields.text(spec.branchName, inputBranchName, { kanaProfile: "branchName", allowEmpty: true })
  fields.literal(spec.clearingHouseCode, "0000")
  const depositType = fields.choice(spec.depositType, profile.recipientDepositTypes, input?.recipient?.depositType, "invalid_deposit_type")
  const accountNumber = fields.digits(spec.accountNumber, input?.recipient?.accountNumber)
  const recipientName = fields.text(spec.recipientName, input?.recipient?.recipientName, recipientNameRules(profile))
  const amount = fields.amount(spec.amount, input?.amount, 1n, MAX_TRANSFER_AMOUNT)
  fields.literal(spec.newCode, "0")
  const referenceInput = input?.reference
  if (referenceInput !== undefined) {
    const valid = referenceInput?.type === "customer" ? referenceInput.information === undefined :
      referenceInput?.type === "edi" && referenceInput.code1 === undefined && referenceInput.code2 === undefined
    if (!valid) {
      fields.issue(spec.ediIndicator, "invalid_reference", { expected: "customer codes or EDI information", actual: "invalid reference" })
    }
  }
  const indicator = fields.choice(spec.ediIndicator, [" ", "Y"], referenceInput?.type === "edi" ? "Y" : " ", "invalid_reference")
  let reference: TransferReference | undefined
  if (indicator === "Y") {
    const information = fields.text(spec.ediInformation, referenceInput?.type === "edi" ? referenceInput.information : undefined, {
      kanaProfile: "edi", allowEmpty: true, allowLeadingSpace: true,
    })
    reference = { type: "edi", information }
  } else {
    const customer = referenceInput?.type === "customer" ? referenceInput : undefined
    const { code1: inputCode1 = "", code2: inputCode2 = "" } = customer ?? {}
    const rules = { kanaProfile: "customerCode", allowEmpty: true, allowLeadingSpace: true } satisfies TransferTextRules
    const code1 = fields.text(spec.customerCode1, inputCode1, rules)
    const code2 = fields.text(spec.customerCode2, inputCode2, rules)
    if (code1 || code2) reference = { type: "customer", ...(code1 ? { code1 } : {}), ...(code2 ? { code2 } : {}) }
  }
  const transferClassification = fields.choice(spec.transferClassification, profile.transferClassifications,
    inputClassification, "invalid_format")
  fields.literal(spec.reserved, " ".repeat(spec.reserved.length))
  return { type: "data", recipient: { bankCode, branchCode, depositType, accountNumber, recipientName }, amount, transferClassification,
    ...(bankName ? { bankName } : {}), ...(branchName ? { branchName } : {}), ...(reference ? { reference } : {}) }
}

function process(fields: RecordFields, profile: ZenginProfileDefinition, input?: ZenginRecord): ZenginRecord {
  fields.literal(zenginRecordLayouts[fields.type].recordType, String.fromCharCode(recordTypeBytes[fields.type]))
  switch (fields.type) {
    case "header": return header(fields, profile, input?.type === "header" ? input : undefined)
    case "data": return data(fields, profile, input?.type === "data" ? input : undefined)
    case "trailer": {
      const spec = zenginRecordLayouts.trailer
      const trailer = input?.type === "trailer" ? input : undefined
      const count = fields.count(spec.count, trailer?.count)
      const totalAmount = fields.amount(spec.totalAmount, trailer?.totalAmount, 0n, MAX_TOTAL_AMOUNT)
      fields.literal(spec.reserved, " ".repeat(spec.reserved.length))
      return { type: "trailer", count, totalAmount }
    }
    case "end": {
      const { reserved } = zenginRecordLayouts.end
      fields.literal(reserved, " ".repeat(reserved.length))
      return { type: "end" }
    }
  }
}

export function readRecord(bytes: Uint8Array, profile: ZenginProfileDefinition, location: RecordLocation): ZenginResult<ZenginRecord> {
  if (hasUnicodeBom(bytes)) return failure({ ...location, code: "unsupported_encoding", actual: "Unicode BOM" })
  if (bytes.length !== ZENGIN_RECORD_LENGTH) {
    return failure({ ...location, code: "invalid_length", expected: ZENGIN_RECORD_LENGTH, actual: bytes.length })
  }
  const type = getRecordType(bytes[0])
  if (!type) {
    const code = decodeJisByte(bytes[0]) === undefined ? "unsupported_encoding" : "invalid_record_type"
    return failure({ ...location, code, field: "recordType", expected: "1|2|8|9" })
  }
  const fields = new RecordFields(bytes, true, type, location)
  const record = process(fields, profile)
  return fields.issues.length ? failure(...fields.issues) : success(record)
}

export function writeRecord(record: ZenginRecord, profile: ZenginProfileDefinition, location: RecordLocation): ZenginResult<Uint8Array> {
  if (!record || !Object.prototype.hasOwnProperty.call(recordTypeBytes, record.type)) {
    return failure({ ...location, code: "invalid_record_type", field: "recordType" })
  }
  const bytes = new Uint8Array(ZENGIN_RECORD_LENGTH)
  const fields = new RecordFields(bytes, false, record.type, location)
  process(fields, profile, record)
  return fields.issues.length ? failure(...fields.issues) : success(bytes)
}

export function parseZenginRecord(bytes: Uint8Array, options: ZenginRecordOptions = {}): ZenginResult<ZenginRecord> {
  const profile = getProfile(options)
  if (!profile) return failure({ code: "invalid_option", field: "profile" })
  if (!isByteArray(bytes)) return failure({ code: "invalid_format", expected: "Uint8Array" })
  return readRecord(bytes, profile, standalone)
}

export function createZenginRecord(record: ZenginRecord, options: ZenginRecordOptions = {}): ZenginResult<Uint8Array> {
  const profile = getProfile(options)
  return profile ? writeRecord(record, profile, standalone) : failure({ code: "invalid_option", field: "profile" })
}
