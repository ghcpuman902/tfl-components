// House lint pack. See rules.mjs for the rules and their messages.

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import * as r from "./rules.mjs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const BASELINE_FILE = path.join(ROOT, "eslint-house-baseline.json")

/**
 * Legacy hits are recorded per file and per rule in
 * `eslint-house-baseline.json` at the repo root. A file may keep exactly the
 * recorded number of hits for a rule. One more hit, and every hit in that
 * file is reported. Fewer hits than recorded is reported too, so a cleanup is
 * locked in. Regenerate with `pnpm lint:house-baseline`.
 *
 * The baseline travels in `settings`, so a change to it also invalidates the
 * ESLint cache. HOUSE_BASELINE=off ignores it (the generator does this).
 */
const readBaseline = () => {
  if (process.env.HOUSE_BASELINE === "off") return {}
  try {
    return JSON.parse(fs.readFileSync(BASELINE_FILE, "utf8"))
  } catch {
    // No baseline: every hit is reported.
    return {}
  }
}

function withBaseline(ruleName, rule) {
  return {
    ...rule,
    create(context) {
      const reports = []
      const proxy = Object.create(context, {
        report: { value: (descriptor) => reports.push(descriptor) },
      })
      const visitors = rule.create(proxy)
      const rel = path
        .relative(ROOT, context.filename)
        .split(path.sep)
        .join("/")
      const baseline = context.settings.houseBaseline ?? {}
      const allowed = baseline[rel]?.[`house/${ruleName}`] ?? 0
      const flush = () => {
        if (reports.length === allowed) return
        if (reports.length > allowed) {
          reports.forEach((d) => context.report(d))
          return
        }
        context.report({
          loc: { line: 1, column: 0 },
          message:
            `house/${ruleName}: this file has ${reports.length} hit(s) but the baseline allows ${allowed}. ` +
            "Good, you fixed some. Fix: run `pnpm lint:house-baseline` to lower the baseline.",
        })
      }
      const previousExit = visitors["Program:exit"]
      return {
        ...visitors,
        "Program:exit"(node) {
          if (previousExit) previousExit(node)
          flush()
        },
      }
    },
  }
}

const rawRules = {
  "no-eyebrow-caps": r.noEyebrowCaps,
  "min-input-font-size": r.minInputFontSize,
  "no-placeholder-text": r.noPlaceholderText,
  "no-hardcoded-hex-class": r.noHardcodedHexClass,
  "no-dash-in-copy": r.noDashInCopy,
  "no-stroke-opacity": r.noStrokeOpacity,
  "stroke-width-token": r.strokeWidthToken,
}

export const plugin = {
  meta: { name: "eslint-plugin-house", version: "0.1.0" },
  rules: Object.fromEntries(
    Object.entries(rawRules).map(([name, rule]) => [
      name,
      withBaseline(name, rule),
    ])
  ),
}

/** Flat config: every house rule on app source, with the per-file baseline. */
export const house = [
  {
    files: ["**/*.{js,jsx,ts,tsx,mjs}"],
    ignores: ["**/*.test.ts", "e2e/**", "eslint/house/**"],
    plugins: { house: plugin },
    settings: { houseBaseline: readBaseline() },
    rules: Object.fromEntries(
      Object.keys(rawRules).map((name) => [`house/${name}`, "error"])
    ),
  },
]
