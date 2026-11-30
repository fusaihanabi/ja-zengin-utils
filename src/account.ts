import { failure, success } from "./errors.js"
import type { ZenginIssue, ZenginResult } from "./errors.js"
import { validateZenginKana } from "./kana.js"
import type { ZenginKanaProfile } from "./kana.js"
import { zenginRecordLayouts } from "./layout.js"
import { getProfile } from "./profiles.js"
import type { DepositType, ZenginProfileDefinition, ZenginRecordOptions } from "./profiles.js"

export interface BankAccount {
  readonly bankCode: string
  readonly branchCode: string
  readonly depositType: DepositType
  readonly accountNumber: string
}

export interface RecipientBankAccount extends BankAccount {
  readonly recipientName: string
}

export function hasDigitWidth(value: unknown, width: number): boolean {
  return typeof value === "string" && value.length === width && !/\D/.test(value)
}

export function isBankCode(value: string): boolean {
  return hasDigitWidth(value, 4)
}

export function isBranchCode(value: string): boolean {
  return hasDigitWidth(value, 3)
}

export function isAccountNumber(value: string): boolean {
  return hasDigitWidth(value, 7)
}

export function formatAccountNumber(value: string): ZenginResult<string> {
  if (typeof value !== "string" || value.length < 1 || value.length > 7 || /\D/.test(value)) {
    return failure({ code: "invalid_format", field: "accountNumber", expected: "1–7 ASCII digits" })
  }
  return success(value.padStart(7, "0"))
}

type TransferTextIssue = Pick<ZenginIssue, "code" | "expected" | "actual"> & { readonly index?: number }

export interface TransferTextRules {
  readonly kanaProfile: ZenginKanaProfile
  readonly allowEmpty: boolean
  readonly allowLeadingSpace?: boolean
}

export function recipientNameRules(profile: ZenginProfileDefinition): TransferTextRules {
  return { kanaProfile: profile.recipientKanaProfile, allowEmpty: false, allowLeadingSpace: profile.allowsLeadingNameSpace }
}

export function validateTransferText(
  value: string, maxBytes: number, { kanaProfile, allowEmpty, allowLeadingSpace = false }: TransferTextRules,
): TransferTextIssue[] {
  if (typeof value !== "string") {
    return [{ code: "invalid_format", expected: "string", actual: typeof value }]
  }
  const validation = validateZenginKana(value, { profile: kanaProfile, maxBytes, allowEmpty })
  if (validation.ok) {
    if (!allowLeadingSpace && value.startsWith(" ")) {
      return [{ code: "invalid_padding", expected: "no leading padding", actual: "leading space", index: 0 }]
    }
    if (value.endsWith(" ")) {
      return [{ code: "invalid_padding", expected: "no trailing padding", actual: "trailing space", index: value.trimEnd().length }]
    }
    return []
  }
  return validation.issues.map(issue => {
    if (issue.code === "invalid_character") return { code: issue.code, index: issue.index, expected: kanaProfile }
    if (issue.code === "field_overflow") return issue
    return { code: issue.code }
  })
}

function validateRecipientNameField(value: string, profile: ZenginProfileDefinition): ZenginIssue[] {
  const field = zenginRecordLayouts.data.recipientName
  return validateTransferText(value, field.length, recipientNameRules(profile)).map(({ index, ...issue }) => ({
    ...issue, field: field.name,
    ...(issue.code === "invalid_character" && index !== undefined ? { inputIndex: index } : {}),
  }))
}

export function validateRecipientName(value: string, options: ZenginRecordOptions = {}): ZenginResult<{ readonly byteLength: number }> {
  const profile = getProfile(options)
  if (!profile) return failure({ code: "invalid_option", field: "profile" })
  const issues = validateRecipientNameField(value, profile)
  return issues.length ? { ok: false, issues } : success({ byteLength: value.length })
}

export function validateBankAccount(account: RecipientBankAccount, options: ZenginRecordOptions = {}): ZenginResult<undefined> {
  const profile = getProfile(options)
  if (!profile) return failure({ code: "invalid_option", field: "profile" })
  if (!account || typeof account !== "object") {
    return failure({ code: "invalid_format", expected: "recipient account" })
  }
  const issues: ZenginIssue[] = []
  if (!isBankCode(account.bankCode)) issues.push({ code: "invalid_format", field: "bankCode", expected: "4 ASCII digits" })
  if (!isBranchCode(account.branchCode)) issues.push({ code: "invalid_format", field: "branchCode", expected: "3 ASCII digits" })
  if (!profile.recipientDepositTypes.includes(account.depositType)) {
    issues.push({ code: "invalid_deposit_type", field: "depositType", expected: profile.recipientDepositTypes.join("|") })
  }
  if (!isAccountNumber(account.accountNumber)) {
    issues.push({ code: "invalid_format", field: "accountNumber", expected: "7 ASCII digits" })
  }
  const nameIssues = validateRecipientNameField(account.recipientName, profile)
  return issues.length || nameIssues.length ? { ok: false, issues: issues.concat(nameIssues) } : success(undefined)
}
