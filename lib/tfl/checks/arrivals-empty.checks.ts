import assert from "node:assert/strict"
import type * as ArrivalsEmpty from "@/lib/tfl/arrivals-empty"
import type { Check } from "./check"

type Impl = typeof ArrivalsEmpty

export const arrivalsHeldChecks: readonly Check<Impl>[] = [
  {
    name: "has the failure copy",
    run: (impl) => {
      assert.equal(impl.ARRIVALS_ERROR_COPY, "Couldn't load arrivals.")
    },
  },
  {
    name: "a failed fetch holds the failed state whatever else is true",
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
    run: (impl) => {
      assert.deepEqual(impl.arrivalsHeldTiles("failed", 0), ["note"])
      assert.deepEqual(impl.arrivalsHeldTiles("loading", 0), ["skeleton"])
      assert.deepEqual(impl.arrivalsHeldTiles("failed"), ["note"])
      assert.deepEqual(impl.arrivalsHeldTiles("loading", undefined), ["skeleton"])
    },
  },
]
