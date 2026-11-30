import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { stationCircleColors } from "@/lib/tfl/station-circle-paint"

describe("stationCircleColors", () => {
  it("is a white disc with a black ring in light mode", () => {
    assert.deepEqual(stationCircleColors(false), {
      fill: "#ffffff",
      stroke: "#000000",
    })
  })

  it("is a black disc with a white ring in dark mode, matching TfL Go", () => {
    assert.deepEqual(stationCircleColors(true), {
      fill: "#000000",
      stroke: "#ffffff",
    })
  })
})
