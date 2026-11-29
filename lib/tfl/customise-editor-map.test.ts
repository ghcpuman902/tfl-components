import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  BOARD_STOP_MAP_ZOOM,
  CENTRAL_THAMES_BOUNDS,
  CENTRAL_THAMES_VIEW,
  RIVER_SERVICES_HEX,
  editorMapFitPadding,
  boardStopView,
  lngLatBoundsOfPoints,
  nothingNearLine,
  pierMapLabel,
  pointInBounds,
  pointsByDistance,
  selectCycleDock,
  busStopToExplorerPoint,
  selectRiverPier,
  trainsMapStations,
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

  it("frames Westminster to Greenwich, leaving Chelsea and Woolwich outside", () => {
    assert.ok(
      pointInBounds({ lat: 51.502, lon: -0.123 }) // Westminster / Embankment
    )
    assert.ok(
      pointInBounds({ lat: 51.506, lon: -0.027 }) // Canary Wharf Pier
    )
    assert.ok(
      pointInBounds({ lat: 51.484, lon: -0.009 }) // Greenwich Pier
    )
    assert.equal(
      pointInBounds({ lat: 51.484, lon: -0.146 }), // Chelsea Harbour
      false
    )
    assert.equal(
      pointInBounds({ lat: 51.496, lon: 0.062 }), // Woolwich
      false
    )
    assert.equal(RIVER_SERVICES_HEX, "#039BE5")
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

  it("lists points nearest to the origin first", () => {
    const westminster = { name: "Westminster Pier", lat: 51.502, lon: -0.123 }
    const greenwich = { name: "Greenwich Pier", lat: 51.484, lon: -0.009 }
    const chelsea = { name: "Chelsea Harbour Pier", lat: 51.484, lon: -0.146 }
    const listed = pointsByDistance(
      [greenwich, chelsea, westminster],
      { lat: 51.5152, lon: -0.1416 } // Oxford Circus
    )
    assert.deepEqual(
      listed.map((pier) => pier.name),
      ["Westminster Pier", "Chelsea Harbour Pier", "Greenwich Pier"]
    )
  })
})

describe("customise trains and buses map points", () => {
  const oxford = {
    id: "940GZZLUOXC",
    name: "Oxford Circus",
    lat: 51.5152,
    lon: -0.1416,
    modes: ["tube"],
    lines: ["central", "victoria", "bakerloo"],
    aliasIds: [],
  }
  const bondStreet = {
    id: "940GZZLUBND",
    name: "Bond Street",
    lat: 51.5142,
    lon: -0.1494,
    modes: ["tube"],
    lines: ["central"],
    aliasIds: [],
  }
  const stratford = {
    id: "940GZZLUSTD",
    name: "Stratford",
    lat: 51.5416,
    lon: -0.0038,
    modes: ["tube"],
    lines: ["central"],
    aliasIds: [],
  }

  it("plots the Board station and only stations near it", () => {
    const points = trainsMapStations(
      [oxford, bondStreet, stratford],
      "940GZZLUOXC",
      { lat: 51.5152, lon: -0.1416 }
    )
    assert.deepEqual(points.map((point) => point.id).sort(), [
      "940GZZLUBND",
      "940GZZLUOXC",
    ])
    assert.ok(points.every((point) => point.kind === "stopPoint"))
    assert.ok(points.every((point) => !point.modes?.includes("bus")))
    assert.equal(
      points.find((point) => point.id === oxford.id)?.lineIds?.[0],
      "central"
    )
  })

  it("keeps the Board station even without a near coordinate", () => {
    const points = trainsMapStations(
      [oxford, stratford],
      "940GZZLUOXC",
      undefined
    )
    assert.deepEqual(
      points.map((point) => point.id),
      ["940GZZLUOXC"]
    )
  })

  it("draws a bus stop as the search map does", () => {
    const point = busStopToExplorerPoint({
      id: "490000173RC",
      name: "Oxford Circus Station / Regent Street",
      lat: 51.5156,
      lon: -0.142,
      stopLetter: "RC",
      towards: "Baker Street",
    })
    assert.equal(point.kind, "stopPoint")
    assert.deepEqual(point.modes, ["bus"])
    assert.equal(point.stopLetter, "RC")
    assert.equal(point.towards, "Baker Street")
  })
})

describe("customise editor map fit", () => {
  it("leaves a usable inner view at 240, 320 and 390", () => {
    for (const width of [206, 286, 356]) {
      const { left, right, top, bottom } = editorMapFitPadding(width, 286)
      assert.ok(width - left - right > 80, `inner width at ${width}`)
      assert.ok(286 - top - bottom > 160, `inner height at ${width}`)
    }
  })

  it("bounds every loaded pier and pads a single point", () => {
    const chelsea = { lat: 51.484, lon: -0.146 }
    const greenwich = { lat: 51.484, lon: -0.009 }
    const box = lngLatBoundsOfPoints([
      chelsea,
      { lat: 51.506, lon: -0.027 },
      greenwich,
      { name: "skip" },
    ])
    assert.deepEqual(box, {
      west: -0.146,
      east: -0.009,
      south: 51.484,
      north: 51.506,
    })
    assert.equal(lngLatBoundsOfPoints([]), null)
    const one = lngLatBoundsOfPoints([chelsea])
    assert.ok(one)
    assert.ok(one.west < chelsea.lon && one.east > chelsea.lon)
    assert.ok(one.south < chelsea.lat && one.north > chelsea.lat)
  })

  it("shortens pier labels by dropping the trailing Pier", () => {
    assert.equal(pierMapLabel("Embankment Pier"), "Embankment")
    assert.equal(pierMapLabel("Blackfriars Pier"), "Blackfriars")
    assert.equal(pierMapLabel("Tower"), "Tower")
    assert.equal(pierMapLabel("  "), "  ")
  })
})
