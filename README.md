# ja-zengin-utils

日本の全銀カナと、総合振込の120バイト固定長ファイルを扱う TypeScript ライブラリです。ESM と型定義を提供し、ES2020 対応のブラウザと Node.js で動作します。実行時の依存パッケージはありません。

[English](README.en.md) · [ライブデモ](https://fusaihanabi.github.io/ja-zengin-utils/) · [API](API.md) · [CDN](#cdn) · [関連ライブラリ](#関連ライブラリ) · [対応仕様と出典](SPECIFICATION.md) · [変更履歴](CHANGELOG.md)

## 使い方

`npm install ja-zengin-utils` は npm 公開後に利用できます。開発中はこのディレクトリで `npm run build` を実行すると `dist/index.js` を読み込めます。

```ts
import { createZenginFile, inspectZenginFile, normalizeZenginKana, validateRecipientName } from "ja-zengin-utils"

const profile = "chiba-web-eb"
const { value: recipientName } = normalizeZenginKana("デモ カナ")
const nameCheck = validateRecipientName(recipientName, { profile })
if (!nameCheck.ok) throw new Error("受取人名を確認してください")

const file = createZenginFile({
  header: {
    type: "header",
    payerCode: "0000000021",
    payerName: "ｶ)ﾃﾞﾓｹｲﾘ",
    transferDate: "0425",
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

if (file.ok) {
  const inspection = inspectZenginFile(file.value, { profile })
  if (inspection.ok) console.log(inspection.value.totalAmount) // 12500n
}
```

例はすべて架空です。銀行・支店コードのゼロは形式確認用のプレースホルダーです。金額には円単位の `bigint` を使い、銀行・支店・口座の各番号は半角数字の文字列で渡します。ブラウザでは `new Uint8Array(await file.arrayBuffer())`、Node.js では `readFile` の戻り値を直接解析できます。

正規化では変換箇所を取得できます。`validateRecipientName` は指定した銀行プロファイルで受取人名だけを検証します。振込ファイル生成時は渡された値を検証し、数字・文字項目を規定のバイト幅に整形します。診断にはコード、項目名、レコード番号、バイト位置などが含まれ、元の口座番号・受取人名・金額は含まれません。

`inspectZenginFile` はファイルを検証し、件数、合計金額、改行情報を返します。各明細を読み出す場合は `parseZenginFile` を使います。

ファイルを分割して読み込む場合は `inspectZenginStream` にバイト列の非同期イテレーターを渡します。Node.js では `createReadStream` を使えます。

```ts
import { createReadStream } from "node:fs"
import { inspectZenginStream } from "ja-zengin-utils"

const result = await inspectZenginStream(createReadStream("fictional-zengin.dat"), { profile: "chiba-web-eb" })
if (result.ok) console.log(result.value.totalAmount)
```

ブラウザでの利用例は、`File.stream()` を使う [デモ](docs/app.mjs) にあります。

## CDN

npm 公開後は、バージョンを指定して [unpkg](https://unpkg.com/) または [jsDelivr](https://www.jsdelivr.com/) からブラウザ用の ESM を読み込めます。

```html
<script type="module">
  import { validateZenginKana } from "https://unpkg.com/ja-zengin-utils@0.6.0/dist/index.js"

  const result = validateZenginKana("ﾃﾞﾓ ｶﾅ", { maxBytes: 30 })
  // { ok: true, byteLength: 6 }
</script>
```

jsDelivr の配布先は `https://cdn.jsdelivr.net/npm/ja-zengin-utils@0.6.0/dist/index.js` です。掲載の URL は公開後の利用例です。デモは同梱のモジュールを使います。

## 対応範囲

初期版は総合振込（種別 `21`、コード区分 `0`）の単一ファイルに対応します。千葉銀行ときらぼし銀行の公開資料を基にしたプロファイルを用意しています。各プロファイルが扱う項目値、文字、改行、終端の詳細は [対応仕様と出典](SPECIFICATION.md) に記載しています。送信先サービスでの受入条件や銀行・支店・口座の実在性は別途確認してください。

## 開発とデモ

```sh
npm ci
npm run typecheck
npm test
npm run check:package
npm run build:demo
```

ライブデモでは受取人名の検証、架空の総合振込ファイルの生成・保存、端末上のファイルの検証と概要表示をブラウザ内で試せます。ローカルで確認する場合は `docs/` を HTTP で配信します。[ライブデモ](https://fusaihanabi.github.io/ja-zengin-utils/) · [デモソース](docs/index.html)

## 関連ライブラリ

振込申請フォームの表記ゆれや連絡先の形式を整えたり、振込指定日のUIを作ったりするときに組み合わせられます。

| ライブラリ | 用途 | リンク |
| --- | --- | --- |
| `normalize-ja-input` | 全角・半角、空白、ハイフンなど、フォーム入力の表記ゆれを整える | [GitHub](https://github.com/fusaihanabi/normalize-ja-input) · [ライブデモ](https://fusaihanabi.github.io/normalize-ja-input/) |
| `ja-form-validators` | 郵便番号、電話番号、フリガナなど、申請フォームの入力形式を検証する | [GitHub](https://github.com/fusaihanabi/ja-form-validators) · [ライブデモ](https://fusaihanabi.github.io/ja-form-validators/) |
| `tiny-ja-date` | 振込指定日などの日付を日本語で表示し、設定した営業日ルールで日付を計算する | [GitHub](https://github.com/fusaihanabi/tiny-ja-date) · [ライブデモ](https://fusaihanabi.github.io/tiny-ja-date/) |
| `ja-char-check` | CSVなどの出力前に文字コードの互換性とバイト数を確認する | [GitHub](https://github.com/fusaihanabi/ja-char-check) · [ライブデモ](https://fusaihanabi.github.io/ja-char-check/) |
| `ja-ime-utils` | 日本語入力の変換確定とフォームの送信操作を区別する | [GitHub](https://github.com/fusaihanabi/ja-ime-utils) · [ライブデモ](https://fusaihanabi.github.io/ja-ime-utils/) |
| `ja-input-mask` | 口座番号の先頭ゼロを保持しながら、IMEに配慮して入力欄を整形する | [GitHub](https://github.com/fusaihanabi/ja-input-mask) · [ライブデモ](https://fusaihanabi.github.io/ja-input-mask/) |
| `tiny-ja-money` | 円額の読み取り・表示や、支払額の計算・按分を行う | [GitHub](https://github.com/fusaihanabi/tiny-ja-money) · [ライブデモ](https://fusaihanabi.github.io/tiny-ja-money/) |

[Fusai Hanabi OSS](https://dl.fusai-hanabi.com/)

MIT ライセンス。 [LICENSE](LICENSE)
