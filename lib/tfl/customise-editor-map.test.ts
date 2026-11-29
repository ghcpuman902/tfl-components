import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  BOARD_STOP_MAP_ZOOM,
  CENTRAL_THAMES_BOUNDS,
  CENTRAL_THAMES_VIEW,
  boardStopView,
  nothingNearLine,
  pointInBounds,
  selectCycleDock,
  selectRiverPier,
} from "@/lib/tfl/customise-editor-map"

describe("customise editor default views", () => {
  it("centres Cycle hire on the Board stop at the search-map zoom", () => {
    const view = boardStopView({ lat: 51.5152, lon: -0.1416 })
    assert.deepEqual(view, {
      lat: 51.5152,
      lon: -0.1416,
      zoom: BOARD_STOP_MAP_ZOOM,
    })
    assert.equal(BOARD_STOP_MAP_ZOOM, 15)
  })

  it("frames the whole central Thames, including Chelsea and Greenwich", () => {
    assert.equal(CENTRAL_THAMES_VIEW.zoom, 11.5)
    assert.ok(
      pointInBounds({ lat: 51.484, lon: -0.146 }) // Chelsea Harbour
    )
    assert.ok(
      pointInBounds({ lat: 51.506, lon: -0.027 }) // Canary Wharf Pier
    )
    assert.ok(
      pointInBounds({ lat: 51.484, lon: -0.009 }) // Greenwich Pier
    )
    assert.ok(
      pointInBounds({ lat: 51.502, lon: -0.123 }) // Westminster / Embankment
    )
    assert.equal(
      CENTRAL_THAMES_VIEW.lat,
      (CENTRAL_THAMES_BOUNDS.south + CENTRAL_THAMES_BOUNDS.north) / 2
    )
    assert.equal(
      CENTRAL_THAMES_VIEW.lon,
      (CENTRAL_THAMES_BOUNDS.west + CENTRAL_THAMES_BOUNDS.east) / 2
    )
  })
})

describe("customise editor selection", () => {
  it("adds a dock once, in board order", () => {
    assert.deepEqual(selectCycleDock([], "BikePoints_1"), ["BikePoints_1"])
    assert.deepEqual(selectCycleDock(["BikePoints_1"], "BikePoints_1"), [
      "BikePoints_1",
    ])
    assert.deepEqual(selectCycleDock(["BikePoints_1"], "BikePoints_2"), [
      "BikePoints_1",
      "BikePoints_2",
    ])
    assert.deepEqual(selectCycleDock(["BikePoints_1"], "  "), ["BikePoints_1"])
  })

  it("keeps the nothing-near note as one line", () => {
    const line = nothingNearLine("Oxford Circus")
    assert.equal(
      line,
      "Nothing near Oxford Circus, so this part stays off the board."
    )
    assert.ok(!line.includes("\n"))
  })

  it("selects a river pier by id", () => {
    assert.equal(selectRiverPier("930GCAW"), "930GCAW")
    assert.equal(selectRiverPier("  "), null)
  })
})
