const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
const kana = "ｦｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝﾞﾟ"

export const zenginKanaProfiles = Object.freeze({
  accountName: alphabet + kana + " ().-",
  bankName: alphabet + kana + " -",
  branchName: alphabet + kana + "-",
  customerCode: alphabet + kana + " ",
  edi: alphabet + kana + " \\｢｣()-/.",
  kiraboshiRecipient: alphabet + kana.replace("ｦ", "") + " \\｢｣()-/.",
})

export type ZenginKanaProfile = keyof typeof zenginKanaProfiles

export interface ValidateZenginKanaOptions {
  readonly profile?: ZenginKanaProfile
  readonly maxBytes?: number
  readonly allowEmpty?: boolean
}

export type ZenginKanaIssue =
  | { readonly code: "invalid_character"; readonly index: number }
  | { readonly code: "field_overflow"; readonly expected: number; readonly actual: number }
  | { readonly code: "required_field" | "invalid_format" | "invalid_option" }

export type ZenginKanaValidation =
  | { readonly ok: true; readonly byteLength: number }
  | { readonly ok: false; readonly byteLength: number | null; readonly issues: readonly ZenginKanaIssue[] }

interface KanaValidationSettings {
  readonly profile: ZenginKanaProfile
  readonly maxBytes: number | undefined
  readonly allowEmpty: boolean
}

function isKanaProfile(profile: unknown): profile is ZenginKanaProfile {
  return typeof profile === "string" && Object.prototype.hasOwnProperty.call(zenginKanaProfiles, profile)
}

function readValidationSettings(options: ValidateZenginKanaOptions): KanaValidationSettings | undefined {
  if (options === null || typeof options !== "object" || Array.isArray(options)) return undefined
  const { profile = "accountName", maxBytes, allowEmpty = true } = options
  if (!isKanaProfile(profile) || typeof allowEmpty !== "boolean" ||
    (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes < 0))) return undefined
  return { profile, maxBytes, allowEmpty }
}

function invalidKanaArgument(code: "invalid_format" | "invalid_option"): ZenginKanaValidation {
  return { ok: false, byteLength: null, issues: [{ code }] }
}

export function isZenginKanaCharacter(character: string, profile: ZenginKanaProfile = "accountName"): boolean {
  return typeof character === "string" && character.length === 1 && isKanaProfile(profile) &&
    zenginKanaProfiles[profile].includes(character)
}

export function validateZenginKana(value: string, options: ValidateZenginKanaOptions = {}): ZenginKanaValidation {
  if (typeof value !== "string") return invalidKanaArgument("invalid_format")
  const settings = readValidationSettings(options)
  return settings ? validateKanaText(value, settings) : invalidKanaArgument("invalid_option")
}

function validateKanaText(value: string, { profile, maxBytes, allowEmpty }: KanaValidationSettings): ZenginKanaValidation {
  const repertoire = zenginKanaProfiles[profile]
  const issues: ZenginKanaIssue[] = []
  let index = 0
  for (const character of value) {
    if (!repertoire.includes(character)) issues.push({ code: "invalid_character", index })
    index += character.length
  }
  if (issues.length > 0) return { ok: false, byteLength: null, issues }
  if (!allowEmpty && /^ *$/.test(value)) issues.push({ code: "required_field" })
  if (maxBytes !== undefined && value.length > maxBytes) {
    issues.push({ code: "field_overflow", expected: maxBytes, actual: value.length })
  }
  return issues.length > 0 ? { ok: false, byteLength: value.length, issues } : { ok: true, byteLength: value.length }
}

export interface NormalizeZenginKanaOptions extends ValidateZenginKanaOptions {
  readonly expandSmallKana?: boolean
  readonly replaceLongVowelMark?: boolean
  readonly replaceMiddleDot?: boolean
}

export interface ZenginKanaChange {
  /** Start in the original string, measured in UTF-16 code units. */
  readonly index: number
  readonly before: string
  readonly after: string
}

export interface ZenginKanaNormalization {
  readonly value: string
  readonly changes: readonly ZenginKanaChange[]
  readonly validation: ZenginKanaValidation
}

