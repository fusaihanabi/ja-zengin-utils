import { failure, success } from "./errors.js"
import type { ZenginIssue, ZenginResult } from "./errors.js"
import { validateZenginKana } from "./kana.js"
import type { ZenginKanaProfile } from "./kana.js"
import { getProfile } from "./profiles.js"
import type { DepositType, ZenginRecordOptions } from "./profiles.js"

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

export function validateTransferText(
  value: string, profile: ZenginKanaProfile, maxBytes: number, allowEmpty: boolean, allowLeadingSpace: boolean,
): ZenginIssue[] {
  if (typeof value !== "string") {
    return [{ code: "invalid_format", expected: "string", actual: typeof value }]
  }
  const validation = validateZenginKana(value, { profile, maxBytes, allowEmpty })
  if (validation.ok) {
    if (!allowLeadingSpace && value.startsWith(" ")) {
      return [{ code: "invalid_padding", expected: "no leading padding", actual: "leading space", byteOffset: 0 }]
    }
    if (value.endsWith(" ")) {
      return [{ code: "invalid_padding", expected: "no trailing padding", actual: "trailing space", byteOffset: value.trimEnd().length }]
    }
    return []
  }
  return validation.issues.map(issue => {
    if (issue.code === "invalid_character") return { code: issue.code, byteOffset: issue.index, expected: profile }
    if (issue.code === "field_overflow") return issue
    return { code: issue.code }
  })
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
  const nameIssues = validateTransferText(account.recipientName, profile.recipientKanaProfile, 30, false, profile.allowsLeadingNameSpace)
  for (const issue of nameIssues) {
    issues.push({ code: issue.code, field: "recipientName",
      ...(issue.expected === undefined ? {} : { expected: issue.expected }),
      ...(issue.actual === undefined ? {} : { actual: issue.actual }),
    })
  }
  return issues.length ? failure(...issues) : success(undefined)
}
