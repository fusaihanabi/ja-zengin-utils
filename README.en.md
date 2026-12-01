# ja-zengin-utils

TypeScript utilities for Zengin kana and Japanese bulk bank transfer files with 120-byte fixed-width records. The package provides ESM and type declarations for ES2020-compatible browsers and Node.js and has zero runtime dependencies.

[日本語](README.md) · [Live demo](https://fusaihanabi.github.io/ja-zengin-utils/) · [API](API.md) · [CDN](#cdn) · [Related libraries](#related-libraries) · [Wire formats and sources](SPECIFICATION.md) · [Changelog](CHANGELOG.md)

## Usage

`npm install ja-zengin-utils` will be available after publication. From the source checkout, run `npm run build` to use the entry point at `dist/index.js`.

```ts
import { createZenginFile, inspectZenginFile, normalizeZenginKana, validateRecipientName } from "ja-zengin-utils"

const profile = "chiba-web-eb"
const { value: recipientName } = normalizeZenginKana("デモ カナ")
const nameCheck = validateRecipientName(recipientName, { profile })
if (!nameCheck.ok) throw new Error("Check the recipient name")

const output = createZenginFile({
  header: {
    type: "header",
    payerCode: "0000000021", payerName: "ｶ)ﾃﾞﾓｹｲﾘ", transferDate: "0425",
    originator: { bankCode: "0000", branchCode: "000", depositType: "1", accountNumber: "0000001" },
  },
  records: [{
    type: "data",
    recipient: {
      bankCode: "0000", branchCode: "000", depositType: "1", accountNumber: "0000002", recipientName,
    },
    amount: 12500n,
  }],
}, { profile, lineEnding: "crlf" })

if (output.ok) {
  const inspection = inspectZenginFile(output.value, { profile })
  if (inspection.ok) console.log(inspection.value.totalAmount) // 12500n
}
```

The example uses fictional data and all-zero bank and branch placeholders. Keep identifiers as ASCII digit strings to preserve leading zeros. Amounts are whole-yen `bigint` values. File APIs take and return `Uint8Array` values. In a browser use `new Uint8Array(await file.arrayBuffer())`. In Node.js pass the buffer returned by `readFile`.

Input normalization is explicit and returns a change list. `validateRecipientName` checks the recipient name on its own under the selected bank profile. Record and file writers validate incoming values and apply the specified field padding. Diagnostics contain error codes and location metadata and omit raw account numbers, names, and amounts.

`inspectZenginFile` validates the file and returns its count, total amount, and framing information. Use `parseZenginFile` to read the individual records.

To inspect a file as it is read, pass an async iterable of byte chunks to `inspectZenginStream`. In Node.js, use `createReadStream`.

```ts
import { createReadStream } from "node:fs"
import { inspectZenginStream } from "ja-zengin-utils"

const result = await inspectZenginStream(createReadStream("fictional-zengin.dat"), { profile: "chiba-web-eb" })
if (result.ok) console.log(result.value.totalAmount)
```

The [browser demo](docs/app.mjs) shows how to use `File.stream()` as a source.

## CDN

After npm publication, import the ESM entry in the browser from [unpkg](https://unpkg.com/) or [jsDelivr](https://www.jsdelivr.com/) using a pinned version.

```html
<script type="module">
  import { validateZenginKana } from "https://unpkg.com/ja-zengin-utils@0.6.0/dist/index.js"

  const result = validateZenginKana("ﾃﾞﾓ ｶﾅ", { maxBytes: 30 })
  // { ok: true, byteLength: 6 }
</script>
```

The jsDelivr equivalent is `https://cdn.jsdelivr.net/npm/ja-zengin-utils@0.6.0/dist/index.js`. These examples apply after publication. The demo uses the bundled modules.

## Supported files

The first release handles single-batch bulk transfer files with service code `21` and code flag `0`. The two profiles are based on Chiba Bank and Kiraboshi Bank publications. See the [format specification](SPECIFICATION.md) for field, encoding, and framing details. Acceptance and account existence depend on the receiving bank service.

## Development and demo

Run `npm ci`, `npm run typecheck`, `npm test`, `npm run check:package`, and `npm run build:demo`. Recipient name validation, sample file generation, and local file inspection run inside the browser. Serve `docs/` over HTTP to preview it locally. [Live demo](https://fusaihanabi.github.io/ja-zengin-utils/) · [Demo source](docs/index.html)

## Related libraries

These libraries can help build the transfer request form around the file workflow.

| Library | Use it for | Links |
| --- | --- | --- |
| `normalize-ja-input` | Normalizing width, spaces, and hyphen variants in general form fields | [GitHub](https://github.com/fusaihanabi/normalize-ja-input) · [Live demo](https://fusaihanabi.github.io/normalize-ja-input/) |
| `ja-form-validators` | Validating postal codes, phone numbers, and furigana | [GitHub](https://github.com/fusaihanabi/ja-form-validators) · [Live demo](https://fusaihanabi.github.io/ja-form-validators/) |
| `tiny-ja-date` | Displaying dates in Japanese and computing dates with configurable business-day rules | [GitHub](https://github.com/fusaihanabi/tiny-ja-date) · [Live demo](https://fusaihanabi.github.io/tiny-ja-date/) |
| `ja-char-check` | Checking encoding compatibility and byte counts before exporting files such as CSV | [GitHub](https://github.com/fusaihanabi/ja-char-check) · [Live demo](https://fusaihanabi.github.io/ja-char-check/) |
| `ja-ime-utils` | Distinguishing Japanese IME confirmation from form submission | [GitHub](https://github.com/fusaihanabi/ja-ime-utils) · [Live demo](https://fusaihanabi.github.io/ja-ime-utils/) |
| `ja-input-mask` | Formatting input with IME support while preserving leading zeros in account numbers | [GitHub](https://github.com/fusaihanabi/ja-input-mask) · [Live demo](https://fusaihanabi.github.io/ja-input-mask/) |
| `tiny-ja-money` | Parsing, formatting, and allocating whole-yen amounts for payment workflows | [GitHub](https://github.com/fusaihanabi/tiny-ja-money) · [Live demo](https://fusaihanabi.github.io/tiny-ja-money/) |

[Fusai Hanabi OSS](https://dl.fusai-hanabi.com/)

MIT licensed. [LICENSE](LICENSE)
