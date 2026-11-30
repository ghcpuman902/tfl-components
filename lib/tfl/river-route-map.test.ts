import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { mapLineColorForBasemap } from "@/lib/tfl/dark-line-colours"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import {
  BATTERSEA_POWER_STATION_PIER_ID,
  RIVER_ROUTE_MAP_COLOURS,
  ROUTE_ARROW_CHEVRONS,
  ROUTE_ARROW_COLLISION,
  ROUTE_ARROW_SIZE,
  THAMES_LANE_ONE_THIRD,
  THAMES_LANE_TWO_THIRDS,
  THAMES_RIVER_LANES_ATTRIBUTION,
  WESTMINSTER_PIER_ID,
  buildRiverRouteLines,
  riverPierLabelRanks,
  riverRouteUnderlineColour,
  riverRouteUnderlineVars,
  ROUTE_ARROW_MAX_LEVEL,
  routeArrowPoints,
  smoothThamesLane,
  splitRb1AtWestminster,
  traceRouteAlongLane,
  type LngLat,
  type OrderedPier,
} from "@/lib/tfl/river-route-map"

const pier = (
  id: string,
  name: string,
  lat: number,
  lon: number,
  lineIds: string[]
): ExplorerPoint => ({
  id,
  name,
  kind: "stopPoint",
  lat,
  lon,
  modes: ["river-bus"],
  lineIds,
})

describe("official river route colours", () => {
  it("uses the published London River Services map colours", () => {
    assert.equal(RIVER_ROUTE_MAP_COLOURS.rb1, "#4B4EAA")
    assert.equal(RIVER_ROUTE_MAP_COLOURS.rb1OffPeak, "#8A83C9")
    assert.equal(RIVER_ROUTE_MAP_COLOURS.rb4, "#9C533F")
    assert.equal(RIVER_ROUTE_MAP_COLOURS.rb6, "#FBC63D")
    assert.equal(RIVER_ROUTE_MAP_COLOURS.woolwichFerry, "#C61745")
  })

  it("underlines chips in the official route colour", () => {
    assert.equal(riverRouteUnderlineColour("rb1"), "#4B4EAA")
    assert.equal(riverRouteUnderlineColour("RB6"), "#FBC63D")
    assert.equal(riverRouteUnderlineColour("woolwich-ferry"), "#C61745")
  })

  it("maps chip underlines to dark mode with the tube lines' night OKLCH method", () => {
    for (const id of ["rb1", "rb4", "rb6", "woolwich-ferry"]) {
      const vars = riverRouteUnderlineVars(id)
      const day = riverRouteUnderlineColour(id)
      assert.equal(vars["--river-line-day"], day)
      assert.equal(
        vars["--river-line-night"],
        mapLineColorForBasemap(day, true)
      )
      assert.notEqual(vars["--river-line-night"], day)
    }
  })
})

describe("Thames lane geometry", () => {
  it("loads two OSM-derived lanes with ODbL attribution", () => {
    assert.match(THAMES_RIVER_LANES_ATTRIBUTION, /OpenStreetMap/)
    assert.match(THAMES_RIVER_LANES_ATTRIBUTION, /ODbL/)
    assert.ok(THAMES_LANE_ONE_THIRD.length > 80)
    assert.ok(THAMES_LANE_TWO_THIRDS.length > 80)
  })
})

/** Distance in metres between two lon/lat points (equirectangular, fine at this scale). */
const metres = (a: LngLat, b: LngLat) =>
  Math.hypot(
    (a[0] - b[0]) * 111_320 * Math.cos((51.5 * Math.PI) / 180),
    (a[1] - b[1]) * 111_320
  )

/** Largest change of heading, in degrees, between consecutive segments. */
const sharpestTurn = (path: readonly LngLat[]) => {
  let worst = 0
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1]!
    const b = path[i]!
    const c = path[i + 1]!
    const h1 = Math.atan2(b[1] - a[1], (b[0] - a[0]) * 0.62)
    const h2 = Math.atan2(c[1] - b[1], (c[0] - b[0]) * 0.62)
    let turn = Math.abs(h2 - h1)
    if (turn > Math.PI) turn = 2 * Math.PI - turn
    worst = Math.max(worst, (turn * 180) / Math.PI)
  }
  return worst
}

// Pier hub coordinates as published by the TfL StopPoint API.
const GREENWICH: LngLat = [-0.009659, 51.483621]
const NORTH_GREENWICH: LngLat = [0.008768, 51.502093]
const WOOLWICH: LngLat = [0.07057, 51.495163]
const BARKING_RIVERSIDE: LngLat = [0.117661, 51.516182]
const CANARY_WHARF: LngLat = [-0.028482, 51.505692]
const ROTHERHITHE: LngLat = [-0.031788, 51.504552]

