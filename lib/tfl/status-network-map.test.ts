import assert from "node:assert/strict"
import { test } from "node:test"
import {
  fadedLineHex,
  networkSegmentsOf,
  resultFrame,
  statusNetworkRouteLines,
} from "@/lib/tfl/status-network-map"
import { hexToOklch } from "@/lib/tfl/dark-line-colours"

const segments = networkSegmentsOf([
  {
    properties: { lineId: "central", color: "#DC241F" },
    geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] },
  },
  {
    properties: { lineId: "victoria", color: "#0098D4" },
    geometry: {
      type: "MultiLineString",
      coordinates: [[[0, 1], [1, 0]], [[2, 2]]],
    },
  },
  { properties: { lineId: "dlr" }, geometry: null },
])

test("network segments flatten multi-lines and skip broken features", () => {
  assert.deepEqual(
    segments.map((segment) => segment.lineId),
    ["central", "victoria"]
  )
})

test("lines on the board keep their brand colour; the rest fade towards the paper", () => {
  const lines = statusNetworkRouteLines(segments, new Set(["central"]), null, false)
  assert.deepEqual(lines.map((line) => line.id), ["victoria", "central"])
  assert.equal(lines[1].color, "#DC241F")
  assert.equal(lines[0].color, fadedLineHex("#0098D4", false))
  assert.ok(hexToOklch(lines[0].color).C < hexToOklch("#0098D4").C)
  assert.ok(lines.every((line) => line.arrows === false))
})

test("a hovered line draws on top in colour and every other line fades", () => {
  const lines = statusNetworkRouteLines(segments, new Set(["central"]), "victoria", true)
  assert.deepEqual(lines.map((line) => line.id), ["central", "victoria"])
  assert.equal(lines[1].color, "#0098D4")
  assert.equal(lines[0].color, fadedLineHex("#DC241F", true))
})

test("a faded line is lighter on a light map and darker on a dark one", () => {
  const brand = hexToOklch("#0098D4").L
  assert.ok(hexToOklch(fadedLineHex("#0098D4", false)).L > brand)
  assert.ok(hexToOklch(fadedLineHex("#0098D4", true)).L < brand)
})

test("a single result is framed at about a kilometre; a wide set keeps its own bounds", () => {
  const one = resultFrame({ west: -0.1, east: -0.1, south: 51.5, north: 51.5 })!
  assert.ok(one.east - one.west >= 0.0145 - 1e-9)
  assert.ok(one.north - one.south >= 0.0054 - 1e-9)
  assert.equal((one.west + one.east) / 2, -0.1)
  const wide = { west: -0.3, east: 0.1, south: 51.3, north: 51.7 }
  assert.deepEqual(resultFrame(wide), wide)
  assert.equal(resultFrame(null), undefined)
})
