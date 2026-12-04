import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  busArrivalsRequest,
  splitBusPanelRows,
  busPanelRouteOrder,
  busStopRoutesFromBoardWide,
  mergeArrivalsByTime,
  orderBusPanelRows,
  parseBusStopIds,
  serializeBusStopIds,
} from "./board-bus-stops"
import { buildBoardHref, parseBoardConfig } from "./board-url-state"

describe("b.stop as a list", () => {
  it("an old single id is a one-stop list and round-trips unchanged", () => {
    assert.deepEqual(
      parseBusStopIds("490003112J,garbage<b>, ,490003112J"),
      ["490003112J"]
    )
    assert.deepEqual(parseBusStopIds("490000173RC"), ["490000173RC"])
    const config = parseBoardConfig("#stop=940GZZLUOXC&b.stop=490000173RC")
    assert.equal(config.bus.stop, "490000173RC")
    assert.match(buildBoardHref(config), /b\.stop=490000173RC(&|$)/)
  })

  it("reads several ids and writes them comma-separated", () => {
    const config = parseBoardConfig("#b.stop=490G1,490G2")
    assert.deepEqual(parseBusStopIds(config.bus.stop), ["490G1", "490G2"])
    assert.match(buildBoardHref(config), /b\.stop=490G1,490G2(&|$)/)
  })

  it("drops empty parts, whitespace and duplicates", () => {
    assert.deepEqual(parseBusStopIds(" 490G1 ,, 490G2,490G1 , "), [
      "490G1",
      "490G2",
    ])
    assert.equal(serializeBusStopIds([" 490G2", "490G2", ""]), "490G2")
  })

  it("no stops leaves the param out", () => {
    assert.deepEqual(parseBusStopIds(""), [])
    assert.deepEqual(parseBusStopIds(undefined), [])
    assert.equal(serializeBusStopIds(" , "), undefined)
    assert.equal(parseBoardConfig("#b.stop=,").bus.stop, undefined)
  })

  it("merges stops' arrivals by time", () => {
    const merged = mergeArrivalsByTime([
      [{ id: "a", timeToStation: 120 }, { id: "b", timeToStation: 400 }],
      [{ id: "c", timeToStation: 60 }],
    ])
    assert.deepEqual(
      merged.map((row) => row.id),
      ["c", "a", "b"]
    )
  })
})

describe("Board bus panel follows the customise editor's order", () => {
  // Soonest first, as the merged read gives them.
  const rows = [
    { id: "1", naptanId: "490G2", lineId: "73", lineName: "73" },
    { id: "2", naptanId: "490G1", lineId: "390", lineName: "390" },
    { id: "3", naptanId: "490G2", lineId: "8", lineName: "8" },
    { id: "4", naptanId: "490G1", lineId: "25", lineName: "25" },
    { id: "5", naptanId: "490G2", lineId: "73", lineName: "73" },
  ]

  it("with no b.routes, the first stop's routes lead, each stop's in number order", () => {
    assert.deepEqual(busPanelRouteOrder(rows, ["490G1", "490G2"], undefined), ["25", "390", "8", "73"])
    assert.deepEqual(busPanelRouteOrder(rows, ["490G2", "490G1"], undefined), ["8", "73", "25", "390"])
  })

  it("an old board-wide b.routes keeps its dragged order and drops the routes it leaves out", () => {
    const stops = ["490G1", "490G2"]
    const ordered = orderBusPanelRows(
      rows,
      stops,
      busStopRoutesFromBoardWide(stops, ["73", "25"])
    )
    assert.deepEqual(
      ordered.map((row) => row.id),
      ["1", "5", "4"]
    )
  })

  it("one stop's routes do not filter another stop's", () => {
    const shared = [
      ...rows,
      { id: "6", naptanId: "490G1", lineId: "73", lineName: "73" },
    ]
    const ordered = orderBusPanelRows(shared, ["490G1", "490G2"], {
      "490G1": ["25"],
    })
    assert.deepEqual(
      ordered.map((row) => row.id),
      ["4", "3", "1", "5"]
    )
  })

  it("keeps each route's own rows in their arrival order", () => {
    const ordered = orderBusPanelRows(rows, ["490G2", "490G1"], undefined)
    assert.deepEqual(
      ordered.map((row) => row.id),
      ["3", "1", "5", "4", "2"]
    )
  })
})

describe("Board bus read", () => {
  it("one stop asks for exactly what the live Board asks for today", () => {
    assert.deepEqual(busArrivalsRequest("490000173RC"), {
      stopPointId: "490000173RC",
      siteEachStop: false,
    })
    assert.deepEqual(busArrivalsRequest(" 490000173RC , "), {
      stopPointId: "490000173RC",
      siteEachStop: false,
    })
  })

  it("no stop reads nothing", () => {
    assert.deepEqual(busArrivalsRequest(undefined), { stopPointId: "", siteEachStop: false })
    assert.deepEqual(busArrivalsRequest(""), { stopPointId: "", siteEachStop: false })
  })

  it("two stops read each stop and merge", () => {
    assert.deepEqual(busArrivalsRequest("490G1,490G2"), {
      stopPointId: "490G1",
      stopPointIds: ["490G1", "490G2"],
      siteEachStop: true,
    })
  })

  it("old single-stop links still parse, in the hash and in the query", () => {
    for (const href of [
      "#stop=940GZZLUKSX&b.stop=490000173RC",
      "?stop=940GZZLUKSX&b.stop=490000173RC",
      "#b.stop=490000173RC&b.routes=8,25",
    ]) {
      const config = parseBoardConfig(href)
      assert.equal(config.bus.stop, "490000173RC", href)
      assert.equal(busArrivalsRequest(config.bus.stop).siteEachStop, false)
    }
  })
})


describe("splitBusPanelRows", () => {
  it("holds one card per chosen stop before arrivals load", () => {
    assert.deepEqual(splitBusPanelRows([], ["RF", "RE", "RC"], {}), [
      { id: "RF", rows: [] },
      { id: "RE", rows: [] },
      { id: "RC", rows: [] },
    ])
  })

  it("keeps selected stops in order with only their own routes, even when empty", () => {
    const rows = [
      { naptanId: "RE", lineId: "22" },
      { naptanId: "RF", lineId: "12" },
      { naptanId: "RF", lineId: "88" },
    ]
    assert.deepEqual(splitBusPanelRows(rows, ["RF", "RE", "RC"], { RF: ["88"] }), [
      { id: "RF", rows: [rows[2]] },
      { id: "RE", rows: [rows[0]] },
      { id: "RC", rows: [] },
    ])
    assert.equal(splitBusPanelRows([{ lineId: "12" }], ["RF"], {})[0]?.rows.length, 1)
  })
})
