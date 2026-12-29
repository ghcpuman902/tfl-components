import assert, { AssertionError } from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import { stripVTControlCharacters } from "node:util"
import * as arrivalsEmpty from "@/lib/tfl/arrivals-empty"
import * as boardPanelHold from "@/lib/tfl/board-panel-hold"
import * as boardSetupState from "@/lib/tfl/board-setup-state"
import * as stationAbbreviations from "@/lib/tfl/station-abbreviations"
import * as statusChipAlert from "@/lib/tfl/status-chip-alert"
import { arrivalsHeldChecks } from "./arrivals-empty.checks"
import { boardPanelHoldChecks } from "./board-panel-hold.checks"
import { boardDraftLegacyChecks } from "./board-setup-state.checks"
import { breakExports, runCheck, type Check } from "./check"
import { headingLadderChecks } from "./station-abbreviations.checks"
import { statusChipAlertChecks } from "./status-chip-alert.checks"

// Each group runs against a module whose exports are all wrong. No network,
// no clock: the stand-in is built from the real exports each time.
const failureOf = <Impl>(check: Check<Impl>, impl: Impl): Error | undefined => {
  try {
    runCheck(check, impl)
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error))
  }
  return undefined
}

const groups = [
  ["board panel hold", boardPanelHoldChecks, boardPanelHold],
  ["status chip alert", statusChipAlertChecks, statusChipAlert],
  ["held rail board", arrivalsHeldChecks, arrivalsEmpty],
  ["older saved drafts", boardDraftLegacyChecks, boardSetupState],
  ["heading ladder", headingLadderChecks, stationAbbreviations],
] as const

describe("ported checks fail with the fix in the message", () => {
  for (const [group, checks, real] of groups) {
    describe(group, () => {
      for (const check of checks) {
        it(check.name, () => {
          // Typed loosely on purpose: one loop over groups with different modules.
          const run = check as Check<object>
          const failure = failureOf(run, breakExports(real))
          assert.ok(
            failure,
            `Fix: make "${check.name}" assert something the broken stand-in gets wrong.`
          )
          assert.ok(failure instanceof AssertionError)
          assert.ok(
            failure.message.includes(`Fix: ${check.fix}`),
            `Fix: keep runCheck appending the check's fix to its failure message.`
          )
        })
      }
    })
  }

  it("lets an unexpected exception through instead of reporting a failed assertion", () => {
    const broken: Check<object> = {
      name: "throws",
      fix: "fix the implementation so the check can read its result.",
      run: () => {
        throw new TypeError("Cannot read properties of undefined")
      },
    }
    assert.throws(() => runCheck(broken, {}), TypeError)
  })

  it("every fix is a full instruction, not a restatement of the failure", () => {
    for (const [, checks] of groups) {
      for (const check of checks) {
        assert.match(
          check.fix,
          /^[a-z]/,
          `Fix: start the fix for "${check.name}" with a verb, in lower case.`
        )
        assert.ok(
          check.fix.split(" ").length >= 8 && check.fix.endsWith("."),
          `Fix: write the fix for "${check.name}" as a sentence of at least eight words.`
        )
      }
    }
  })
})

describe("the test runner output shows the fix", () => {
  it("prints Fix: for a failing check under --test-isolation=none", () => {
    const fixture = fileURLToPath(new URL("./fix-output.fixture.ts", import.meta.url))
    const run = spawnSync(
      process.execPath,
      ["--import", "tsx", "--test", "--test-isolation=none", fixture],
      { encoding: "utf8" }
    )
    // FORCE_COLOR makes Node colour the diff, as in "actual: \x1b[33m41".
    const output = stripVTControlCharacters(run.stdout + run.stderr)
    assert.notEqual(
      run.status,
      0,
      "Fix: keep the fixture failing so its output can be read."
    )
    assert.match(
      output,
      /height limit\. Fix: keep the height limit at 40\./,
      `Fix: keep runCheck writing the fix into the stack Node prints. Output:
${output}`
    )
    assert.match(
      output,
      /41 !== 40/,
      "Fix: keep the original assertion diff in the output."
    )
    assert.match(
      output,
      /shape\. Fix: return the rows in board order\./,
      `Fix: keep runCheck writing the fix into the stack Node prints. Output:
${output}`
    )
    assert.match(
      output,
      /actual: 41/,
      "Fix: keep expected, actual and operator on the error."
    )
  })
})
