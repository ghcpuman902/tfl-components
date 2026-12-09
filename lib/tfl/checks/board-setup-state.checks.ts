import assert from "node:assert/strict"
import type * as BoardSetupState from "@/lib/tfl/board-setup-state"
import type { Check } from "./check"

type Impl = typeof BoardSetupState

const OLD_DRAFT = {
  id: "3f0c6a8e-old",
  stage: 5,
  screenProfile: "this",
  stopId: "940GZZLUTWH",
  stopName: "Tower Hill",
  continueWithoutStop: false,
  locationUsed: false,
  lineIds: ["district", "circle"],
  nearbyModes: ["bus"],
  statusLineIds: ["central"],
  keyMode: "skipped",
  setupStarted: true,
  completedStages: [1, 2, 3, 4],
  setupCompleted: true,
}

const reload = (impl: Impl, stored: unknown) =>
  impl.parseBoardSetupDraft(JSON.parse(JSON.stringify(stored)) as unknown)

export const boardDraftLegacyChecks: readonly Check<Impl>[] = [
  {
    name: "a stage saved as a string is read as saved, not worked out from the finished stages",
    fix:
      "in migrateStage (lib/tfl/board-setup-state.ts), read a string stage with Number() before falling back to the finished stages, so the saved stage wins.",
    run: (impl) => {
      for (const stage of [1, 2, 3, 4, 5]) {
        const parsed = reload(impl, { ...OLD_DRAFT, stage: String(stage) })
        assert.equal(parsed?.stage, stage)
        assert.equal(parsed?.stopId, "940GZZLUTWH")
      }
    },
  },
]
