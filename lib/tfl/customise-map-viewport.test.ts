import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  CELL_LAT,
  CELL_LON,
  cellsInView,
  inBox,
  padView,
} from "@/lib/tfl/customise-map-viewport"

const oxfordCircus = { west: -0.15, south: 51.51, east: -0.13, north: 51.52 }

describe("cellsInView", () => {
  it("covers the whole view with fixed cells", () => {
    const cells = cellsInView(oxfordCircus)
    for (const corner of [
      { lat: 51.5101, lon: -0.1499 },
      { lat: 51.5199, lon: -0.1301 },
    ])
      assert.ok(cells.some((cell) => inBox(corner, cell.box)))
  })

  it("gives the same key for the same place on every pan", () => {
    const a = cellsInView(oxfordCircus).map((cell) => cell.key)
    const b = cellsInView({ ...oxfordCircus, east: -0.1305 }).map((cell) => cell.key)
    assert.deepEqual([...a].sort(), [...b].sort())
  })

  it("puts the centre's cell first and caps the count", () => {
    const wide = { west: -0.3, south: 51.4, east: 0.1, north: 51.61 }
    const cells = cellsInView(wide, 5)
    assert.equal(cells.length, 5)
    assert.ok(inBox({ lat: 51.505, lon: -0.1 }, cells[0]!.box))
  })

  it("keeps a cell's circle over the whole cell", () => {
    const [cell] = cellsInView(oxfordCircus)
    assert.ok(cell!.box.north - cell!.box.south <= CELL_LAT + 1e-9)
    assert.ok(cell!.box.east - cell!.box.west <= CELL_LON + 1e-9)
  })
})

describe("padView", () => {
  it("grows the view on every side", () => {
    const padded = padView(oxfordCircus, 0.5)
    assert.ok(padded.west < oxfordCircus.west && padded.east > oxfordCircus.east)
    assert.ok(padded.south < oxfordCircus.south && padded.north > oxfordCircus.north)
  })
})
