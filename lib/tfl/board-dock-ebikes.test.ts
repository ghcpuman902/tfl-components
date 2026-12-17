import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { dockEBikeMapFromResult } from "./board-dock-ebikes"

describe("dockEBikeMapFromResult", () => {
  it("keeps bike numbers and range per dock", () => {
    const map = dockEBikeMapFromResult({
      ok: true,
      data: [
        {
          bikePointId: "BikePoints_46",
          source: "lyft",
          eBikes: [
            { id: "60163", rangeMiles: 36.2, batteryPercent: null, low: false },
          ],
          fetchedAt: 1,
        },
        {
          bikePointId: "BikePoints_6",
          source: "counts",
          eBikes: [],
          fetchedAt: 1,
        },
      ],
    })
    assert.deepEqual(map, {
      BikePoints_46: {
        source: "lyft",
        eBikes: [{ id: "60163", rangeMiles: 36.2 }],
      },
      BikePoints_6: { source: "counts", eBikes: [] },
    })
  })

  it("is empty on a failure or an unexpected body, so the Board shows counts", () => {
    assert.deepEqual(
      dockEBikeMapFromResult({ ok: false, kind: "unavailable", error: "x" }),
      {}
    )
    assert.deepEqual(dockEBikeMapFromResult(null), {})
    assert.deepEqual(dockEBikeMapFromResult({ ok: true, data: "nope" }), {})
  })

  it("drops malformed docks and bikes", () => {
    const map = dockEBikeMapFromResult({
      ok: true,
      data: [
        { bikePointId: "BikePoints_1", source: "elsewhere", eBikes: [] },
        { bikePointId: 2, source: "lyft", eBikes: [] },
        {
          bikePointId: "BikePoints_3",
          source: "lyft",
          eBikes: [
            { id: 60163, rangeMiles: 3 },
            { id: "60164", rangeMiles: "far" },
            null,
          ],
        },
      ],
    })
    assert.deepEqual(map, {
      BikePoints_3: {
        source: "lyft",
        eBikes: [{ id: "60164", rangeMiles: null }],
      },
    })
  })
})