describe("traceRouteAlongLane", () => {
  const stops = [GREENWICH, NORTH_GREENWICH, WOOLWICH, BARKING_RIVERSIDE].map(
    (coord) => ({ coord })
  )
  const path = traceRouteAlongLane(THAMES_LANE_ONE_THIRD, stops)

  it("starts and stops exactly at its end piers, with no tail past them", () => {
    assert.ok(metres(path[0]!, GREENWICH) < 0.01)
    assert.ok(metres(path[path.length - 1]!, BARKING_RIVERSIDE) < 0.01)
  })

  it("passes through every pier it serves", () => {
    for (const pier of [NORTH_GREENWICH, WOOLWICH]) {
      const nearest = Math.min(
        ...path.slice(1).map((point, i) => {
          const a = path[i]!
          const steps = 20
          let best = Number.POSITIVE_INFINITY
          for (let k = 0; k <= steps; k++) {
            const t = k / steps
            const on: LngLat = [
              a[0] + (point[0] - a[0]) * t,
              a[1] + (point[1] - a[1]) * t,
            ]
            best = Math.min(best, metres(on, pier))
          }
          return best
        })
      )
      assert.ok(nearest < 2, `pier missed by ${nearest.toFixed(1)} m`)
    }
  })

  it("has no polyline corners", () => {
    assert.ok(sharpestTurn(path) < 15, `turn ${sharpestTurn(path)}°`)
  })

  it("joins two piers facing each other across the river with one straight line", () => {
    const crossing = traceRouteAlongLane(THAMES_LANE_ONE_THIRD, [
      { coord: ROTHERHITHE },
      { coord: CANARY_WHARF },
    ])
    assert.equal(crossing.length, 2)
  })
})

describe("smoothThamesLane", () => {
  it("keeps the lane ends and removes the OSM polyline corners", () => {
    for (const lane of [THAMES_LANE_ONE_THIRD, THAMES_LANE_TWO_THIRDS]) {
      const smooth = smoothThamesLane(lane)
      assert.ok(metres(smooth[0]!, lane[0]!) < 0.01)
      assert.ok(
        metres(smooth[smooth.length - 1]!, lane[lane.length - 1]!) < 0.01
      )
      assert.ok(sharpestTurn(lane) > 30)
      assert.ok(sharpestTurn(smooth) < 10, `turn ${sharpestTurn(smooth)}°`)
    }
  })
})

describe("routeArrowPoints", () => {
  const route: LngLat[] = [
    [-0.13, 51.5],
    [-0.12, 51.5],
    [-0.11, 51.5],
  ]

  it("spaces arrows along the whole route, short of both end piers", () => {
    const points = routeArrowPoints(route)
    assert.ok(points.length > 3)
    const first = points[0]!.coordinate
    const last = points[points.length - 1]!.coordinate
    assert.ok(metres(first, route[0]!) > 100, "clear of the start pier")
    assert.ok(metres(last, route[2]!) > 100, "clear of the end pier")
    // Heading due east: no rotation.
    for (const point of points) assert.ok(Math.abs(point.rotate) < 1)
  })

  it("keeps at least one arrow at every zoom and doubles the gap per level", () => {
    const points = routeArrowPoints(route)
    assert.equal(points[0]!.level, ROUTE_ARROW_MAX_LEVEL)
    const atLevel = (n: number) => points.filter((p) => p.level >= n).length
    for (let n = 1; n <= ROUTE_ARROW_MAX_LEVEL; n++) {
      assert.ok(atLevel(n) >= 1)
      assert.ok(atLevel(n) <= Math.ceil(atLevel(n - 1) / 2))
    }
  })

  it("follows the route's heading", () => {
    const north: LngLat[] = [
      [-0.12, 51.49],
      [-0.12, 51.51],
    ]
    for (const point of routeArrowPoints(north)) {
      assert.ok(Math.abs(Math.abs(point.rotate) - 90) < 1)
    }
  })
})

describe("route arrows show both directions", () => {
  it("draws every arrow as a pair of chevrons, one pointing to each end", () => {
    const directions = ROUTE_ARROW_CHEVRONS.map((c) => c.direction).sort()
    assert.deepEqual(directions, [-1, 1])
    const back = ROUTE_ARROW_CHEVRONS.find((c) => c.direction === -1)!
    const forward = ROUTE_ARROW_CHEVRONS.find((c) => c.direction === 1)!
    // The pair points outwards (towards each end), inside the arrow's box.
    assert.ok(back.tipX < forward.tipX)
    for (const { tipX } of ROUTE_ARROW_CHEVRONS) {
      assert.ok(tipX > 0 && tipX < ROUTE_ARROW_SIZE.width)
    }
  })
})

describe("pier names never give way to arrows", () => {
  it("arrows block nothing, so every name places as if they were not there", () => {
    assert.equal(ROUTE_ARROW_COLLISION["icon-ignore-placement"], true)
    // Arrows still show where a name sits; the name draws over them.
    assert.equal(ROUTE_ARROW_COLLISION["icon-allow-overlap"], true)
  })
})

