// Regenerate eslint-house-baseline.json at the repo root.
// Usage: pnpm lint:house-baseline
// The baseline records how many house-rule hits each file already has, so old
// code does not block lint while every NEW hit is reported.

import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const run = spawnSync("pnpm", ["exec", "eslint", ".", "-f", "json"], {
  cwd: ROOT,
  env: { ...process.env, HOUSE_BASELINE: "off" },
  encoding: "utf8",
  maxBuffer: 256 * 1024 * 1024,
})
let report
try {
  report = JSON.parse(run.stdout)
} catch {
  console.error(`eslint did not return JSON.\n${run.stderr}`)
  process.exit(1)
}
const out = {}
const perRule = {}
let total = 0
for (const file of report) {
  const rel = path.relative(ROOT, file.filePath).split(path.sep).join("/")
  for (const m of file.messages) {
    if (!m.ruleId || !m.ruleId.startsWith("house/")) continue
    out[rel] ??= {}
    out[rel][m.ruleId] = (out[rel][m.ruleId] ?? 0) + 1
    perRule[m.ruleId] = (perRule[m.ruleId] ?? 0) + 1
    total++
  }
}
const sorted = Object.fromEntries(
  Object.keys(out)
    .sort()
    .map((k) => [k, out[k]])
)
const target = path.join(ROOT, "eslint-house-baseline.json")
if (total === 0) fs.rmSync(target, { force: true })
else fs.writeFileSync(target, JSON.stringify(sorted, null, 2) + "\n")
console.log(`${total} legacy hit(s) in ${Object.keys(sorted).length} file(s)`)
for (const [rule, count] of Object.entries(perRule).sort())
  console.log(`  ${rule}: ${count}`)
