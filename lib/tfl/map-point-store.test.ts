import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { STOP_INDEX, searchStops } from "tfl-ts/meta/stops"
import {
  browseRows,
  inFrame,
  provisionalFrame,
  stationsInFrame,
  type Frame,
} from "@/lib/tfl/homepage-live/search-frame"
import {
  estimateStoreBytes,
  mergePointStore,
  pointStoreValues,
  storeHasEverySeenId,
} from "@/lib/tfl/map-point-store"

const kit = { index: STOP_INDEX, searchStops }
const KX = { lat: 51.5308, lon: -0.1238 }

const shift = (frame: Frame, dLon: number, dLat = 0): Frame => ({
  center: { lat: frame.center.lat + dLat, lon: frame.center.lon + dLon },
  bounds: {
    west: frame.bounds.west + dLon,
    east: frame.bounds.east + dLon,
    south: frame.bounds.south + dLat,
    north: frame.bounds.north + dLat,
  },
})

const zoomOut = (frame: Frame, scale: number): Frame => {
  const { center, bounds } = frame
  const lonPad = ((bounds.east - bounds.west) * (scale - 1)) / 2
  const latPad = ((bounds.north - bounds.south) * (scale - 1)) / 2
  return {
    center,
    bounds: {
      west: bounds.west - lonPad,
      east: bounds.east + lonPad,
      south: bounds.south - latPad,
      north: bounds.north + latPad,
    },
  }
}

describe("map point store", () => {
  it("never evicts a point that a later frame no longer returns", () => {
    const store = new Map()
    mergePointStore(store, [{ id: "a" }, { id: "b" }])
    mergePointStore(store, [{ id: "b" }, { id: "c" }])
    assert.deepEqual(
      pointStoreValues(store).map((p) => p.id).sort(),
      ["a", "b", "c"]
    )
  })

  it("keeps every station already seen when the frame pans and zooms", () => {
    const start = provisionalFrame(KX)
    const east = shift(start, 0.02)
    const east2 = shift(start, 0.04)
    const wide = zoomOut(start, 8)
    const frames = [start, east, east2, start, wide, start]
    const incoming = frames.map((frame) =>
      stationsInFrame(kit, frame).map((row) => ({ id: row.id }))
    )
    assert.ok(storeHasEverySeenId(incoming))

    // The list browse still replaces: stations seen to the east drop on the way back.
    const eastIds = new Set(
      browseRows(kit, east).filter((r) => r.kind === "station").map((r) => r.id)
    )
    const backIds = new Set(
      browseRows(kit, start).filter((r) => r.kind === "station").map((r) => r.id)
    )
    assert.ok(
      [...eastIds].some((id) => !backIds.has(id)),
      "browseRows would drop east stations on pan-back; the store must not"
    )
  })

  it("loads every station in a zoomed-out London frame, not only the list cap", () => {
    const london: Frame = {
      center: { lat: 51.507, lon: -0.128 },
      bounds: { west: -0.35, south: 51.4, east: 0.1, north: 51.62 },
    }
    const stations = stationsInFrame(kit, london)
    assert.ok(stations.length > 30)
    assert.ok(stations.every((row) => inFrame(row, london)))
    const store = new Map()
    mergePointStore(
      store,
      stations.map((row) => ({ id: row.id }))
    )
    assert.ok(estimateStoreBytes(store) > 0)
    assert.equal(store.size, stations.length)
  })
})
