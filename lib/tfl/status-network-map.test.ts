import assert from "node:assert/strict"
import { test } from "node:test"
import {
  networkSegmentsOf,
  resultFrame,
  statusNetworkRouteLines,
} from "@/lib/tfl/status-network-map"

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

test("all lines retain their colours and chosen and hovered lines draw last", () => {
  for (const chosen of [new Set<string>(), new Set(["central"]), new Set(["central", "victoria"])]) {
    for (const hovered of [null, "central", "victoria"]) {
      for (const dark of [false, true]) {
        const lines = statusNetworkRouteLines(segments, chosen, hovered, dark)
        for (const line of lines) {
          assert.equal(line.color, segments.find((segment) => segment.lineId === line.id)?.color)
        }
        if (hovered) assert.equal(lines.at(-1)?.id, hovered)
        else if (chosen.size === 1) assert.equal(lines.at(-1)?.id, [...chosen][0])
      }
    }
  }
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
