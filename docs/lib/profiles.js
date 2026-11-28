export const zenginProfiles = Object.freeze({
    "chiba-web-eb": Object.freeze({
        originatorDepositTypes: Object.freeze(["1", "2"]),
        recipientDepositTypes: Object.freeze(["1", "2", "4"]),
        recipientKanaProfile: "accountName",
        payerNameRequired: true,
        allowsLeadingNameSpace: false,
        transferClassifications: Object.freeze(["7"]),
        defaultTransferClassification: "7",
        lineEndings: Object.freeze(["none", "crlf"]),
        allowsMixedLineEndings: false,
        allowsEof: false,
    }),
    "kiraboshi-business-net": Object.freeze({
        originatorDepositTypes: Object.freeze(["1", "2"]),
        recipientDepositTypes: Object.freeze(["1", "2", "4", "9"]),
        recipientKanaProfile: "kiraboshiRecipient",
        payerNameRequired: false,
        allowsLeadingNameSpace: true,
        transferClassifications: Object.freeze(["0", "7"]),
        defaultTransferClassification: "0",
        lineEndings: Object.freeze(["none", "crlf", "cr", "lf"]),
        allowsMixedLineEndings: true,
        allowsEof: true,
    }),
});
export const defaultZenginProfile = "chiba-web-eb";
export function getProfile(options) {
    if (options === null || typeof options !== "object")
        return undefined;
    const { profile: name = defaultZenginProfile } = options;
    return typeof name === "string" && Object.prototype.hasOwnProperty.call(zenginProfiles, name) ? zenginProfiles[name] : undefined;
}
