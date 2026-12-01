# API

The package exports named ESM functions and TypeScript declarations. The [wire specification](SPECIFICATION.md) lists byte positions, bank profiles, and primary sources.

## Kana and account helpers

| Export | Input and result |
|---|---|
| `isZenginKanaCharacter(value, profile?)` | Returns whether a single character is in the selected repertoire. Returns `false` for non-string values or unsupported profiles. |
| `validateZenginKana(value, options?)` | Returns `{ ok, byteLength }` and, on failure, `issues`. A non-string value produces `invalid_format`. Invalid options produce `invalid_option`. `byteLength` is `null` in either case and when a character falls outside the selected repertoire. |
| `normalizeZenginKana(value, options?)` | Returns `{ value, changes, validation }`. Each change has `index`, `before`, and `after`. A non-string value throws `TypeError` with the message `value must be a string`. For a string with invalid options, the result contains the original string, empty `changes`, and an `invalid_option` validation failure with `byteLength: null`. |
| `formatCorporateAbbreviation(type, position)` | Returns a kana token such as `"ｶ)"` for `("株式会社", "start")`, `"(ｶ)"` for `"middle"`, or `"(ｶ"` for `"end"`. The caller inserts the token at the intended position. |
| `isBankCode(value)`, `isBranchCode(value)`, `isAccountNumber(value)` | Check exactly 4, 3, or 7 ASCII digits respectively. |
| `formatAccountNumber(value)` | Accepts a string of 1–7 ASCII digits and returns a seven-digit string padded with leading zeros as a `ZenginResult<string>`. |
| `validateRecipientName(value, options?)` | Checks a recipient name using the record writer's rules for the selected bank profile. Returns `ZenginResult<{ readonly byteLength: number }>` with the byte length before record padding on success. |
| `validateBankAccount(account, options?)` | Validates a `RecipientBankAccount` with `bankCode`, `branchCode`, `depositType`, `accountNumber`, and `recipientName`. Returns `ZenginResult<undefined>`. |

Kana options are `profile` (default `accountName`), `maxBytes` (nonnegative safe integer, default unlimited), and `allowEmpty` (default `true`, set to `false` to reject empty and all-space values). Issues and changes use zero-based UTF-16 indices. Change indices refer to the original string. Validation indices refer to the string being validated. `changes` includes input and output text. Keep it local when processing sensitive names.

For kana validation and normalization, omitting options or passing `undefined` uses the defaults. An options argument must otherwise be a non-null object other than an array. An omitted or `undefined` property uses its default. `profile` must be a supported string and `allowEmpty` and normalization switches must be booleans. Each function checks its own options. The input type is checked first, and normalization checks its options before making any changes. A valid limit of `maxBytes: 0` still allows normalization and checks the resulting byte length.

Normalization converts supported hiragana and full-width katakana to half-width kana, converts corresponding full-width letters, digits, selected punctuation and spaces, uppercases ASCII letters, and folds full-width voice marks and yen signs to their wire representations. `expandSmallKana`, `replaceLongVowelMark`, and `replaceMiddleDot` default to `true` and convert common small kana to regular-sized kana, long vowel marks to hyphens, and middle dots to periods. Set the respective option to `false` to retain that distinction. Unsupported characters remain available for review. Values are never truncated. Spacing, kanji readings, and corporate name components should come from the caller. The `corporateAbbreviations` object lists the recognized terms.

The frozen `zenginKanaProfiles` object gives exact character sets. All include uppercase ASCII letters, digits, non-small half-width kana and voice marks. Additional characters are as follows.

| Profile | Additional characters |
|---|---|
| `accountName` | Space, parentheses, period, hyphen |
| `bankName` | Space, hyphen |
| `branchName` | Hyphen |
| `customerCode` | Space |
| `edi` | Space, ASCII backslash, half-width corner brackets, parentheses, hyphen, slash, period |
| `kiraboshiRecipient` | Same as EDI with kana `ｦ` excluded |

`validateRecipientName` uses `ZenginRecordOptions` and defaults to `chiba-web-eb`. It checks the supplied string as-is against the profile's character set, the required name, the 30-byte limit, and the rules for spaces. Both profiles reject trailing spaces. `kiraboshi-business-net` allows leading spaces. Name issues identify `field: "recipientName"`, and an unsupported profile produces `invalid_option` with `field: "profile"`. A non-string name produces `invalid_format`.

## Records and files

| Export | Input and result |
|---|---|
| `createZenginRecord(record, options?)` | Encodes a discriminated `ZenginRecord` into exactly 120 bytes. Returns `ZenginResult<Uint8Array>`. |
| `parseZenginRecord(bytes, options?)` | Parses exactly one 120-byte `Uint8Array` into `ZenginResult<ZenginRecord>`. |
| `createZenginFile(data, options?)` | Encodes `{ header, records }` and generates the trailer and end from the checked input. Returns `ZenginResult<Uint8Array>`. |
| `parseZenginFile(bytes, options?)` | Validates framing, order, fields, count and total amount. Returns `ZenginResult<ParsedZenginFile>` with `header`, `records`, `trailer`, and `framing`. |
| `inspectZenginFile(bytes, options?)` | Applies the same checks as parsing and returns `ZenginResult<ZenginFileInspection>` with the verified `count`, `totalAmount`, and `framing`. |
| `inspectZenginStream(chunks, options?)` | Accepts `AsyncIterable<Uint8Array>` and returns `Promise<ZenginResult<ZenginFileInspection>>`. It applies the same checks and returns the same summary as `inspectZenginFile`. |
| `validateZenginFile(bytes, options?)` | Applies the same checks as parsing and returns `ZenginResult<undefined>`. It scans the supplied byte array one record at a time and discards each detail record and boundary separator after checking it. |
| `summarizeZenginFile({ records })` | Returns `ZenginResult<{ count: number; totalAmount: bigint }>`. Validates detail amounts and computes an exact sum even when it exceeds the trailer width. An empty list has a zero summary. |