describe("riverPierLabelRanks", () => {
  it("places termini and piers on more routes first", () => {
    const piers = [
      { id: "930GBSE", name: "Cadogan Pier", lat: 51.4826, lon: -0.1695 },
      { id: "930GEMB", name: "Embankment Pier", lat: 51.5073, lon: -0.1225 },
      {
        id: "930GWMP",
        name: "London Eye Waterloo Pier",
        lat: 51.5031,
        lon: -0.1197,
      },
    ] as unknown as ExplorerPoint[]
    const ranks = riverPierLabelRanks(piers)
    assert.equal(ranks.size, 3)
    for (const rank of ranks.values()) assert.ok(Number.isFinite(rank))
    // Embankment is on more routes than Cadogan (an RB6-only stop), so it ranks first.
    assert.ok(ranks.get("930GEMB")! <= ranks.get("930GBSE")!)
  })
})

describe("RB1 official split", () => {
  it("treats piers at or west of Westminster as the off-peak extension", () => {
    const rows: OrderedPier[] = [
      { id: BATTERSEA_POWER_STATION_PIER_ID, along: 100, coord: [0, 0] },
      { id: "930GSGW", along: 200, coord: [0, 0] },
      { id: "930GMBK", along: 300, coord: [0, 0] },
      { id: WESTMINSTER_PIER_ID, along: 400, coord: [0, 0] },
      { id: "930GEMB", along: 500, coord: [0, 0] },
      { id: "930GBRVS", along: 900, coord: [0, 0] },
    ]
    const { daily, offPeak } = splitRb1AtWestminster(rows)
    assert.deepEqual(
      offPeak.map((row) => row.id),
      [
        BATTERSEA_POWER_STATION_PIER_ID,
        "930GSGW",
        "930GMBK",
        WESTMINSTER_PIER_ID,
      ]
    )
    assert.deepEqual(
      daily.map((row) => row.id),
      [WESTMINSTER_PIER_ID, "930GEMB", "930GBRVS"]
    )
  })
})

describe("buildRiverRouteLines", () => {
  it("draws RB1, the off-peak extension, RB4, RB6 and the ferry from pier coords", () => {
    const piers: ExplorerPoint[] = [
      pier("930GBSP", "Battersea Power Station Pier", 51.4817, -0.1445, [
        "rb1",
        "rb6",
      ]),
      pier("930GSGW", "Vauxhall St George Wharf Pier", 51.486, -0.124, [
        "rb1",
        "rb6",
      ]),
      pier("930GMBK", "Millbank Pier", 51.4925, -0.1254, ["rb1", "rb6"]),
      pier("930GWMR", "Westminster Pier", 51.5018, -0.1236, ["rb1", "rb6"]),
      pier("930GWMP", "London Eye Waterloo Pier", 51.5033, -0.1197, ["rb1"]),
      pier("930GEMB", "Embankment Pier", 51.5065, -0.122, ["rb1", "rb6"]),
      pier("930GCAW", "Canary Wharf Pier", 51.5055, -0.0209, [
        "rb1",
        "rb4",
        "rb6",
      ]),
      pier("930GNEL", "Rotherhithe Pier", 51.5045, -0.033, ["rb4"]),
      pier("930GGNW", "Greenwich Pier", 51.4836, -0.0093, ["rb1", "rb6"]),
      pier("930GBRVS", "Barking Riverside Pier", 51.509, 0.117, ["rb1", "rb6"]),
      pier("930GWWC", "Woolwich Ferry North Pier", 51.4985, 0.062, [
        "woolwich-ferry",
      ]),
      pier("930GWWS", "Woolwich Ferry South Pier", 51.4935, 0.062, [
        "woolwich-ferry",
      ]),
    ]
    const lines = buildRiverRouteLines(piers)
    const byId = Object.fromEntries(lines.map((line) => [line.id, line]))
    assert.ok(byId.rb1)
    assert.equal(byId.rb1.color, "#4B4EAA")
    assert.equal(byId.rb1.dashed, undefined)
    assert.ok(byId["rb1-off-peak"])
    assert.equal(byId["rb1-off-peak"].color, "#8A83C9")
    assert.equal(byId["rb1-off-peak"].dashed, true)
    assert.ok(byId.rb4)
    assert.equal(byId.rb4.color, "#9C533F")
    assert.ok(byId.rb6)
    assert.equal(byId.rb6.color, "#FBC63D")
    assert.ok(byId["woolwich-ferry"])
    assert.equal(byId["woolwich-ferry"].dashed, true)
    assert.equal(byId["woolwich-ferry"].color, "#C61745")
    const touchesWestminster = byId.rb1.coordinates.some(
      ([lon, lat]) =>
        Math.abs(lon - -0.1236) < 1e-6 && Math.abs(lat - 51.5018) < 1e-6
    )
    assert.equal(touchesWestminster, true)
  })
})
