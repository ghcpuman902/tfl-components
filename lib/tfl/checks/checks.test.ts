import assert, { AssertionError } from "node:assert/strict"
import { describe, it } from "node:test"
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
