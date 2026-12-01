# Changelog

## 0.6.0 — Unreleased

- Added `inspectZenginStream` for file summaries from an async iterable of byte chunks. Stream and byte-array inspection share validation and report the same file offsets.
- Updated the browser demo to read files in chunks and cancel the previous read when the file or bank profile changes.

## 0.5.0

- Added `inspectZenginFile` to validate a file and return its verified count, total amount, and framing without retaining the detail records or the mixed-separator history.
- Updated the demo and the README usage examples to display file summaries using `inspectZenginFile`.

## 0.4.1

- Reduced memory use during `validateZenginFile` by validating detail records and separators without retaining them for the rest of the scan.

## 0.4.0

- Added `validateRecipientName` for standalone name validation using the same bank profile rules as account validation and record creation.
- Updated the README examples and demo to validate recipient names with the selected bank profile.

## 0.3.0

- Added runtime argument checks to the kana predicate, validator, and normalizer. Invalid options produce an `invalid_option` result before normalization can change the input.
- Added `invalid_format` to `ZenginKanaIssue` for non-string validation input. TypeScript callers with an exhaustive check of kana issue codes need to handle the new code. Normalizing a non-string value throws `TypeError` with the message `value must be a string`.

## 0.2.0

- Added `inputIndex` to invalid-character diagnostics for account validation and record and file creation. It locates each invalid character in the supplied text field using UTF-16 indices.

## 0.1.2

- Fixed Kiraboshi parsing with an explicit inter-record separator and an independent final newline, including files with no inter-record separators.
- Documented the creation and parsing byte offsets for invalid characters in record text fields.

## 0.1.1

- Added GitHub and live-demo links for ja-char-check, ja-ime-utils, ja-input-mask, and tiny-ja-money to both READMEs and the demo.
- Linked the published GitHub Pages demo and updated the version in the npm CDN examples.

## 0.1.0

- Added byte-based validation and explicit normalization for Zengin kana, with positional change details and corporate abbreviation formatting.
- Added Japanese bank account format validation, including explicit padding for short account numbers.
- Added bulk transfer record and file generation, parsing, and validation for service code `21` using the single-byte `0` repertoire.
- Added Chiba Web-EB and Kiraboshi Business Net profiles, exact yen totals, and redacted structured diagnostics.
- Added a local-processing GitHub Pages demo, fictional sample data, boundary tests, and npm package checks.
- Preserved leading name spaces for the Kiraboshi profile, validated binary inputs at runtime, and improved file-ending diagnostics.
