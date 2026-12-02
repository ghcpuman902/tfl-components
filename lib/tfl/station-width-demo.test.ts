import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  STATION_WIDTH_BOX_PAD_X_PX,
  stationWidthDemoInnerWidth,
} from "@/components/docs/demos/station-labels-explainer"

describe("station width demo clearance", () => {
  it("matches the existing 10px vertical box padding on the horizontal axis", () => {
    assert.equal(STATION_WIDTH_BOX_PAD_X_PX, 10)
  })

  it("measures the inner (padded) width at 88 and 120 px", () => {
    assert.equal(stationWidthDemoInnerWidth(88), 68)
    assert.equal(stationWidthDemoInnerWidth(120), 100)
    assert.equal(stationWidthDemoInnerWidth(160), 140)
  })
})
