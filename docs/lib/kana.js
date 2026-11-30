const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const kana = "ｦｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝﾞﾟ";
export const zenginKanaProfiles = Object.freeze({
    accountName: alphabet + kana + " ().-",
    bankName: alphabet + kana + " -",
    branchName: alphabet + kana + "-",
    customerCode: alphabet + kana + " ",
    edi: alphabet + kana + " \\｢｣()-/.",
    kiraboshiRecipient: alphabet + kana.replace("ｦ", "") + " \\｢｣()-/.",
});
function isKanaProfile(profile) {
    return typeof profile === "string" && Object.prototype.hasOwnProperty.call(zenginKanaProfiles, profile);
}
function readValidationSettings(options) {
    if (options === null || typeof options !== "object" || Array.isArray(options))
        return undefined;
    const { profile = "accountName", maxBytes, allowEmpty = true } = options;
    if (!isKanaProfile(profile) || typeof allowEmpty !== "boolean" ||
        (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes < 0)))
        return undefined;
    return { profile, maxBytes, allowEmpty };
}
function invalidKanaArgument(code) {
    return { ok: false, byteLength: null, issues: [{ code }] };
}
export function isZenginKanaCharacter(character, profile = "accountName") {
    return typeof character === "string" && character.length === 1 && isKanaProfile(profile) &&
        zenginKanaProfiles[profile].includes(character);
}
export function validateZenginKana(value, options = {}) {
    if (typeof value !== "string")
        return invalidKanaArgument("invalid_format");
    const settings = readValidationSettings(options);
    return settings ? validateKanaText(value, settings) : invalidKanaArgument("invalid_option");
}
function validateKanaText(value, { profile, maxBytes, allowEmpty }) {
    const repertoire = zenginKanaProfiles[profile];
    const issues = [];
    let index = 0;
    for (const character of value) {
        if (!repertoire.includes(character))
            issues.push({ code: "invalid_character", index });
        index += character.length;
    }
    if (issues.length > 0)
        return { ok: false, byteLength: null, issues };
    if (!allowEmpty && /^ *$/.test(value))
        issues.push({ code: "required_field" });
    if (maxBytes !== undefined && value.length > maxBytes) {
        issues.push({ code: "field_overflow", expected: maxBytes, actual: value.length });
    }
    return issues.length > 0 ? { ok: false, byteLength: value.length, issues } : { ok: true, byteLength: value.length };
}
const halfwidthByFullwidth = new Map();
for (const character of "｢｣･ｦｧｨｩｪｫｬｭｮｯｰ" + kana) {
    halfwidthByFullwidth.set(character.normalize("NFKC"), character);
}
const largeBySmall = new Map([..."ｧｨｩｪｫｬｭｮｯ"].map((small, index) => [small, "ｱｲｳｴｵﾔﾕﾖﾂ".charAt(index)]));
function normalizeCharacter(character, options) {
    if (/[ｰー]/u.test(character))
        return options.replaceLongVowelMark === false ? character : "-";
    if (/[･・]/u.test(character))
        return options.replaceMiddleDot === false ? character : ".";
    if (/[¥￥]/u.test(character))
        return "\\";
    if (character === "　")
        return " ";
    if (/[Ａ-Ｚａ-ｚ０-９（）．－／＼]/u.test(character)) {
        return normalizeCharacter(String.fromCharCode(character.charCodeAt(0) - 0xfee0), options);
    }
    if (/[a-z]/u.test(character))
        return character.toUpperCase();
    if (/[゛゙]/u.test(character))
        return "ﾞ";
    if (/[゜゚]/u.test(character))
        return "ﾟ";
    if (/[ぁ-ゖ]/u.test(character))
        character = String.fromCharCode(character.charCodeAt(0) + 0x60);
    const mapped = [...character.normalize("NFD")].map(part => halfwidthByFullwidth.get(part));
    const halfwidth = mapped.every(part => part !== undefined) ? mapped.join("") : character;
    return options.expandSmallKana === false ? halfwidth : largeBySmall.get(halfwidth) ?? halfwidth;
}
export function normalizeZenginKana(value, options = {}) {
    if (typeof value !== "string")
        throw new TypeError("value must be a string");
    const settings = readValidationSettings(options);
    if (!settings)
        return { value, changes: [], validation: invalidKanaArgument("invalid_option") };
    const { expandSmallKana = true, replaceLongVowelMark = true, replaceMiddleDot = true } = options;
    if (typeof expandSmallKana !== "boolean" || typeof replaceLongVowelMark !== "boolean" || typeof replaceMiddleDot !== "boolean") {
        return { value, changes: [], validation: invalidKanaArgument("invalid_option") };
    }
    const switches = { expandSmallKana, replaceLongVowelMark, replaceMiddleDot };
    let normalized = "";
    let index = 0;
    const changes = [];
    for (const before of value) {
        const after = normalizeCharacter(before, switches);
        if (before !== after)
            changes.push({ index, before, after });
        normalized += after;
        index += before.length;
    }
    return { value: normalized, changes, validation: validateKanaText(normalized, settings) };
}
export const corporateAbbreviations = Object.freeze({
    "株式会社": "ｶ", "有限会社": "ﾕ", "合名会社": "ﾒ", "合資会社": "ｼ", "合同会社": "ﾄﾞ",
    "医療法人": "ｲ", "医療法人社団": "ｲ", "医療法人財団": "ｲ", "社会医療法人": "ｲ",
    "一般財団法人": "ｻﾞｲ", "公益財団法人": "ｻﾞｲ", "一般社団法人": "ｼﾔ", "公益社団法人": "ｼﾔ",
    "宗教法人": "ｼﾕｳ", "学校法人": "ｶﾞｸ", "社会福祉法人": "ﾌｸ", "相互会社": "ｿ",
    "特定非営利活動法人": "ﾄｸﾋ", "営業所": "ｴｲ", "出張所": "ｼﾕﾂ",
});
export function formatCorporateAbbreviation(type, position) {
    if (!Object.prototype.hasOwnProperty.call(corporateAbbreviations, type))
        return undefined;
    const abbreviation = corporateAbbreviations[type];
    switch (position) {
        case "start": return `${abbreviation})`;
        case "middle": return `(${abbreviation})`;
        case "end": return `(${abbreviation}`;
    }
}
