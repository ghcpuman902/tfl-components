import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import {
  BATTERSEA_POWER_STATION_PIER_ID,
  RIVER_ROUTE_MAP_COLOURS,
  THAMES_LANE_ONE_THIRD,
  THAMES_LANE_TWO_THIRDS,
  THAMES_RIVER_LANES_ATTRIBUTION,
  WESTMINSTER_PIER_ID,
  buildRiverRouteLines,
  riverRouteUnderlineColour,
  splitRb1AtWestminster,
  traceLaneWithPierApproaches,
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
})

describe("Thames lane geometry", () => {
  it("loads two OSM-derived lanes with ODbL attribution", () => {
    assert.match(THAMES_RIVER_LANES_ATTRIBUTION, /OpenStreetMap/)
    assert.match(THAMES_RIVER_LANES_ATTRIBUTION, /ODbL/)
    assert.ok(THAMES_LANE_ONE_THIRD.length > 80)
    assert.ok(THAMES_LANE_TWO_THIRDS.length > 80)
  })
})

describe("traceLaneWithPierApproaches", () => {
  it("follows the lane, then bends in to touch each pier", () => {
    const lane: LngLat[] = [
      [-0.13, 51.5],
      [-0.12, 51.5],
      [-0.11, 51.5],
    ]
    const pierCoord: LngLat = [-0.12, 51.5015]
    const path = traceLaneWithPierApproaches(lane, [pierCoord], 80)
    const touches = path.some(
      ([lon, lat]) =>
        Math.abs(lon - pierCoord[0]) < 1e-9 &&
        Math.abs(lat - pierCoord[1]) < 1e-9
    )
    assert.equal(touches, true)
    assert.ok(path.length > 6)
    assert.ok(Math.abs(path[0]![1] - 51.5) < 1e-4)
    assert.ok(Math.abs(path[path.length - 1]![1] - 51.5) < 1e-4)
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
