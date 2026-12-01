import { createZenginFile, inspectZenginStream, normalizeZenginKana, validateRecipientName, zenginProfiles, zenginRecordLayouts } from "./lib/index.js"
import { sampleTransfer } from "./sample.mjs"

const element = id => document.getElementById(id)
const profile = element("profile")
const lineEnding = element("line-ending")
const eof = element("eof")
const kana = element("kana")
const preview = element("kana-preview")
const download = element("download")
const file = element("file")
const parseButton = element("parse")
const parseResult = element("parse-result")
const parseErrors = element("parse-errors")
const endingLabels = { none: "なし", crlf: "CRLF", cr: "CR", lf: "LF", mixed: "混在" }
const issueLabels = {
  invalid_character: "使用できない文字",
  field_overflow: "項目の上限超過",
  required_field: "必須項目が空欄です",
  invalid_length: "レコード長の不一致",
  invalid_format: "項目の形式不正",
  invalid_padding: "パディングの不正",
  invalid_date: "日付の不正",
  invalid_amount: "金額の不正",
  invalid_deposit_type: "預金種目の不正",
  invalid_reference: "EDI識別表示の不正",
  invalid_record_type: "レコード区分の不正",
  unsupported_encoding: "対応外の文字コードまたはバイト",
  unsupported_transfer_type: "対応外の種別コード",
  invalid_option: "仕様設定の不正",
  missing_record: "必要なレコードがありません",
  duplicate_record: "構造レコードの重複",
  record_order: "レコード順序の不正",
  invalid_line_ending: "改行の不正",
  invalid_eof: "EOFの不正",
  trailing_data: "エンドレコード後に余分なデータがあります",
  count_mismatch: "トレーラーの件数不一致",
  amount_mismatch: "トレーラーの金額不一致",
}
const amountFormat = new Intl.NumberFormat("ja-JP")
const recipientNameMaxBytes = zenginRecordLayouts.data.recipientName.length
let objectUrl
let parseRevision = 0
let fileReader

function status(id, message, kind = "") {
  const target = element(id)
  target.textContent = message
  target.dataset.kind = kind
}

function showRecipientNameStatus(id, value) {
  const validation = validateRecipientName(value, { profile: profile.value })
  if (validation.ok) {
    status(id, `有効 · ${validation.value.byteLength} / ${recipientNameMaxBytes} バイト`, "success")
    return
  }
  const issue = validation.issues[0]
  const detail = issue.inputIndex === undefined ? "" : `（文字列位置 ${issue.inputIndex + 1}、UTF-16）`
  const message = issue.code === "invalid_padding" ? "受取人名の前後のスペースを確認してください" : issueLabels[issue.code] ?? issue.code
  status(id, message + detail, "error")
}

function clearDownload() {
  if (objectUrl) URL.revokeObjectURL(objectUrl)
  objectUrl = undefined
  download.removeAttribute("href")
  download.hidden = true
  status("generate-status", "")
}

function clearParse() {
  parseRevision++
  if (fileReader) {
    const reader = fileReader
    fileReader = undefined
    void reader.cancel().catch(() => {})
  }
  parseButton.disabled = !file.files.length
  parseResult.hidden = true
  parseErrors.hidden = true
  parseErrors.replaceChildren()
  status("parse-status", "")
}

function refreshProfile() {
  const settings = zenginProfiles[profile.value]
  const selected = lineEnding.value
  lineEnding.replaceChildren(...settings.lineEndings.map(value => new Option(endingLabels[value], value)))
  if (settings.lineEndings.includes(selected)) lineEnding.value = selected
  element("eof-option").hidden = !settings.allowsEof
  if (!settings.allowsEof) eof.checked = false
  showRecipientNameStatus("kana-status", kana.value)
  if (!preview.hidden) showNormalizedKana()
  clearDownload()
  clearParse()
}

kana.addEventListener("input", () => {
  preview.hidden = true
  showRecipientNameStatus("kana-status", kana.value)
})
profile.addEventListener("change", refreshProfile)
lineEnding.addEventListener("change", clearDownload)
eof.addEventListener("change", clearDownload)
file.addEventListener("change", clearParse)
window.addEventListener("pagehide", clearDownload)

