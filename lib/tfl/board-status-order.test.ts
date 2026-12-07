import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { LINE_ORDER } from "tfl-ts"
import {
  boardStatusLineOrder,
  boardTrainsStationLines,
  stationStatusOrder,
  stationStatusLines,
} from "@/lib/tfl/board-status-order"
import { getBoardStationLinesIndex } from "@/lib/tfl/board-station-lines"
import { parseBoardConfig } from "@/lib/tfl/board-url-state"

const NETWORK = ["bakerloo", "central", "circle", "district", "jubilee", "northern", "victoria"]

describe("stationStatusOrder (By station)", () => {
  it("returns only reported station lines, deduplicated in station order", () => {
    assert.deepEqual(
      stationStatusLines([["victoria", "unknown"], ["central", "victoria"]], NETWORK),
      ["victoria", "central"]
    )
    assert.deepEqual(stationStatusLines([], NETWORK), [])
  })

  it("puts each station's lines first, in the order shown, then the rest", () => {
    assert.deepEqual(
      stationStatusOrder([["victoria", "central"], ["jubilee"]], NETWORK),
      ["victoria", "central", "jubilee", "bakerloo", "circle", "district", "northern"]
    )
  })

  it("lists a line two stations share once, where it first appears", () => {
    assert.deepEqual(
      stationStatusOrder([["central", "victoria"], ["jubilee", "central"]], NETWORK),
      ["central", "victoria", "jubilee", "bakerloo", "circle", "district", "northern"]
    )
  })

  it("is the whole network in network order with no stations", () => {
    assert.deepEqual(stationStatusOrder([], NETWORK), NETWORK)
    assert.deepEqual(stationStatusOrder([[], []], NETWORK), NETWORK)
    assert.deepEqual(stationStatusOrder([]), [...LINE_ORDER])
  })

  it("skips lines the status feed does not report", () => {
    assert.deepEqual(
      stationStatusOrder([["thameslink", "victoria"]], NETWORK),
      ["victoria", "bakerloo", "central", "circle", "district", "jubilee", "northern"]
    )
  })

  it("names every line once", () => {
    const order = stationStatusOrder([["northern", "victoria"], ["victoria"]])
    assert.equal(order.length, LINE_ORDER.length)
    assert.deepEqual([...order].sort(), [...LINE_ORDER].sort())
  })
})

describe("boardStatusLineOrder", () => {
  const index = getBoardStationLinesIndex()

  it("follows the Trains stations when the link has no s.lines", () => {
    const config = parseBoardConfig("#stop=940GZZLUOXC&p1=rail,status")
    const order = boardStatusLineOrder(config, index)
    assert.deepEqual(
      [...order.slice(0, 3)].sort(),
      ["bakerloo", "central", "victoria"]
    )
    assert.equal(order.length, LINE_ORDER.length)
  })

  it("keeps the user's own order from s.lines (By line)", () => {
    const config = parseBoardConfig("#stop=940GZZLUOXC&p1=rail,status&s.lines=northern,central")
    assert.deepEqual(boardStatusLineOrder(config, index), ["northern", "central"])
  })

  it("is the whole network when Trains is not on the board", () => {
    const config = parseBoardConfig("#stop=940GZZLUOXC&p1=status&p2=")
    assert.deepEqual(boardTrainsStationLines(config, index), [])
    assert.deepEqual(boardStatusLineOrder(config, index), [...LINE_ORDER])
  })
})
