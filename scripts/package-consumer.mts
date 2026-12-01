import { createZenginFile, inspectZenginFile, inspectZenginStream, parseZenginFile, validateRecipientName, validateZenginFile, validateZenginKana } from "ja-zengin-utils"
import type {
  ParseZenginFileOptions, ZenginDataRecord, ZenginFileData, ZenginFileInspection, ZenginIssue, ZenginKanaIssue, ZenginResult,
} from "ja-zengin-utils"

function check(data: ZenginFileData): bigint | readonly ZenginIssue[] {
  const encoded: ZenginResult<Uint8Array> = createZenginFile(data)
  if (!encoded.ok) return encoded.issues
  const decoded = parseZenginFile(encoded.value)
  if (!decoded.ok) return decoded.issues
  const details: readonly ZenginDataRecord[] = decoded.value.records
  return details.reduce((sum, detail) => sum + detail.amount, 0n)
}

function getInputIndex(issue: ZenginIssue): number | undefined {
  return issue.inputIndex
}

function checkRecipientName(value: string): ZenginResult<{ readonly byteLength: number }> {
  return validateRecipientName(value, { profile: "kiraboshi-business-net" })
}

function checkFile(bytes: Uint8Array, options?: ParseZenginFileOptions): ZenginResult<undefined> {
  return validateZenginFile(bytes, options)
}

function checkInspection(bytes: Uint8Array, options?: ParseZenginFileOptions): ZenginResult<ZenginFileInspection> {
  return inspectZenginFile(bytes, options)
}

function checkStream(chunks: AsyncIterable<Uint8Array>, options?: ParseZenginFileOptions): Promise<ZenginResult<ZenginFileInspection>> {
  return inspectZenginStream(chunks, options)
}

const invalidKanaInput: ZenginKanaIssue = { code: "invalid_format" }

export { check, checkFile, checkInspection, checkRecipientName, checkStream, getInputIndex, invalidKanaInput, validateZenginKana }
