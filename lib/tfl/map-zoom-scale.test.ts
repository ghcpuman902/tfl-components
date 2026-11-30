import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  BUS_CLUSTER_MAX_ZOOM,
  BUS_DOT_MARKER_PX,
  CENTRAL_BUS_STOP_SPACING_M,
  LABEL_MIN_PX,
  MARKER_ZOOM_CURVE,
  clusterSplitZoom,
  labelZoomCurve,
  metresPerPixel,
  MIN_TAP_TARGET_PX,
  hitRadiusPx,
  LABEL_RANK_BUS,
  LABEL_RANK_CYCLE,
  labelRank,
  markerScaleAtZoom,
  thinMarkers,
  zoomScaledSize,
} from "@/lib/tfl/map-zoom-scale"

const { fullZoom, floorZoom, minScale, step } = MARKER_ZOOM_CURVE

describe("markerScaleAtZoom", () => {
  it("is full size at the working zoom and above", () => {
    assert.equal(markerScaleAtZoom(fullZoom), 1)
    assert.equal(markerScaleAtZoom(17), 1)
    assert.equal(markerScaleAtZoom(22), 1)
  })

  it("shrinks smoothly between the threshold and the floor", () => {
    const mid = markerScaleAtZoom((fullZoom + floorZoom) / 2)
    assert.equal(mid, (1 + minScale) / 2)
    let previous = 1
    for (let zoom = fullZoom; zoom >= floorZoom; zoom -= 0.1) {
      const scale = markerScaleAtZoom(zoom)
      assert.ok(scale <= previous + 1e-9, `scale rose at zoom ${zoom}`)
      previous = scale
    }
  })

  it("holds the minimum below the floor zoom instead of shrinking further", () => {
    assert.equal(markerScaleAtZoom(floorZoom), minScale)
    assert.equal(markerScaleAtZoom(10), minScale)
    assert.equal(markerScaleAtZoom(2), minScale)
    assert.equal(markerScaleAtZoom(-1), minScale)
  })

  it("is quantised so a slow zoom only changes it in steps", () => {
    for (let zoom = 10; zoom <= 16; zoom += 0.013) {
      const scale = markerScaleAtZoom(zoom)
      const steps = scale / step
      assert.ok(
        Math.abs(steps - Math.round(steps)) < 1e-6,
        `${scale} at ${zoom}`
      )
    }
    const distinct = new Set<number>()
    for (let zoom = floorZoom; zoom <= fullZoom; zoom += 0.001) {
      distinct.add(markerScaleAtZoom(zoom))
    }
    assert.ok(distinct.size <= Math.round((1 - minScale) / step) + 1)
  })

  it("falls back to full size for a zoom that is not a number", () => {
    assert.equal(markerScaleAtZoom(Number.NaN), 1)
  })
})

describe("zoomScaledSize", () => {
  it("interpolates from the floor size to the full size", () => {
    assert.deepEqual(zoomScaledSize(12), [
      "interpolate",
      ["linear"],
      ["zoom"],
      floorZoom,
      12 * minScale,
      fullZoom,
      12,
    ])
  })

  it("wraps a data expression so selected marks follow the same curve", () => {
    const pick = ["case", ["get", "selected"], 8, 6]
    const expression = zoomScaledSize(pick)
    assert.deepEqual(expression[4], ["*", minScale, pick])
    assert.equal(expression[6], pick)
  })
})

describe("hitRadiusPx", () => {
  it("keeps a 44 px tap target however small the drawing gets", () => {
    assert.equal(MIN_TAP_TARGET_PX, 44)
    assert.equal(hitRadiusPx(), 22)
    assert.equal(hitRadiusPx(9 * minScale), 22)
    assert.equal(hitRadiusPx(30), 30)
  })
})

