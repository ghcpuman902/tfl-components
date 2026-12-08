import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { LINE_ORDER } from "tfl-ts"
import {
  statusConfigFromLists,
  boardStatusLineOrder,
  boardStatusDetailLineIds,
  boardTrainsStationLines,
  stationStatusOrder,
  stationStatusLines,
  myStationsList,
  allLinesList,
  isMyStationsDefault,
  addMyStationsLine,
  removeMyStationsLine,
  reorderMyStationsLines,
} from "@/lib/tfl/board-status-order"
import { getBoardStationLinesIndex } from "@/lib/tfl/board-station-lines"
import { parseBoardConfig } from "@/lib/tfl/board-url-state"

const NETWORK = [
  "bakerloo",
  "central",
  "circle",
  "district",
  "jubilee",
  "northern",
  "victoria",
]

describe("status lists", () => {
  const empty = { added: [], removed: [], order: null }
  it("merges station changes while keeping additions and removals", () => {
    let state = addMyStationsLine(empty, "district")
    state = removeMyStationsLine(state, "central", ["central", "victoria"])
    state = reorderMyStationsLines(state, ["district", "victoria"])
    assert.deepEqual(myStationsList(["central", "victoria", "circle"], state), ["district", "victoria", "circle"])
    assert.deepEqual(myStationsList(["central", "circle"], state), ["district", "circle"])
    assert.deepEqual(myStationsList([], empty), [...LINE_ORDER])
  })
  it("detects defaults and uses saved all-lines order when present", () => {
    assert.equal(isMyStationsDefault(["central"], empty), true)
    assert.equal(isMyStationsDefault(["central"], addMyStationsLine(empty, "victoria")), false)
    assert.equal(isMyStationsDefault([], empty), true)
    assert.equal(isMyStationsDefault(["central", "victoria"], reorderMyStationsLines(empty, ["victoria", "central"])), false)
    assert.equal(isMyStationsDefault(["central"], addMyStationsLine(empty, "central")), true)
    assert.deepEqual(allLinesList(null, ["central", "victoria"]), ["central", "victoria"])
    assert.deepEqual(allLinesList(["victoria"], ["central", "victoria"]), ["victoria"])
  })
  it("removes and restores station and added lines", () => {
    const stationLines = ["central", "victoria"]
    const removed = removeMyStationsLine(empty, "central", stationLines)
    assert.deepEqual(myStationsList(stationLines, removed), ["victoria"])
    const restored = addMyStationsLine(removed, "central")
    assert.deepEqual(myStationsList(stationLines, restored), stationLines)
    const added = addMyStationsLine(restored, "district")
    assert.deepEqual(myStationsList(stationLines, removeMyStationsLine(added, "district", stationLines)), stationLines)
  })
})