const halfwidthByFullwidth = new Map<string, string>()
for (const character of "｢｣･ｦｧｨｩｪｫｬｭｮｯｰ" + kana) {
  halfwidthByFullwidth.set(character.normalize("NFKC"), character)
}
const largeBySmall = new Map([..."ｧｨｩｪｫｬｭｮｯ"].map((small, index) => [small, "ｱｲｳｴｵﾔﾕﾖﾂ".charAt(index)]))

function normalizeCharacter(character: string, options: NormalizeZenginKanaOptions): string {
  if (/[ｰー]/u.test(character)) return options.replaceLongVowelMark === false ? character : "-"
  if (/[･・]/u.test(character)) return options.replaceMiddleDot === false ? character : "."
  if (/[¥￥]/u.test(character)) return "\\"
  if (character === "　") return " "
  if (/[Ａ-Ｚａ-ｚ０-９（）．－／＼]/u.test(character)) {
    return normalizeCharacter(String.fromCharCode(character.charCodeAt(0) - 0xfee0), options)
  }
  if (/[a-z]/u.test(character)) return character.toUpperCase()
  if (/[゛゙]/u.test(character)) return "ﾞ"
  if (/[゜゚]/u.test(character)) return "ﾟ"
  if (/[ぁ-ゖ]/u.test(character)) character = String.fromCharCode(character.charCodeAt(0) + 0x60)
  const mapped = [...character.normalize("NFD")].map(part => halfwidthByFullwidth.get(part))
  const halfwidth = mapped.every(part => part !== undefined) ? mapped.join("") : character
  return options.expandSmallKana === false ? halfwidth : largeBySmall.get(halfwidth) ?? halfwidth
}

export function normalizeZenginKana(value: string, options: NormalizeZenginKanaOptions = {}): ZenginKanaNormalization {
  if (typeof value !== "string") throw new TypeError("value must be a string")
  const settings = readValidationSettings(options)
  if (!settings) return { value, changes: [], validation: invalidKanaArgument("invalid_option") }
  const { expandSmallKana = true, replaceLongVowelMark = true, replaceMiddleDot = true } = options
  if (typeof expandSmallKana !== "boolean" || typeof replaceLongVowelMark !== "boolean" || typeof replaceMiddleDot !== "boolean") {
    return { value, changes: [], validation: invalidKanaArgument("invalid_option") }
  }

  const switches = { expandSmallKana, replaceLongVowelMark, replaceMiddleDot }
  let normalized = ""
  let index = 0
  const changes: ZenginKanaChange[] = []
  for (const before of value) {
    const after = normalizeCharacter(before, switches)
    if (before !== after) changes.push({ index, before, after })
    normalized += after
    index += before.length
  }
  return { value: normalized, changes, validation: validateKanaText(normalized, settings) }
}

export const corporateAbbreviations = Object.freeze({
  "株式会社": "ｶ", "有限会社": "ﾕ", "合名会社": "ﾒ", "合資会社": "ｼ", "合同会社": "ﾄﾞ",
  "医療法人": "ｲ", "医療法人社団": "ｲ", "医療法人財団": "ｲ", "社会医療法人": "ｲ",
  "一般財団法人": "ｻﾞｲ", "公益財団法人": "ｻﾞｲ", "一般社団法人": "ｼﾔ", "公益社団法人": "ｼﾔ",
  "宗教法人": "ｼﾕｳ", "学校法人": "ｶﾞｸ", "社会福祉法人": "ﾌｸ", "相互会社": "ｿ",
  "特定非営利活動法人": "ﾄｸﾋ", "営業所": "ｴｲ", "出張所": "ｼﾕﾂ",
})

export type CorporateType = keyof typeof corporateAbbreviations
export type AbbreviationPosition = "start" | "middle" | "end"

export function formatCorporateAbbreviation(type: CorporateType, position: AbbreviationPosition): string | undefined {
  if (!Object.prototype.hasOwnProperty.call(corporateAbbreviations, type)) return undefined
  const abbreviation = corporateAbbreviations[type]
  switch (position) {
    case "start": return `${abbreviation})`
    case "middle": return `(${abbreviation})`
    case "end": return `(${abbreviation}`
  }
}
