export type RecordType = "header" | "data" | "trailer" | "end"

export type ZenginErrorCode =
  | "invalid_length" | "invalid_format" | "invalid_character" | "invalid_padding"
  | "required_field" | "field_overflow" | "invalid_date" | "invalid_amount"
  | "invalid_deposit_type" | "invalid_reference" | "invalid_record_type"
  | "unsupported_encoding" | "unsupported_transfer_type" | "invalid_option"
  | "missing_record" | "duplicate_record" | "record_order" | "invalid_line_ending"
  | "invalid_eof" | "trailing_data" | "count_mismatch" | "amount_mismatch"

export interface ZenginIssue {
  readonly code: ZenginErrorCode
  readonly recordNumber?: number
  readonly recordType?: RecordType
  readonly field?: string
  /** Zero-based offset in the supplied bytes or the prospective output. */
  readonly byteOffset?: number
  /** Zero-based UTF-16 index of an invalid character in the supplied text field. */
  readonly inputIndex?: number
  readonly expected?: number | string
  readonly actual?: number | string
}

export type ZenginResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly ZenginIssue[] }

export function success<T>(value: T): ZenginResult<T> {
  return { ok: true, value }
}

export function failure<T>(...issues: ZenginIssue[]): ZenginResult<T> {
  return { ok: false, issues }
}
