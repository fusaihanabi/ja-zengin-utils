import type { ZenginKanaProfile } from "./kana.js"

export type DepositType = "1" | "2" | "4" | "9"
export type ZenginLineEnding = "none" | "crlf" | "cr" | "lf"
export type TransferClassification = "0" | "7"

export interface ZenginProfileDefinition {
  readonly originatorDepositTypes: readonly DepositType[]
  readonly recipientDepositTypes: readonly DepositType[]
  readonly recipientKanaProfile: ZenginKanaProfile
  readonly payerNameRequired: boolean
  readonly allowsLeadingNameSpace: boolean
  readonly transferClassifications: readonly TransferClassification[]
  readonly defaultTransferClassification: TransferClassification
  readonly lineEndings: readonly ZenginLineEnding[]
  readonly allowsMixedLineEndings: boolean
  readonly allowsEof: boolean
}

export const zenginProfiles = Object.freeze({
  "chiba-web-eb": Object.freeze({
    originatorDepositTypes: Object.freeze(["1", "2"] as const),
    recipientDepositTypes: Object.freeze(["1", "2", "4"] as const),
    recipientKanaProfile: "accountName",
    payerNameRequired: true,
    allowsLeadingNameSpace: false,
    transferClassifications: Object.freeze(["7"] as const),
    defaultTransferClassification: "7",
    lineEndings: Object.freeze(["none", "crlf"] as const),
    allowsMixedLineEndings: false,
    allowsEof: false,
  }),
  "kiraboshi-business-net": Object.freeze({
    originatorDepositTypes: Object.freeze(["1", "2"] as const),
    recipientDepositTypes: Object.freeze(["1", "2", "4", "9"] as const),
    recipientKanaProfile: "kiraboshiRecipient",
    payerNameRequired: false,
    allowsLeadingNameSpace: true,
    transferClassifications: Object.freeze(["0", "7"] as const),
    defaultTransferClassification: "0",
    lineEndings: Object.freeze(["none", "crlf", "cr", "lf"] as const),
    allowsMixedLineEndings: true,
    allowsEof: true,
  }),
} satisfies Record<string, ZenginProfileDefinition>)

export type ZenginProfile = keyof typeof zenginProfiles
export const defaultZenginProfile: ZenginProfile = "chiba-web-eb"

export interface ZenginRecordOptions {
  readonly profile?: ZenginProfile
}

export function getProfile(options: ZenginRecordOptions): ZenginProfileDefinition | undefined {
  if (options === null || typeof options !== "object") return undefined
  const { profile: name = defaultZenginProfile } = options
  return typeof name === "string" && Object.prototype.hasOwnProperty.call(zenginProfiles, name) ? zenginProfiles[name] : undefined
}