describe("stationStatusOrder (By station)", () => {
  it("returns only reported station lines, deduplicated in station order", () => {
    assert.deepEqual(
      stationStatusLines(
        [
          ["victoria", "unknown"],
          ["central", "victoria"],
        ],
        NETWORK
      ),
      ["victoria", "central"]
    )
    assert.deepEqual(stationStatusLines([], NETWORK), [])
  })

  it("puts each station's lines first, in the order shown, then the rest", () => {
    assert.deepEqual(
      stationStatusOrder([["victoria", "central"], ["jubilee"]], NETWORK),
      [
        "victoria",
        "central",
        "jubilee",
        "bakerloo",
        "circle",
        "district",
        "northern",
      ]
    )
  })

  it("lists a line two stations share once, where it first appears", () => {
    assert.deepEqual(
      stationStatusOrder(
        [
          ["central", "victoria"],
          ["jubilee", "central"],
        ],
        NETWORK
      ),
      [
        "central",
        "victoria",
        "jubilee",
        "bakerloo",
        "circle",
        "district",
        "northern",
      ]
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
      [
        "victoria",
        "bakerloo",
        "central",
        "circle",
        "district",
        "jubilee",
        "northern",
      ]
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
    assert.deepEqual([...order.slice(0, 3)].sort(), [
      "bakerloo",
      "central",
      "victoria",
    ])
    assert.equal(order.length, LINE_ORDER.length)
  })

  it("keeps the user's own order from s.lines (By line)", () => {
    const config = parseBoardConfig(
      "#stop=940GZZLUOXC&p1=rail,status&s.lines=northern,central"
    )
    assert.deepEqual(boardStatusLineOrder(config, index), [
      "northern",
      "central",
    ])
  })

  it("is the whole network when Trains is not on the board", () => {
    const config = parseBoardConfig("#stop=940GZZLUOXC&p1=status&p2=")
    assert.deepEqual(boardTrainsStationLines(config, index), [])
    assert.deepEqual(boardStatusLineOrder(config, index), [...LINE_ORDER])
  })
})

describe("boardStatusLineOrder selection", () => {
  const index = getBoardStationLinesIndex()
  it("shows only station lines when selected, and all lines otherwise", () => {
    const selected = parseBoardConfig(
      "#stop=940GZZLUOXC&p1=rail,status&s.overview=selection"
    )
    assert.deepEqual([...boardStatusLineOrder(selected, index)].sort(), [
      "bakerloo",
      "central",
      "victoria",
    ])
    const all = parseBoardConfig("#stop=940GZZLUOXC&p1=rail,status")
    assert.equal(boardStatusLineOrder(all, index).length, LINE_ORDER.length)
  })
  it("shows every line when there are no station lines", () => {
    const config = parseBoardConfig("#p1=status&s.overview=selection")
    assert.deepEqual(boardStatusLineOrder(config, index), [...LINE_ORDER])
  })
  it("lets s.lines win over station selection", () => {
    const config = parseBoardConfig(
      "#stop=940GZZLUOXC&p1=rail,status&s.overview=selection&s.lines=northern,central"
    )
    assert.deepEqual(boardStatusLineOrder(config, index), [
      "northern",
      "central",
    ])
  })
})

describe("status order and details", () => {
  const index = getBoardStationLinesIndex()
  it("uses the URL for network, explicit and selection lines", () => {
    const network = parseBoardConfig(
      "#stop=940GZZLUOXC&p1=rail,status&s.overview=network"
    )
    assert.deepEqual(boardStatusLineOrder(network, index), stationStatusOrder(boardTrainsStationLines(network, index)))
    const explicit = parseBoardConfig(
      "#stop=940GZZLUOXC&p1=rail,status&s.overview=network&s.lines=victoria"
    )
    assert.deepEqual(boardStatusLineOrder(explicit, index), ["victoria"])
    const selection = parseBoardConfig(
      "#stop=940GZZLUOXC&p1=rail,status&s.overview=selection"
    )
    assert.deepEqual(
      boardStatusLineOrder(selection, index),
      stationStatusLines(boardTrainsStationLines(selection, index))
    )
  })
  it("uses all train stations for selection details and otherwise keeps explicit or serving lines", () => {
    const selected = parseBoardConfig(
      "#stop=940GZZLUOXC&p1=rail,status&a.more=940GZZLUKSX&s.overview=selection"
    )
    assert.deepEqual(
      boardStatusDetailLineIds(selected, index, ["central"]),
      stationStatusLines(boardTrainsStationLines(selected, index))
    )
    assert.ok(
      (boardStatusDetailLineIds(selected, index, ["central"])?.length ?? 0) > 3
    )
    const explicit = parseBoardConfig(
      "#stop=940GZZLUOXC&p1=rail,status&s.overview=selection&s.lines=northern"
    )
    assert.deepEqual(boardStatusDetailLineIds(explicit, index, ["central"]), [
      "northern",
    ])
    const network = parseBoardConfig("#stop=940GZZLUOXC&p1=rail,status")
    assert.deepEqual(boardStatusDetailLineIds(network, index, ["central"]), [
      "central",
    ])
  })
})

describe("boardStatusDetailLineIds without stations", () => {
  it("falls back to the serving lines when selection has no Trains stations", () => {
    const index = getBoardStationLinesIndex()
    const statusOnly = parseBoardConfig("#p1=status&s.overview=selection")
    assert.deepEqual(boardStatusDetailLineIds(statusOnly, index, ["central"]), [
      "central",
    ])
    assert.equal(boardStatusDetailLineIds(statusOnly, index), undefined)
  })
})


describe("status configuration from draft lists", () => {
  it("writes the active list, selection and list identity", () => {
    const stations = { added: ["district"], removed: ["central"], order: null }
    assert.deepEqual(statusConfigFromLists("stations", stations, ["northern"], [["central", "victoria"]]), {
      lines: ["victoria", "district"], overview: "selection", list: "stations",
    })
    assert.deepEqual(statusConfigFromLists("all", stations, ["northern"], [["central"]]), {
      lines: ["northern"], overview: "selection", list: "all",
    })
  })
})
