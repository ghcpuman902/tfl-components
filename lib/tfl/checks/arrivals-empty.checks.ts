import assert from "node:assert/strict"
import type * as ArrivalsEmpty from "@/lib/tfl/arrivals-empty"
import type { Check } from "./check"

type Impl = typeof ArrivalsEmpty

export const arrivalsHeldChecks: readonly Check<Impl>[] = [
  {
    name: "has the failure copy",
    fix:
      "restore ARRIVALS_ERROR_COPY to \"Couldn't load arrivals.\" in lib/tfl/arrivals-empty.ts, or change this check in the same commit if the copy changed on purpose.",
    run: (impl) => {
      assert.equal(impl.ARRIVALS_ERROR_COPY, "Couldn't load arrivals.")
    },
  },
  {
    name: "a failed fetch holds the failed state whatever else is true",
    fix:
      "make resolveArrivalsHold return \"failed\" whenever failed is true, before it looks at loading, rows or loaded, so a retry never reshapes the board.",
    run: (impl) => {
      for (const loading of [false, true]) {
        for (const rowCount of [0, 3]) {
          for (const loaded of [false, true]) {
            assert.equal(
              impl.resolveArrivalsHold({ loading, failed: true, rowCount, loaded }),
              "failed"
            )
          }
        }
      }
    },
  },
  {
    name: "a held board always fills at least one tile, whatever the page size",
    fix:
      "make arrivalsHeldTiles return at least one tile for a page size of 0 or undefined, for example Math.max(1, pageSize ?? 1).",
    run: (impl) => {
      assert.deepEqual(impl.arrivalsHeldTiles("failed", 0), ["note"])
      assert.deepEqual(impl.arrivalsHeldTiles("loading", 0), ["skeleton"])
      assert.deepEqual(impl.arrivalsHeldTiles("failed"), ["note"])
      assert.deepEqual(impl.arrivalsHeldTiles("loading", undefined), ["skeleton"])
    },
  },
]
