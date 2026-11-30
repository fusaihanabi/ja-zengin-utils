import { failure, success } from "./errors.js";
import { validateZenginKana } from "./kana.js";
import { zenginRecordLayouts } from "./layout.js";
import { getProfile } from "./profiles.js";
export function hasDigitWidth(value, width) {
    return typeof value === "string" && value.length === width && !/\D/.test(value);
}
export function isBankCode(value) {
    return hasDigitWidth(value, 4);
}
export function isBranchCode(value) {
    return hasDigitWidth(value, 3);
}
export function isAccountNumber(value) {
    return hasDigitWidth(value, 7);
}
export function formatAccountNumber(value) {
    if (typeof value !== "string" || value.length < 1 || value.length > 7 || /\D/.test(value)) {
        return failure({ code: "invalid_format", field: "accountNumber", expected: "1–7 ASCII digits" });
    }
    return success(value.padStart(7, "0"));
}
export function recipientNameRules(profile) {
    return { kanaProfile: profile.recipientKanaProfile, allowEmpty: false, allowLeadingSpace: profile.allowsLeadingNameSpace };
}
export function validateTransferText(value, maxBytes, { kanaProfile, allowEmpty, allowLeadingSpace = false }) {
    if (typeof value !== "string") {
        return [{ code: "invalid_format", expected: "string", actual: typeof value }];
    }
    const validation = validateZenginKana(value, { profile: kanaProfile, maxBytes, allowEmpty });
    if (validation.ok) {
        if (!allowLeadingSpace && value.startsWith(" ")) {
            return [{ code: "invalid_padding", expected: "no leading padding", actual: "leading space", index: 0 }];
        }
        if (value.endsWith(" ")) {
            return [{ code: "invalid_padding", expected: "no trailing padding", actual: "trailing space", index: value.trimEnd().length }];
        }
        return [];
    }
    return validation.issues.map(issue => {
        if (issue.code === "invalid_character")
            return { code: issue.code, index: issue.index, expected: kanaProfile };
        if (issue.code === "field_overflow")
            return issue;
        return { code: issue.code };
    });
}
function validateRecipientNameField(value, profile) {
    const field = zenginRecordLayouts.data.recipientName;
    return validateTransferText(value, field.length, recipientNameRules(profile)).map(({ index, ...issue }) => ({
        ...issue, field: field.name,
        ...(issue.code === "invalid_character" && index !== undefined ? { inputIndex: index } : {}),
    }));
}
export function validateRecipientName(value, options = {}) {
    const profile = getProfile(options);
    if (!profile)
        return failure({ code: "invalid_option", field: "profile" });
    const issues = validateRecipientNameField(value, profile);
    return issues.length ? { ok: false, issues } : success({ byteLength: value.length });
}
export function validateBankAccount(account, options = {}) {
    const profile = getProfile(options);
    if (!profile)
        return failure({ code: "invalid_option", field: "profile" });
    if (!account || typeof account !== "object") {
        return failure({ code: "invalid_format", expected: "recipient account" });
    }
    const issues = [];
    if (!isBankCode(account.bankCode))
        issues.push({ code: "invalid_format", field: "bankCode", expected: "4 ASCII digits" });
    if (!isBranchCode(account.branchCode))
        issues.push({ code: "invalid_format", field: "branchCode", expected: "3 ASCII digits" });
    if (!profile.recipientDepositTypes.includes(account.depositType)) {
        issues.push({ code: "invalid_deposit_type", field: "depositType", expected: profile.recipientDepositTypes.join("|") });
    }
    if (!isAccountNumber(account.accountNumber)) {
        issues.push({ code: "invalid_format", field: "accountNumber", expected: "7 ASCII digits" });
    }
    const nameIssues = validateRecipientNameField(account.recipientName, profile);
    return issues.length || nameIssues.length ? { ok: false, issues: issues.concat(nameIssues) } : success(undefined);
}
