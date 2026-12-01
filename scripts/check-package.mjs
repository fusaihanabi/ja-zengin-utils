import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { copyFileSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const npmCli = process.env.npm_execpath
assert.ok(npmCli, "Run npm run check:package")
const root = fileURLToPath(new URL("../", import.meta.url))
const typescript = fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url))
const temporary = mkdtempSync(join(tmpdir(), "ja-zengin-utils-"))

function run(args, cwd) {
  const result = spawnSync(process.execPath, args, { cwd, encoding: "utf8" })
  assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout)
  return result.stdout
}

try {
  // npm publish --dry-run passes its dry-run setting to the lifecycle scripts.
  const [pack] = JSON.parse(run([npmCli, "pack", "--dry-run=false", "--json", "--ignore-scripts", "--pack-destination", temporary], root))
  const archive = join(temporary, pack.filename)
  assert.equal(statSync(archive, { throwIfNoEntry: false })?.size, pack.size, "npm pack did not write the expected temporary archive")
  const paths = pack.files.map(file => file.path)
  const required = ["dist/index.js", "dist/index.d.ts", "README.md", "README.en.md", "API.md", "SPECIFICATION.md", "CHANGELOG.md", "LICENSE"]
  for (const path of required) assert.ok(paths.includes(path), `Archive missing ${path}`)
  const rootFiles = new Set([...required, "package.json"])
  assert.ok(paths.every(path => rootFiles.has(path) || /^dist\/[a-z]+\.(?:js|d\.ts)$/.test(path)), "Unexpected archive files")
  assert.deepEqual(pack.bundled, [])
  writeFileSync(join(temporary, "package.json"), JSON.stringify({ private: true, type: "module" }))
  run([npmCli, "install", "--dry-run=false", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", archive], temporary)
  run(["--input-type=module", "-e", [
    'import assert from "node:assert/strict"',
    'import { createZenginFile, inspectZenginFile, inspectZenginStream, isZenginKanaCharacter, normalizeZenginKana, parseZenginRecord, validateBankAccount, validateRecipientName, validateZenginFile, validateZenginKana } from "ja-zengin-utils"',
    'assert.equal(validateZenginKana("ｶﾞ").byteLength, 2)',
    'assert.equal(isZenginKanaCharacter(["A"]), false)',
    'assert.deepEqual(validateZenginKana(null), { ok: false, byteLength: null, issues: [{ code: "invalid_format" }] })',
    'const invalidOption = { ok: false, byteLength: null, issues: [{ code: "invalid_option" }] }',
    'assert.deepEqual(normalizeZenginKana("a", null), { value: "a", changes: [], validation: invalidOption })',
    'assert.throws(() => normalizeZenginKana(null), { name: "TypeError", message: "value must be a string" })',
    'const bytes = new Uint8Array(120).fill(32)',
    'bytes[0] = 57',
    'assert.deepEqual(parseZenginRecord(bytes), { ok: true, value: { type: "end" } })',
    'const account = { bankCode: "0000", branchCode: "000", depositType: "1", accountNumber: "0000001", recipientName: "A*" }',
    'assert.deepEqual(validateBankAccount(account), { ok: false, issues: [{ code: "invalid_character", expected: "accountName", field: "recipientName", inputIndex: 1 }] })',
    'assert.deepEqual(validateRecipientName(account.recipientName), validateBankAccount(account))',
    'assert.deepEqual(validateRecipientName(" A", { profile: "kiraboshi-business-net" }), { ok: true, value: { byteLength: 2 } })',
    'const header = { type: "header", payerCode: "0000000001", payerName: "A", transferDate: "0101", originator: account }',
    'const records = [{ type: "data", recipient: { ...account, recipientName: "A" }, amount: 1n }]',
    'const file = createZenginFile({ header, records })',
    'assert.ok(file.ok)',
    'assert.deepEqual(validateZenginFile(file.value), { ok: true, value: undefined })',
    'assert.deepEqual(inspectZenginFile(file.value), { ok: true, value: { count: 1, totalAmount: 1n, framing: { lineEnding: "none", finalNewline: false, eof: false } } })',
    'async function* chunks() { yield file.value.subarray(0, 119); yield file.value.subarray(119) }',
    'assert.deepEqual(await inspectZenginStream(chunks()), inspectZenginFile(file.value))',
  ].join("\n")], temporary)
  copyFileSync(join(root, "scripts", "package-consumer.mts"), join(temporary, "consumer.mts"))
  run([typescript, "--strict", "--noEmit", "--module", "NodeNext", "--target", "ES2020", "consumer.mts"], temporary)
  console.log(`${pack.filename} (${pack.size} bytes, ${paths.length} files): ESM imports and TypeScript declarations verified`)
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