`inspectZenginFile` returns its summary after validating the entire file and checking the trailer against the detail records. `totalAmount` is a whole-yen `bigint`. Its framing reports `lineEnding`, `finalNewline`, and `eof`. When a final newline differs from the inter-record convention, `finalLineEnding` gives its type. For mixed separators, `lineEnding` is `"mixed"`. Use `parseZenginFile` to obtain the individual records and the full `recordSeparators` list for mixed files.

`inspectZenginStream` reads one chunk at a time and carries up to 120 bytes across chunk boundaries. Empty chunks are skipped, and offsets in diagnostics are relative to the beginning of the file. The stream must end before inspection can succeed. A chunk that is not a `Uint8Array` produces `invalid_format` at the offset after the earlier chunks. A source error rejects the promise. The iterator is closed on early format failure if it provides `return()`.

Record types are `ZenginHeaderRecord` (`type: "header"`), `ZenginDataRecord` (`"data"`), `ZenginTrailerRecord` (`"trailer"`), and `ZenginEndRecord` (`"end"`). Bank information in `header.originator` and `data.recipient` consists of exact-width strings, with a `depositType` selected from the profile. The recipient must include a `recipientName`. Optional `bankName` and `branchName` are sibling properties on either record. `payerCode` is a 10-digit string. `payerName` is a string and can be empty under the Kiraboshi profile. `transferDate` is `MMDD`. Detail amounts are positive whole-yen `bigint` values. Trailer amounts are nonnegative `bigint` values.

The optional `data.reference` is `{ type: "customer", code1?, code2? }` or `{ type: "edi", information }`. Missing customer codes serialize as spaces. EDI information can be blank while retaining its `Y` indicator. The encoder fills the reserved bytes, transfer service code, encoding flag, clearing house value, and new-code value. Pass C fields without trailing padding. Interior spaces in applicable names and leading/interior spaces in customer or EDI fields are preserved. The Kiraboshi profile also preserves leading spaces in payer, bank and recipient name fields. On parsing, trailing ASCII spaces are field padding. Blank optional bank names, branch names and customer codes are omitted. Parsed detail records include the wire value of `transferClassification`.

The binary readers accept `Uint8Array` views, including Node.js buffers. They interpret the bytes using the supported code flag `0` repertoire. Pass the original bytes so the input's single-byte kana and byte offsets survive intact. A different encoding can produce byte sequences that happen to be valid in this repertoire.

Use `profile: "chiba-web-eb"` (default) or `profile: "kiraboshi-business-net"`. The read options are `lineEnding: "auto" | "none" | "crlf" | "cr" | "lf"` and `finalNewline`/`eof` with `"allow" | "require" | "forbid"` policies. Reading defaults to `"auto"` and `"allow"` within the selected profile. An explicit `lineEnding` applies to every boundary between records. Kiraboshi automatic parsing also accepts a mixture of separators. With either automatic or explicit `lineEnding`, Kiraboshi accepts CRLF, CR, or LF as the final newline when the `finalNewline` policy permits it, including with `lineEnding: "none"`. In the Chiba profile, a final newline must match the inter-record separator.

Write options use a concrete `lineEnding`, a boolean `finalNewline`, and a boolean `eof`. In the Kiraboshi profile `lineEnding: "mixed"` takes a `recordSeparators` array with one entry per boundary between records. An optional `finalLineEnding` specifies an independent end-record newline when `finalNewline: true`. The writer defaults to contiguous records without suffix bytes. To recreate a valid file, pass the parsed data to `createZenginFile(parsed, { profile, ...parsed.framing })` using the same profile.

`ZENGIN_RECORD_LENGTH`, `MAX_TRANSFER_COUNT`, `MAX_TRANSFER_AMOUNT`, `MAX_TOTAL_AMOUNT`, `defaultZenginProfile`, `zenginProfiles`, and `zenginRecordLayouts` expose public metadata for callers.

## Errors and data handling

`ZenginResult<T>` is `{ ok: true; value: T }` or `{ ok: false; issues: readonly ZenginIssue[] }`. Use `issue.code` (`ZenginErrorCode`) to map messages. Issues expose a field name, one-based record number, record type, zero-based byte offset, and safe format or length details when available. In file APIs the byte offset includes framing bytes. The parser stops at the first invalid record or framing error, can report several field issues on that record, and reports both trailer discrepancies when present. The library does no I/O. The returned parsed records and normalization changes contain caller data and should be handled accordingly.

For `invalid_character` in a record text field, `byteOffset` points to the start of the field in the prospective output during creation and to the offending byte in the input during parsing. For example, `AB*` in the first recipient name of a file with no separators yields offset `170` during creation and `172` during parsing.

For `invalid_character` in a text field supplied to `validateRecipientName`, `validateBankAccount`, `createZenginRecord`, or `createZenginFile`, each issue has an `inputIndex`. It is a zero-based UTF-16 index into the exact string passed for that field, using the same units as `validateZenginKana`'s `index`. If you pass normalized text, the index refers to that normalized string. For example, the recipient name `A😀*` produces `inputIndex` values `1` and `3`. File creation still reports the field's output `byteOffset` for both issues. Parsing reports the input `byteOffset` without an `inputIndex`.