if (navigator.clipboard?.writeText) {
  for (const button of document.querySelectorAll("button[data-copy]")) {
    button.hidden = false
    button.addEventListener("click", async () => {
      const feedback = button.closest("section").querySelector("[data-copy-status]")
      try {
        await navigator.clipboard.writeText(element(button.dataset.copy).textContent)
        feedback.textContent = "クリップボードにコピーしました。"
        feedback.dataset.kind = "success"
      } catch {
        feedback.textContent = "コードを選択してコピーしてください。"
        feedback.dataset.kind = "error"
      }
    })
  }
}

function showNormalizedKana() {
  const result = normalizeZenginKana(kana.value, { profile: zenginProfiles[profile.value].recipientKanaProfile })
  element("kana-output").textContent = result.value
  showRecipientNameStatus("kana-preview-status", result.value)
  element("kana-changes").replaceChildren(...result.changes.slice(0, 30).map(change => {
    const item = document.createElement("li")
    item.textContent = `${change.index + 1}番目  ${JSON.stringify(change.before)} → ${JSON.stringify(change.after)}`
    return item
  }))
  if (result.changes.length > 30) {
    const item = document.createElement("li")
    item.textContent = `ほか ${result.changes.length - 30} 件`
    element("kana-changes").append(item)
  }
  preview.hidden = false
}

element("normalize").addEventListener("click", showNormalizedKana)

element("generate").addEventListener("click", () => {
  clearDownload()
  const result = createZenginFile(sampleTransfer, { profile: profile.value, lineEnding: lineEnding.value, eof: eof.checked })
  if (!result.ok) {
    status("generate-status", issueLabels[result.issues[0].code] ?? result.issues[0].code, "error")
    return
  }
  objectUrl = URL.createObjectURL(new Blob([result.value], { type: "application/octet-stream" }))
  download.href = objectUrl
  download.hidden = false
  status("generate-status", `${result.value.byteLength} バイトのファイルを生成しました。`, "success")
})

async function* fileChunks(reader) {
  while (true) {
    const { done, value } = await reader.read()
    if (done) return
    yield value
  }
}

parseButton.addEventListener("click", async () => {
  const selectedFile = file.files[0]
  if (!selectedFile) return
  clearParse()
  const revision = parseRevision
  const selectedProfile = profile.value
  parseButton.disabled = true
  status("parse-status", "端末内で読み取り中です。")
  let reader
  try {
    reader = selectedFile.stream().getReader()
    fileReader = reader
    const result = await inspectZenginStream(fileChunks(reader), { profile: selectedProfile })
    if (revision !== parseRevision) return
    if (!result.ok) {
      status("parse-status", "ファイルの検証に失敗しました。", "error")
      for (const issue of result.issues.slice(0, 12)) {
        const location = [
          issue.recordNumber === undefined ? null : `レコード ${issue.recordNumber}`,
          issue.field,
          issue.byteOffset === undefined ? null : `バイト位置 ${issue.byteOffset}（0始まり）`,
        ].filter(Boolean).join(" · ")
        const item = document.createElement("li")
        item.textContent = (issueLabels[issue.code] ?? issue.code) + (location ? `（${location}）` : "")
        parseErrors.append(item)
      }
      parseErrors.hidden = false
      return
    }
    const { count, totalAmount, framing } = result.value
    element("parsed-count").textContent = `${amountFormat.format(count)} 件`
    element("parsed-amount").textContent = `${amountFormat.format(totalAmount)} 円`
    element("parsed-ending").textContent = endingLabels[framing.lineEnding]
    element("parsed-eof").textContent = `末尾改行 ${framing.finalNewline ? "あり" : "なし"} / EOF ${framing.eof ? "あり" : "なし"}`
    parseResult.hidden = false
    status("parse-status", "レコード構成、件数、金額が一致しました。", "success")
  } catch {
    if (revision === parseRevision) status("parse-status", "ファイルを読み取れませんでした。", "error")
  } finally {
    if (reader) {
      if (fileReader === reader) {
        fileReader = undefined
        await reader.cancel().catch(() => {})
      }
      reader.releaseLock()
    }
    if (revision === parseRevision) parseButton.disabled = false
  }
})

refreshProfile()
