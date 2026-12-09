import assert from "node:assert/strict"
import type * as StationAbbreviations from "@/lib/tfl/station-abbreviations"
import type { Check } from "./check"

type Impl = typeof StationAbbreviations

export const headingLadderChecks: readonly Check<Impl>[] = [
  {
    name: "every direction steps full, then DBound · Plat, then D · P",
    run: (impl) => {
      for (const [full, middle, short] of [
        ["Northbound", "NBound", "NB"],
        ["Southbound", "SBound", "SB"],
        ["Eastbound", "EBound", "EB"],
        ["Westbound", "WBound", "WB"],
      ] as const) {
        assert.deepEqual(impl.arrivalsHeadingLadder(`${full} · Platform 3`), [
          `${full} · Platform 3`,
          `${middle} · Plat 3`,
          `${short} · P3`,
        ])
      }
    },
  },
]
