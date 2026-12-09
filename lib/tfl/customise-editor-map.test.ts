import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  BOARD_STOP_MAP_ZOOM,
  LABEL_ANCHORS,
  anchorsFrom,
  editorLabelAnchorOffsets,
  estimateLabelBox,
  fittingAnchors,
  CENTRAL_THAMES_BOUNDS,
  CENTRAL_THAMES_VIEW,
  RIVER_EDITOR_OPEN_BOUNDS,
  RIVER_EDITOR_OPEN_VIEW,
  RIVER_SERVICES_HEX,
  editorMapFitPadding,
  boardStopView,
  lngLatBoundsOfPoints,
  nothingNearLine,
  pierMapLabel,
  pointInBounds,
  pointsByDistance,
  pointsOutsideView,
  stopsWithoutLiveTimes,
  selectCycleDock,
  busStopToExplorerPoint,
  selectRiverPier,
  trainsMapStations,
  nearMeFitBounds,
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

describe("river editor opening frame", () => {
  it("frames Westminster through Canary Wharf to Greenwich, centred on the Thames", () => {
    const inFrame = (point: { lat: number; lon: number }) =>
      pointInBounds(point, RIVER_EDITOR_OPEN_BOUNDS)
    assert.ok(inFrame({ lat: 51.5017, lon: -0.1233 })) // Westminster Pier
    assert.ok(inFrame({ lat: 51.5075, lon: -0.1222 })) // Embankment Pier
    assert.ok(inFrame({ lat: 51.5076, lon: -0.079 })) // Tower Millennium Pier
    assert.ok(inFrame({ lat: 51.5045, lon: -0.0235 })) // Canary Wharf Pier
    assert.ok(inFrame({ lat: 51.4827, lon: -0.0096 })) // Greenwich Pier
    assert.equal(inFrame({ lat: 51.4826, lon: -0.1447 }), false) // Battersea Power Station
    assert.equal(inFrame({ lat: 51.5005, lon: 0.0045 }), false) // North Greenwich
    assert.ok(RIVER_EDITOR_OPEN_VIEW.lat > 51.49 && RIVER_EDITOR_OPEN_VIEW.lat < 51.5)
    assert.equal(
      RIVER_EDITOR_OPEN_VIEW.lon,
      (RIVER_EDITOR_OPEN_BOUNDS.west + RIVER_EDITOR_OPEN_BOUNDS.east) / 2
    )
    assert.equal(RIVER_EDITOR_OPEN_VIEW.zoom, 10.8)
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

  it("finds the chosen stops the view does not show", () => {
    const view = { west: -0.15, east: -0.1, south: 51.5, north: 51.52 }
    const points = [
      { id: "in", lat: 51.51, lon: -0.12 },
      { id: "out", lat: 51.6, lon: -0.12 },
      { id: "unchosen", lat: 51.6, lon: -0.12 },
      { id: "unplaced" },
    ]
    assert.deepEqual(
      pointsOutsideView(points, new Set(["in", "out", "unplaced"]), view).map(
        (point) => point.id
      ),
      ["out"]
    )
  })

  it("marks stops with no live times only once a read has finished", () => {
    const ids = ["A", "B"]
    const read = { data: [{ naptanId: "A" }], fetchError: null, fetchedAt: 1 }
    assert.deepEqual([...stopsWithoutLiveTimes(ids, read)], ["B"])
    assert.deepEqual(
      [...stopsWithoutLiveTimes(ids, { ...read, data: [], fetchedAt: null })],
      []
    )
    assert.deepEqual(
      [...stopsWithoutLiveTimes(ids, { ...read, fetchError: "failed" })],
      ids
    )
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
    // A pier with no coordinates yet (only a name) is skipped.
    const unplaced: { name: string; lat?: number; lon?: number } = { name: "skip" }
    const box = lngLatBoundsOfPoints([
      chelsea,
      { lat: 51.506, lon: -0.027 },
      greenwich,
      unplaced,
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

describe("editor map name placement", () => {
  const frame = { width: 356, height: 286 }
  const box = { w: 60, h: 14 }

  it("offers every side, inward first, when the mark sits in the middle", () => {
    const anchors = fittingAnchors({ x: 178, y: 143 }, frame, box, 14, "top")
    assert.equal(anchors[0], "top")
    assert.equal(anchors.length, LABEL_ANCHORS.length)
  })

  it("never offers a side that would run past the frame", () => {
    const anchors = fittingAnchors({ x: 10, y: 143 }, frame, box, 14, "left")
    assert.ok(anchors.includes("left"))
    for (const anchor of [
      "right",
      "top-right",
      "bottom-right",
      "top",
      "bottom",
    ]) {
      assert.ok(!anchors.includes(anchor as never), anchor)
    }
  })

  it("keeps the inward side when nothing fits", () => {
    assert.deepEqual(
      fittingAnchors(
        { x: 5, y: 5 },
        { width: 40, height: 20 },
        box,
        14,
        "left"
      ),
      ["left"]
    )
  })

  it("pairs each anchor with an offset on the same radius", () => {
    const list = editorLabelAnchorOffsets(anchorsFrom("left"), 1)
    assert.equal(list[0], "left")
    assert.deepEqual(list[1], [1, 0])
    assert.equal(list.length, LABEL_ANCHORS.length * 2)
  })

  it("wraps long names into lines like the map does", () => {
    const one = estimateLabelBox("Bankside", 12)
    const two = estimateLabelBox("Vauxhall St George Wharf", 12)
    assert.ok(two.h > one.h)
    assert.ok(
      two.w <= 8 * 12 + 1e-9 || two.w <= 0.6 * 12 * "Vauxhall".length * 2
    )
  })
})

describe("near me fit", () => {
  const you = { lat: 51.5081, lon: -0.0759 }
  const dock = (name: string, lat: number, lon: number) => ({ name, lat, lon })
  it("frames you and the nearest four, not the far ones", () => {
    const box = nearMeFitBounds(you, [
      dock("far", 51.53, -0.2),
      dock("a", 51.509, -0.077),
      dock("b", 51.5075, -0.0745),
      dock("c", 51.5095, -0.0735),
      dock("d", 51.506, -0.079),
      dock("e", 51.5, -0.06),
    ])
    assert.ok(box.west <= -0.079 && box.east >= -0.0735)
    assert.ok(box.south <= 51.506 && box.north >= 51.5095)
    assert.ok(box.west > -0.1 && box.south > 51.501)
  })
  it("is a small box around you while nothing is read yet", () => {
    const box = nearMeFitBounds(you, [])
    assert.ok(box.south < you.lat && box.north > you.lat)
    assert.ok(box.west < you.lon && box.east > you.lon)
    assert.ok(box.north - box.south < 0.012)
  })
})
