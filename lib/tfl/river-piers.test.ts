import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { boardHashFromConfig, parseBoardConfig } from "./board-url-state"
import {
  arrivalsByPier,
  PIER_FRAME_MIN_SPAN,
  pierFrame,
  riverPierIds,
  serializeRiverPierIds,
  toggleRiverPier,
} from "./river-piers"

describe("r.stop: several piers", () => {
  it("reads an old single-pier link as a one-pier list", () => {
    assert.deepEqual(riverPierIds(parseBoardConfig("r.stop=930GWMP").river.stop), ["930GWMP"])
  })

  it("reads a comma list in selection order, without repeats or blanks", () => {
    assert.deepEqual(riverPierIds("930GTOW, 930GWMP,,930GTOW"), ["930GTOW", "930GWMP"])
  })

  it("writes the list back as one comma value, and nothing for no pier", () => {
    assert.equal(serializeRiverPierIds(["930GWMP", "930GTOW"]), "930GWMP,930GTOW")
    assert.equal(serializeRiverPierIds([]), null)
    assert.equal(serializeRiverPierIds(null), null)
  })

  it("round-trips several piers through the Board link", () => {
    const config = parseBoardConfig("p1=river&r.stop=930GWMP,930GTOW")
    const again = parseBoardConfig(boardHashFromConfig(config).replace(/^#/, ""))
    assert.equal(again.river.stop, "930GWMP,930GTOW")
  })

  it("toggle adds at the end, and a second toggle takes the pier off", () => {
    assert.equal(toggleRiverPier("930GWMP", "930GTOW"), "930GWMP,930GTOW")
    assert.equal(toggleRiverPier("930GWMP,930GTOW", "930GWMP"), "930GTOW")
    assert.equal(toggleRiverPier("930GTOW", "930GTOW"), null)
    assert.equal(toggleRiverPier(null, " 930GLON "), "930GLON")
    assert.equal(toggleRiverPier("930GWMP", "  "), "930GWMP")
  })

  it("splits arrivals by pier in the chosen order", () => {
    const rows = [
      { naptanId: "B", id: 1 },
      { naptanId: "A", id: 2 },
      { naptanId: "B", id: 3 },
    ]
    assert.deepEqual(arrivalsByPier(["B", "A", "C"], rows), [
      { id: "B", rows: [rows[0], rows[2]] },
      { id: "A", rows: [rows[1]] },
      { id: "C", rows: [] },
    ])
  })

  it("frames a single pier wide enough to see the river, and leaves a wide frame alone", () => {
    const one = pierFrame({ west: -0.08, east: -0.08, south: 51.5, north: 51.5 })!
    assert.ok(Math.abs(one.east - one.west - PIER_FRAME_MIN_SPAN.lon) < 1e-9)
    assert.ok(Math.abs(one.north - one.south - PIER_FRAME_MIN_SPAN.lat) < 1e-9)
    assert.ok(Math.abs((one.east + one.west) / 2 + 0.08) < 1e-9)
    const wide = { west: -0.2, east: 0, south: 51.4, north: 51.6 }
    assert.deepEqual(pierFrame(wide), wide)
    assert.equal(pierFrame(null), undefined)
  })
})
