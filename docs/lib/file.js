import { hasUnicodeBom, isByteArray } from "./encoding.js";
import { failure, success } from "./errors.js";
import { ZENGIN_RECORD_LENGTH, zenginRecordLayouts } from "./layout.js";
import { getProfile } from "./profiles.js";
import { getRecordType, MAX_TRANSFER_AMOUNT, MAX_TRANSFER_COUNT, readRecord, writeRecord, } from "./record.js";
import { StreamWindow } from "./stream.js";
const eofByte = 0x1a;
const separators = Object.freeze({ none: [], crlf: [0x0d, 0x0a], cr: [0x0d], lf: [0x0a] });
const policies = ["allow", "require", "forbid"];
function lineEndingAt(bytes, offset) {
    if (bytes[offset] === 0x0d)
        return bytes[offset + 1] === 0x0a ? "crlf" : "cr";
    return bytes[offset] === 0x0a ? "lf" : "none";
}
function countIssue(count) {
    if (count === 0)
        return { code: "missing_record", recordType: "data", recordNumber: 2, expected: "at least one data record" };
    if (count > MAX_TRANSFER_COUNT)
        return { code: "field_overflow", field: "count", expected: MAX_TRANSFER_COUNT, actual: count };
    return undefined;
}
export function summarizeZenginFile(data) {
    if (!Array.isArray(data?.records))
        return failure({ code: "invalid_format", field: "records", expected: "array of data records" });
    const count = data.records.length;
    let totalAmount = 0n;
    for (let index = 0; index < count; index++) {
        const record = data.records[index];
        if (record?.type !== "data") {
            return failure({ code: "invalid_record_type", expected: "data", recordNumber: index + 2 });
        }
        if (typeof record.amount !== "bigint" || record.amount < 1n || record.amount > MAX_TRANSFER_AMOUNT) {
            return failure({ code: "invalid_amount", field: "amount", recordType: "data", recordNumber: index + 2,
                expected: "positive bigint yen of at most 10 digits" });
        }
        totalAmount += record.amount;
    }
    return success({ count, totalAmount });
}
export function createZenginFile(data, options = {}) {
    const profile = getProfile(options);
    if (!profile)
        return failure({ code: "invalid_option", field: "profile" });
    const { lineEnding = "none", recordSeparators, finalNewline = false, finalLineEnding, eof = false } = options;
    if (lineEnding === "mixed" ? !profile.allowsMixedLineEndings : !profile.lineEndings.includes(lineEnding)) {
        return failure({ code: "invalid_option", field: "lineEnding" });
    }
    if (typeof eof !== "boolean" || (eof && !profile.allowsEof))
        return failure({ code: "invalid_option", field: "eof" });
    if (!Array.isArray(data?.records))
        return failure({ code: "invalid_format", field: "records", expected: "array of data records" });
    const count = data.records.length;
    const issue = countIssue(count);
    if (issue)
        return failure(issue);
    const recordCount = count + 3;
    let perRecordSeparators = [];
    let separatorLength = 0;
    if (lineEnding === "mixed") {
        if (!Array.isArray(recordSeparators) || recordSeparators.length !== recordCount - 1) {
            return failure({ code: "invalid_option", field: "recordSeparators", expected: recordCount - 1 });
        }
        perRecordSeparators = recordSeparators;
        for (const separator of perRecordSeparators) {
            if (!profile.lineEndings.includes(separator))
                return failure({ code: "invalid_option", field: "recordSeparators" });
            separatorLength += separators[separator].length;
        }
    }
    else {
        if (recordSeparators !== undefined)
            return failure({ code: "invalid_option", field: "recordSeparators" });
        separatorLength = (recordCount - 1) * separators[lineEnding].length;
    }
    if (finalLineEnding !== undefined && (!finalNewline || !profile.lineEndings.includes(finalLineEnding) ||
        (!profile.allowsMixedLineEndings && finalLineEnding !== lineEnding))) {
        return failure({ code: "invalid_option", field: "finalLineEnding" });
    }
    const endLineEnding = finalLineEnding ?? (lineEnding === "mixed" ? "none" : lineEnding);
    if (typeof finalNewline !== "boolean" || (finalNewline && endLineEnding === "none")) {
        return failure({ code: "invalid_option", field: "finalNewline" });
    }
    const endSeparator = finalNewline ? separators[endLineEnding] : separators.none;
    const byteLength = recordCount * ZENGIN_RECORD_LENGTH + separatorLength + endSeparator.length + Number(eof);
    const bytes = new Uint8Array(byteLength);
    let totalAmount = 0n;
    let byteOffset = 0;
    for (let recordNumber = 1; recordNumber <= recordCount; recordNumber++) {
        let record;
        if (recordNumber === 1) {
            if (data.header?.type !== "header")
                return failure({ code: "invalid_record_type", expected: "header", recordNumber, byteOffset });
            record = data.header;
        }
        else if (recordNumber <= count + 1) {
            const detail = data.records[recordNumber - 2];
            if (detail?.type !== "data")
                return failure({ code: "invalid_record_type", expected: "data", recordNumber, byteOffset });
            record = detail;
        }
        else if (recordNumber === count + 2) {
            record = { type: "trailer", count, totalAmount };
        }
        else {
            record = { type: "end" };
        }
        const encoded = writeRecord(record, profile, { recordNumber, byteOffset });
        if (!encoded.ok)
            return encoded;
        if (record.type === "data")
            totalAmount += record.amount;
        bytes.set(encoded.value, byteOffset);
        byteOffset += ZENGIN_RECORD_LENGTH;
        const separator = recordNumber === recordCount ? endSeparator :
            separators[lineEnding === "mixed" ? perRecordSeparators[recordNumber - 1] : lineEnding];
        bytes.set(separator, byteOffset);
        byteOffset += separator.length;
    }
    if (eof)
        bytes[byteOffset] = eofByte;
    return success(bytes);
}
function violatesPolicy(present, policy) {
    return present ? policy === "forbid" : policy === "require";
}
function scanSettings(profile, options) {
    const { lineEnding: requested = "auto", finalNewline = "allow", eof = "allow" } = options;
    if (requested !== "auto" && !profile.lineEndings.includes(requested))
        return failure({ code: "invalid_option", field: "lineEnding" });
    if (!policies.includes(finalNewline) || (requested === "none" && finalNewline === "require" && !profile.allowsMixedLineEndings)) {
        return failure({ code: "invalid_option", field: "finalNewline" });
    }
    if (!policies.includes(eof) || (eof === "require" && !profile.allowsEof)) {
        return failure({ code: "invalid_option", field: "eof" });
    }
    return success({ profile, requested, finalNewline, eof });
}
/** Request a full window, or the remaining bytes if the input has ended. */
function* scanRecords({ profile, requested, finalNewline, eof }, records) {
    let prefix = yield { offset: 0, length: 2 };
    if (prefix[0] === 0xef && prefix[1] === 0xbb)
        prefix = yield { offset: 0, length: 3 };
    if (prefix[0] === 0 && prefix[1] === 0)
        prefix = yield { offset: 0, length: 4 };
    if (hasUnicodeBom(prefix))
        return failure({ code: "unsupported_encoding", byteOffset: 0, actual: "Unicode BOM" });
    let lineEnding = requested === "auto" ? undefined : requested;
    let recordSeparators;
    const allowMixed = requested === "auto" && profile.allowsMixedLineEndings;
    let header;
    let trailer;
    let trailerOffset = 0;
    let dataCount = 0;
    let totalAmount = 0n;
    let byteOffset = 0;
    let recordNumber = 1;
    while (true) {
        const segment = yield { offset: byteOffset, length: ZENGIN_RECORD_LENGTH };
        if (segment.length === 0)
            break;
        const location = { recordNumber, byteOffset };
        const control = segment.findIndex(byte => byte === 0x0d || byte === 0x0a || byte === eofByte);
        if (control >= 0) {
            const recordType = getRecordType(segment[0]);
            return failure({ ...location, code: segment[control] === eofByte ? "invalid_eof" : "invalid_length",
                ...(recordType ? { recordType } : {}),
                byteOffset: byteOffset + control, expected: ZENGIN_RECORD_LENGTH, actual: control });
        }
        const parsed = readRecord(segment, profile, location);
        if (!parsed.ok)
            return parsed;
        const record = parsed.value;
        const recordType = record.type;
        const expected = !header ? "header" : trailer ? "end" : "data";
        if ((recordType === "header" && header) || (recordType === "trailer" && trailer)) {
            return failure({ ...location, code: "duplicate_record", recordType });
        }
        if (recordType !== expected && !(expected === "data" && dataCount > 0 && recordType === "trailer")) {
            return failure({ ...location, code: "record_order", recordType, expected });
        }
        byteOffset += ZENGIN_RECORD_LENGTH;
        // A boundary may contain CRLF, an EOF marker, and the first byte of trailing data.
        const boundary = yield { offset: byteOffset, length: 4 };
        const actualEnding = lineEndingAt(boundary, 0);
        const separatorLength = separators[actualEnding].length;
        if (recordType === "end" && header && trailer && lineEnding !== undefined) {
            const terminal = { recordType, recordNumber, byteOffset };
            if (violatesPolicy(actualEnding !== "none", finalNewline)) {
                return failure({ ...terminal, code: "invalid_line_ending", expected: finalNewline === "require" ? "final newline" : "none",
                    actual: actualEnding });
            }
            if (!profile.lineEndings.includes(actualEnding) ||
                (actualEnding !== "none" && !profile.allowsMixedLineEndings && actualEnding !== lineEnding)) {
                return failure({ ...terminal, code: "invalid_line_ending",
                    expected: profile.allowsMixedLineEndings ? profile.lineEndings.join("|") : lineEnding, actual: actualEnding });
            }
            byteOffset += separatorLength;
            const hasEof = boundary[separatorLength] === eofByte;
            if (violatesPolicy(hasEof, profile.allowsEof ? eof : "forbid")) {
                return failure({ code: "invalid_eof", recordType, recordNumber, byteOffset, expected: profile.allowsEof ? eof : "forbid" });
            }
            byteOffset += Number(hasEof);
            const suffixLength = separatorLength + Number(hasEof);
            if (boundary.length > suffixLength) {
                const extraByte = boundary[suffixLength];
                const extraType = getRecordType(extraByte);
                if (!hasEof && extraType && extraType !== "data") {
                    const extra = yield { offset: byteOffset, length: ZENGIN_RECORD_LENGTH };
                    if (extra.length === ZENGIN_RECORD_LENGTH) {
                        return failure({ code: "duplicate_record", recordType: extraType, recordNumber: recordNumber + 1, byteOffset });
                    }
                }
                return failure({ code: extraByte === eofByte ? "invalid_eof" : "trailing_data", recordType, recordNumber, byteOffset });
            }
            const totals = [];
            const trailerLocation = { recordType: "trailer", recordNumber: recordNumber - 1 };
            if (trailer.count !== dataCount) {
                totals.push({ ...trailerLocation, code: "count_mismatch", field: "count",
                    byteOffset: trailerOffset + zenginRecordLayouts.trailer.count.offset });
            }
            if (trailer.totalAmount !== totalAmount) {
                totals.push({ ...trailerLocation, code: "amount_mismatch", field: "totalAmount",
                    byteOffset: trailerOffset + zenginRecordLayouts.trailer.totalAmount.offset });
            }
            if (totals.length)
                return failure(...totals);
            return success({ header, trailer, framing: {
                    lineEnding,
                    ...(recordSeparators ? { recordSeparators } : {}),
                    finalNewline: actualEnding !== "none",
                    ...(actualEnding !== "none" && actualEnding !== lineEnding ? { finalLineEnding: actualEnding } : {}),
                    eof: hasEof,
                } });
        }
        switch (recordType) {
            case "header":
                header = record;
                break;
            case "data": {
                if (dataCount >= MAX_TRANSFER_COUNT) {
                    return failure({ ...location, code: "field_overflow", field: "count", expected: MAX_TRANSFER_COUNT, actual: dataCount + 1 });
                }
                dataCount++;
                records?.push(record);
                totalAmount += record.amount;
                break;
            }
            case "trailer":
                trailer = record;
                trailerOffset = location.byteOffset;
                break;
        }
        if (boundary.length === 0)
            break;
        if (boundary[0] === eofByte || boundary[separatorLength] === eofByte) {
            return failure({ code: "invalid_eof", recordType, recordNumber, byteOffset: byteOffset + separatorLength });
        }
        lineEnding ?? (lineEnding = actualEnding);
        if (!profile.lineEndings.includes(actualEnding) || (!allowMixed && actualEnding !== lineEnding)) {
            return failure({ code: "invalid_line_ending", recordType, recordNumber, byteOffset, expected: requested === "auto"
                    && !profile.lineEndings.includes(actualEnding) ? profile.lineEndings.join("|") : lineEnding, actual: actualEnding });
        }
        if (lineEnding !== "mixed" && actualEnding !== lineEnding) {
            if (records)
                recordSeparators = new Array(recordNumber - 1).fill(lineEnding);
            lineEnding = "mixed";
        }
        recordSeparators?.push(actualEnding);
        byteOffset += separatorLength;
        recordNumber++;
    }
    const recordType = !header ? "header" : dataCount === 0 ? "data" : !trailer ? "trailer" : "end";
    return failure({ code: "missing_record", recordType, recordNumber: byteOffset === 0 ? 1 : (header ? 2 : 1) + dataCount + Number(!!trailer),
        byteOffset });
}
function scanZenginFile(bytes, options, records) {
    const profile = getProfile(options);
    if (!profile)
        return failure({ code: "invalid_option", field: "profile" });
    if (!isByteArray(bytes))
        return failure({ code: "invalid_format", expected: "Uint8Array" });
    const settings = scanSettings(profile, options);
    if (!settings.ok)
        return settings;
    const scanner = scanRecords(settings.value, records);
    let step = scanner.next();
    while (!step.done) {
        const { offset, length } = step.value;
        step = scanner.next(bytes.subarray(offset, offset + length));
    }
    return step.value;
}
export function parseZenginFile(bytes, options = {}) {
    const records = [];
    const result = scanZenginFile(bytes, options, records);
    if (!result.ok)
        return result;
    const { header, trailer, framing } = result.value;
    return success({ header, records, trailer, framing });
}
export function validateZenginFile(bytes, options = {}) {
    const result = scanZenginFile(bytes, options);
    return result.ok ? success(undefined) : result;
}
export function inspectZenginFile(bytes, options = {}) {
    return inspectionResult(scanZenginFile(bytes, options));
}
function inspectionResult(result) {
    if (!result.ok)
        return result;
    const { trailer, framing } = result.value;
    return success({ count: trailer.count, totalAmount: trailer.totalAmount, framing });
}
export async function inspectZenginStream(chunks, options = {}) {
    const profile = getProfile(options);
    if (!profile)
        return failure({ code: "invalid_option", field: "profile" });
    if (chunks == null || typeof chunks[Symbol.asyncIterator] !== "function") {
        return failure({ code: "invalid_format", expected: "AsyncIterable<Uint8Array>" });
    }
    const settings = scanSettings(profile, options);
    if (!settings.ok)
        return settings;
    const input = new StreamWindow();
    const scanner = scanRecords(settings.value);
    let step = scanner.next();
    let received = 0;
    for await (const chunk of chunks) {
        if (!isByteArray(chunk))
            return failure({ code: "invalid_format", expected: "Uint8Array", byteOffset: received });
        if (chunk.length === 0)
            continue;
        received += chunk.length;
        input.supply(chunk);
        while (!step.done) {
            const { offset, length } = step.value;
            const bytes = input.read(offset, length);
            if (!bytes)
                break;
            step = scanner.next(bytes);
        }
        if (step.done)
            return inspectionResult(step.value);
    }
    while (!step.done) {
        const { offset, length } = step.value;
        step = scanner.next(input.read(offset, length, true));
    }
    return inspectionResult(step.value);
}
