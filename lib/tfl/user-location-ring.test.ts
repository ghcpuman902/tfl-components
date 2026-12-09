import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  USER_LOCATION_OKLCH,
  WALK_RING_METERS,
  pickRingLabelSpot,
  ringLabelCandidates,
  userLocationPaint,
  walkRingCollection,
} from "@/lib/tfl/user-location-ring"

describe("near me walk ring", () => {
  it("is a geographic circle of about 800 m", () => {
    const ring = walkRingCollection(-0.0759, 51.5081).features[0]?.geometry
    const northLat = ring?.coordinates[0]?.[0]?.[1]
    assert.ok(northLat !== undefined)
    assert.ok(Math.abs((northLat - 51.5081) * 111_320 - WALK_RING_METERS) < 1)
  })
  it("keeps oklch as the source and converts every colour to hex for MapLibre", () => {
    for (const tone of Object.values(USER_LOCATION_OKLCH))
      for (const value of Object.values(tone)) assert.match(value, /^oklch\(/)
    for (const dark of [false, true])
      for (const hex of Object.values(userLocationPaint(dark)))
        assert.match(hex, /^#[0-9a-f]{6}$/i)
  })
  it("offers the top of the ring first", () => {
    const [top] = ringLabelCandidates(-0.0759, 51.5081)
    assert.ok(top![1] > 51.5081)
  })
  it("labels only where the text fits cleanly", () => {
    const size = { width: 400, height: 300 }
    const label = { width: 80, height: 16 }
    const spots = [
      { x: 200, y: 2 }, // clipped at the top edge
      { x: 200, y: 280 }, // on a marker
      { x: 380, y: 150 }, // clipped at the right edge
      { x: 60, y: 150 }, // clear
    ]
    assert.equal(pickRingLabelSpot(spots, size, label, [{ x: 205, y: 282 }]), 3)
    assert.equal(
      pickRingLabelSpot(spots, size, label, [{ x: 60, y: 150 }, { x: 205, y: 282 }]),
      -1
    )
  })
})