describe("thinMarkers", () => {
  it("shows every marker when none collide", () => {
    const shown = thinMarkers([
      { id: "a", x: 0, y: 0, r: 5 },
      { id: "b", x: 40, y: 0, r: 5 },
    ])
    assert.deepEqual([...shown].sort(), ["a", "b"])
  })

  it("hides the lower-ranked marker of a colliding pair, never the higher", () => {
    const shown = thinMarkers([
      { id: "near", x: 0, y: 0, r: 8 },
      { id: "far", x: 6, y: 0, r: 8 },
    ])
    assert.deepEqual([...shown], ["near"])
  })

  it("thins a dense cluster to markers that do not touch", () => {
    const pile = Array.from({ length: 400 }, (_, i) => ({
      id: String(i),
      x: (i % 20) * 3,
      y: Math.floor(i / 20) * 3,
      r: 4,
    }))
    const shown = thinMarkers(pile)
    assert.ok(shown.size < 60, `${shown.size} still shown`)
    const kept = pile.filter((marker) => shown.has(marker.id))
    for (const a of kept)
      for (const b of kept)
        if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 10)
  })

  it("always keeps the selected and Board stops, even when they collide", () => {
    const shown = thinMarkers([
      { id: "other", x: 0, y: 0, r: 8 },
      { id: "board", x: 2, y: 0, r: 8, keep: true },
      { id: "selected", x: 4, y: 0, r: 8, keep: true },
    ])
    assert.deepEqual([...shown].sort(), ["board", "selected"])
  })

  it("gives way to station circles", () => {
    const shown = thinMarkers(
      [
        { id: "on-station", x: 0, y: 0, r: 6 },
        { id: "clear", x: 50, y: 0, r: 6 },
      ],
      [{ x: 3, y: 0, r: 9 }]
    )
    assert.deepEqual([...shown], ["clear"])
  })
})

describe("labelRank", () => {
  it("puts interchanges before single-line stations, then docks, then bus stops", () => {
    const kingsCross = labelRank({
      marker: "station",
      modes: ["tube", "national-rail"],
      lineIds: [
        "northern",
        "piccadilly",
        "victoria",
        "circle",
        "metropolitan",
        "hammersmith-city",
      ],
    })
    const oval = labelRank({
      marker: "station",
      modes: ["tube"],
      lineIds: ["northern"],
    })
    const dock = labelRank({ marker: "cycle" })
    const bus = labelRank({ marker: "bus" })
    assert.ok(kingsCross < oval)
    assert.ok(oval < dock)
    assert.equal(dock, LABEL_RANK_CYCLE)
    assert.equal(bus, LABEL_RANK_BUS)
  })

  it("never goes below zero for a huge interchange", () => {
    const lines = Array.from({ length: 200 }, (_, i) => `l${i}`)
    assert.equal(labelRank({ marker: "station", lineIds: lines }), 0)
  })
})

describe("labelZoomCurve", () => {
  it("never lets a 12 px name shrink below the 10 px floor", () => {
    const curve = labelZoomCurve(12)
    for (const zoom of [8, 10, 12.5, 13]) {
      assert.ok(12 * markerScaleAtZoom(zoom, curve) >= LABEL_MIN_PX - 0.01)
    }
    assert.equal(markerScaleAtZoom(15, curve), 1)
  })

  it("leaves names already at or under the floor full size", () => {
    assert.equal(labelZoomCurve(10).minScale, 1)
    assert.equal(labelZoomCurve(8).minScale, 1)
  })
})

describe("bus stop clustering zoom", () => {
  it("splits where neighbouring stops sit one dot apart on screen", () => {
    const zoom = clusterSplitZoom(
      CENTRAL_BUS_STOP_SPACING_M,
      BUS_DOT_MARKER_PX,
      51.51
    )
    const centreGapPx = CENTRAL_BUS_STOP_SPACING_M / metresPerPixel(zoom, 51.51)
    assert.ok(Math.abs(centreGapPx - 2 * BUS_DOT_MARKER_PX) < 1e-6)
    assert.ok(zoom > 13 && zoom < 14, `zoom ${zoom}`)
    assert.equal(BUS_CLUSTER_MAX_ZOOM, 13)
  })

  it("splits later for closer stops and earlier for sparser ones", () => {
    assert.ok(clusterSplitZoom(20, 5, 51.5) > clusterSplitZoom(80, 5, 51.5))
  })
})
