import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  BOARD_VIEW_PATH,
  DEFAULT_BOARD_CONFIG,
  buildBoardHref,
  describeBoardHrefSegments,
  hashHasBoardConfig,
  normalizeBoardHash,
  parseBoardConfig,
  dropUnknownStations,
  resolveHubStations,
} from "./board-url-state"

describe("parseBoardConfig", () => {
  it("round trips the status list and ignores unknown values", () => {
    for (const list of ["stations", "all"]) {
      const config = parseBoardConfig(`s.list=${list}`)
      assert.equal(config.status.list, list)
      assert.equal(parseBoardConfig(buildBoardHref(config).split("#")[1]).status.list, list)
    }
    assert.equal(parseBoardConfig("s.list=other").status.list, undefined)
    assert.equal(parseBoardConfig("").status.list, undefined)
  })
  it("returns defaults for empty input", () => {
    assert.deepEqual(parseBoardConfig(""), {
      ...DEFAULT_BOARD_CONFIG,
      key: undefined,
      stop: undefined,
      stopName: undefined,
    })
    assert.deepEqual(parseBoardConfig(), {
      ...DEFAULT_BOARD_CONFIG,
      key: undefined,
      stop: undefined,
      stopName: undefined,
    })
  })

  it("strips a leading hash", () => {
    const config = parseBoardConfig("#stop=940GZZLUOXC&stopName=Oxford+Circus")
    assert.equal(config.stop, "940GZZLUOXC")
    assert.equal(config.stopName, "Oxford Circus")
  })

  it("reads the key from the hash only", () => {
    const config = parseBoardConfig("stop=940GZZLUOXC&key=abc123")
    assert.equal(config.key, "abc123")
    assert.equal(config.stop, "940GZZLUOXC")
  })

  it("maps legacy layout=square to view=glance", () => {
    const config = parseBoardConfig("layout=square&density=far")
    assert.equal(config.view, "glance")
    assert.equal("layout" in config, false)
    assert.equal("density" in config, false)
  })

  it("ignores retired a.pinAdvance", () => {
    const config = parseBoardConfig(
      "stop=940GZZLUOXC&a.pinAdvance=jump&a.pinFirst=false"
    )
    assert.equal(config.arrivals.pinFirst, false)
    assert.equal("pinAdvance" in config.arrivals, false)
  })

  it("treats empty stop, stopName, and key as undefined", () => {
    const config = parseBoardConfig("stop=%20&stopName=&key=")
    assert.equal(config.stop, undefined)
    assert.equal(config.stopName, undefined)
    assert.equal(config.key, undefined)
  })

  it("accepts URLSearchParams", () => {
    const params = new URLSearchParams("stop=940GZZLUOXC&behaviour=unattended")
    const config = parseBoardConfig(params)
    assert.equal(config.stop, "940GZZLUOXC")
    assert.equal(config.behaviour, "unattended")
  })

  it("ignores unknown params", () => {
    const config = parseBoardConfig("stop=940GZZLUOXC&future=yes&s.filter=tube")
    assert.equal(config.stop, "940GZZLUOXC")
    assert.deepEqual(config.arrivals, {})
  })

  it("detects a known board hash vs empty or junk", () => {
    assert.equal(hashHasBoardConfig(""), false)
    assert.equal(hashHasBoardConfig("#"), false)
    assert.equal(hashHasBoardConfig("#future=yes"), false)
    assert.equal(hashHasBoardConfig("#stop=940GZZLUOXC"), true)
    assert.equal(hashHasBoardConfig("#key=abc123"), true)
  })

  it("reads each scalar field, falling back or clamping bad values", () => {
    const cases: Array<
      [
        query: string,
        read: (c: ReturnType<typeof parseBoardConfig>) => unknown,
        expected: unknown,
      ]
    > = [
      ["behaviour=voice", (c) => c.behaviour, "interactive"],
      ["mode=touch&fit=fill", (c) => c.behaviour, "interactive"],
      ["view=glance", (c) => c.view, "glance"],
      ["view=wide&layout=near", (c) => c.view, undefined],
      ["a.rows=6", (c) => c.arrivals.rows, 6],
      ["a.rows=0", (c) => c.arrivals.rows, 0], // 0 = show all
      ["a.rows=99", (c) => c.arrivals.rows, 16],
      ["a.rows=-1", (c) => c.arrivals.rows, undefined],
      ["a.rows=2.5", (c) => c.arrivals.rows, undefined],
      ["a.rows=abc", (c) => c.arrivals.rows, undefined],
      ["a.rows=6,,2", (c) => c.arrivals.rows, [6, undefined, 2]],
    ]
    for (const [query, read, expected] of cases) {
      assert.deepEqual(read(parseBoardConfig(query)), expected, query)
    }
  })

  it("parses a.lines with normalize, dedupe, drop unknown", () => {
    const config = parseBoardConfig(
      "a.lines=Victoria,central,victoria,not-a-line,bakerloo"
    )
    assert.deepEqual(config.arrivals.lineOrder, [
      "victoria",
      "central",
      "bakerloo",
    ])
  })

  it("defaults omitted p1/p2 to empty slots (display resolves rail+status)", () => {
    const config = parseBoardConfig("stop=940GZZLUOXC")
    assert.deepEqual(config.slots, {})
  })

  it("parses p1 and empty p2 as a single-column board", () => {
    const config = parseBoardConfig("p1=rail&stop=940GZZLUOXC")
    assert.deepEqual(config.slots.p1, ["rail"])
    assert.equal(config.slots.p2, undefined)
  })

  it("parses stacked p1 and p2", () => {
    const config = parseBoardConfig(
      "p1=rail,bus,cycle&p2=status&b.stop=490000091G&b.routes=73,n8&c.docks=237,BikePoints_46"
    )
    assert.deepEqual(config.slots.p1, ["rail", "bus", "cycle"])
    assert.deepEqual(config.slots.p2, ["status"])
    assert.equal(config.bus.stop, "490000091G")
    assert.deepEqual(config.bus.stopRoutes, { "490000091G": ["73", "n8"] })
    assert.deepEqual(config.cycle.docks, ["BikePoints_237", "BikePoints_46"])
  })

  it("parses cycle list surface and tiles", () => {
    const config = parseBoardConfig(
      "p1=cycle&c.docks=BikePoints_237&c.surface=display&c.tiles=2"
    )
    assert.equal(config.cycle.surface, "display")
    assert.equal(config.cycle.tiles, 2)
  })

  it("ignores unknown cycle surface values", () => {
    const config = parseBoardConfig("p1=cycle&c.surface=list")
    assert.equal(config.cycle.surface, undefined)
  })

  it("parses river and keeps behaviour independent of slots", () => {
    const config = parseBoardConfig(
      "behaviour=unattended&p1=river&r.stop=930GCAW&r.rows=4"
    )
    assert.equal(config.behaviour, "unattended")
    assert.deepEqual(config.slots.p1, ["river"])
    assert.equal(config.slots.p2, undefined)
    assert.equal(config.river.stop, "930GCAW")
    assert.equal(config.river.rows, 4)
  })

  it("treats p1= as an explicit empty wide slot", () => {
    const config = parseBoardConfig("p1=&p2=status")
    assert.deepEqual(config.slots.p1, [])
    assert.deepEqual(config.slots.p2, ["status"])
  })
})

describe("buildBoardHref", () => {
  it("returns bare path for defaults", () => {
    assert.equal(buildBoardHref({}), BOARD_VIEW_PATH)
  })

  it("omits default rail+status slots", () => {
    assert.equal(
      buildBoardHref({
        stop: "940GZZLUOXC",
        slots: { p1: ["rail"], p2: ["status"] },
      }),
      `${BOARD_VIEW_PATH}?stop=940GZZLUOXC#stop=940GZZLUOXC`
    )
  })

  it("serializes a single-slot arrivals board", () => {
    assert.equal(
      buildBoardHref({
        stop: "940GZZLUOXC",
        slots: { p1: ["rail"], p2: [] },
      }),
      `${BOARD_VIEW_PATH}?stop=940GZZLUOXC#stop=940GZZLUOXC&p1=rail`
    )
  })

  it("serializes a mix stack and domain ids", () => {
    assert.equal(
      buildBoardHref({
        stop: "940GZZLIVST",
        slots: { p1: ["rail", "bus", "cycle"], p2: ["status"] },
        bus: { stop: "490000091G" },
        cycle: { docks: ["BikePoints_237", "BikePoints_46"] },
      }),
      `${BOARD_VIEW_PATH}?stop=940GZZLIVST#stop=940GZZLIVST&p1=rail,bus,cycle&p2=status&b.stop=490000091G&c.docks=BikePoints_237,BikePoints_46`
    )
  })

  it("omits default cycle map surface and 6-tile height", () => {
    assert.equal(
      buildBoardHref({
        stop: "940GZZLIVST",
        slots: { p1: ["cycle"], p2: [] },
        cycle: { docks: ["BikePoints_237"], surface: "map", tiles: 6 },
      }),
      `${BOARD_VIEW_PATH}?stop=940GZZLIVST#stop=940GZZLIVST&p1=cycle&c.docks=BikePoints_237`
    )
  })

  it("serializes cycle list surface and a non-default tile height", () => {
    assert.equal(
      buildBoardHref({
        stop: "940GZZLIVST",
        slots: { p1: ["cycle"], p2: [] },
        cycle: { docks: ["BikePoints_237"], surface: "display", tiles: 2 },
      }),
      `${BOARD_VIEW_PATH}?stop=940GZZLIVST#stop=940GZZLIVST&p1=cycle&c.docks=BikePoints_237&c.surface=display&c.tiles=2`
    )
  })

  it("omits default behaviour", () => {
    assert.equal(
      buildBoardHref({ behaviour: "interactive", stop: "940GZZLUOXC" }),
      `${BOARD_VIEW_PATH}?stop=940GZZLUOXC#stop=940GZZLUOXC`
    )
  })

  it("serializes view=glance", () => {
    assert.equal(
      buildBoardHref({
        stop: "940GZZLUOXC",
        view: "glance",
        behaviour: "unattended",
      }),
      `${BOARD_VIEW_PATH}?stop=940GZZLUOXC#stop=940GZZLUOXC&behaviour=unattended&view=glance`
    )
  })

  it("does not serialize legacy layout or density", () => {
    assert.equal(
      buildBoardHref({ stop: "940GZZLUOXC", view: "glance" }),
      `${BOARD_VIEW_PATH}?stop=940GZZLUOXC#stop=940GZZLUOXC&view=glance`
    )
  })

  it("omits stopName when unset — the board resolves the heading", () => {
    assert.equal(
      buildBoardHref({ stop: "940GZZLUOXC" }),
      `${BOARD_VIEW_PATH}?stop=940GZZLUOXC#stop=940GZZLUOXC`
    )
  })

  it("mirrors stop and stopName into the query for OG, keeps the key in the hash", () => {
    const href = buildBoardHref({
      stop: "940GZZLUOXC",
      stopName: "Oxford Circus",
      behaviour: "unattended",
      key: "abc123",
    })
    assert.equal(
      href,
      `${BOARD_VIEW_PATH}?stop=940GZZLUOXC&stopName=Oxford+Circus#stop=940GZZLUOXC&stopName=Oxford+Circus&behaviour=unattended&key=abc123`
    )
    assert.doesNotMatch(href.slice(0, href.indexOf("#")), /key=/)
  })

  it("serializes scalar a.rows=3 as a broadcast, not as omitted", () => {
    const href = buildBoardHref({
      stop: "940GZZLUOXC",
      arrivals: { rows: 3 },
    })
    assert.equal(
      href,
      `${BOARD_VIEW_PATH}?stop=940GZZLUOXC#stop=940GZZLUOXC&a.rows=3`
    )
  })

  it("keeps a trailing comma so a.rows=3, is first-slot only", () => {
    const href = buildBoardHref({
      stop: "940GZZLUOXC",
      arrivals: { rows: [3, undefined] },
    })
    assert.equal(
      href,
      `${BOARD_VIEW_PATH}?stop=940GZZLUOXC#stop=940GZZLUOXC&a.rows=3,`
    )
  })

  it("serializes non-default scalar a.rows", () => {
    const href = buildBoardHref({
      stop: "940GZZLUOXC",
      arrivals: { rows: 6 },
    })
    assert.equal(
      href,
      `${BOARD_VIEW_PATH}?stop=940GZZLUOXC#stop=940GZZLUOXC&a.rows=6`
    )
  })

  it("serializes positional a.rows with literal commas", () => {
    const href = buildBoardHref({
      stop: "940GZZLUOXC",
      arrivals: {
        rows: [6, 2, 2],
        lineOrder: ["victoria", "central", "bakerloo"],
      },
    })
    assert.equal(
      href,
      `${BOARD_VIEW_PATH}?stop=940GZZLUOXC&a.lines=victoria,central,bakerloo#stop=940GZZLUOXC&a.rows=6,2,2&a.lines=victoria,central,bakerloo`
    )
  })

  it("puts the key last when arrivals settings are present", () => {
    const href = buildBoardHref({
      stop: "940GZZLUOXC",
      arrivals: { rows: 0 },
      key: "abc123",
      behaviour: "unattended",
    })
    assert.equal(
      href,
      `${BOARD_VIEW_PATH}?stop=940GZZLUOXC#stop=940GZZLUOXC&behaviour=unattended&a.rows=0&key=abc123`
    )
  })

  it("round-trips with parseBoardConfig", () => {
    const original = {
      stop: "940GZZLUOXC",
      stopName: "Oxford Circus",
      behaviour: "unattended" as const,
      key: "secretkey",
      slots: {},
      arrivals: {},
      bus: {},
      river: {},
      cycle: {},
      status: {},
    }
    const href = buildBoardHref(original)
    const hash = href.slice(href.indexOf("#"))
    const parsed = parseBoardConfig(hash)
    assert.deepEqual(parsed, original)
    assert.match(
      href,
      /^\/board\/view\?stop=940GZZLUOXC&stopName=Oxford\+Circus#/
    )
  })

  it("round-trips arrivals settings", () => {
    const original = {
      stop: "940GZZLUOXC",
      behaviour: "interactive" as const,
      arrivals: {
        rows: [6, undefined, 2] as const,
        lineOrder: ["victoria", "central", "bakerloo"] as const,
      },
    }
    const href = buildBoardHref(original)
    const hash = href.slice(href.indexOf("#"))
    const parsed = parseBoardConfig(hash)
    assert.equal(parsed.stop, original.stop)
    assert.deepEqual(parsed.arrivals.rows, [6, undefined, 2])
    assert.deepEqual(parsed.arrivals.lineOrder, original.arrivals.lineOrder)
  })
})

describe("several stops in a link", () => {
  const rewrite = (link: string) => {
    const href = buildBoardHref(parseBoardConfig(link))
    return href.slice(href.indexOf("#"))
  }

  it("reads an older b.routes as each stop's list and writes b.sr instead", () => {
    const link = "p1=bus&b.stop=A,B&b.routes=15,100"
    assert.deepEqual(parseBoardConfig(link).bus.stopRoutes, {
      A: ["15", "100"],
      B: ["15", "100"],
    })
    const hash = rewrite(link)
    assert.match(hash, /b\.sr=A:15\.100,B:15\.100/)
    assert.doesNotMatch(hash, /b\.routes/)
    assert.deepEqual(parseBoardConfig(hash).bus, parseBoardConfig(link).bus)
  })

  it("b.sr wins over b.routes; a stop on its own shows every route", () => {
    const { bus } = parseBoardConfig("b.stop=A,B&b.routes=42&b.sr=A:15.100,B")
    assert.deepEqual(bus.stopRoutes, { A: ["15", "100"] })
  })

  it("drops routes of a stop that is no longer on the board", () => {
    assert.doesNotMatch(rewrite("p1=bus&b.stop=A&b.sr=A,B:15"), /b\.sr/)
  })

  it("reads stop alone as before, and stations after it from a.more", () => {
    assert.equal(parseBoardConfig("stop=A").arrivals.moreStops, undefined)
    const config = parseBoardConfig("stop=A&a.more=B,C,A")
    assert.equal(config.stop, "A")
    assert.deepEqual(config.arrivals.moreStops, ["B", "C"])
    assert.deepEqual(
      parseBoardConfig(rewrite("stop=A&a.more=B,C")).arrivals.moreStops,
      ["B", "C"]
    )
  })

  it("keeps the query's stop and name on the first station", () => {
    const href = buildBoardHref({
      stop: "A",
      stopName: "First",
      arrivals: { moreStops: ["B"] },
    })
    const query = new URLSearchParams(
      href.slice(href.indexOf("?"), href.indexOf("#"))
    )
    assert.equal(query.get("stop"), "A")
    assert.equal(query.get("stopName"), "First")
  })

  it("reads one pier or several", () => {
    assert.equal(parseBoardConfig("r.stop=A").river.stop, "A")
    assert.equal(parseBoardConfig("r.stop=A,B").river.stop, "A,B")
    assert.match(rewrite("p1=river&r.stop=A,B"), /r\.stop=A,B/)
  })
})

describe("describeBoardHrefSegments", () => {
  it("returns an empty list for defaults", () => {
    assert.deepEqual(describeBoardHrefSegments({}), [])
  })

  it("omits default behaviour; scalar a.rows=3 is a real segment", () => {
    assert.deepEqual(
      describeBoardHrefSegments({
        stop: "940GZZLUOXC",
        behaviour: "interactive",
        arrivals: { rows: 3 },
      }),
      [
        { setting: "stop", text: "stop=940GZZLUOXC" },
        { setting: "arrivalsRows", text: "a.rows=3" },
      ]
    )
  })

  it("lists p1/p2 and domain ids when they are not the default station board", () => {
    assert.deepEqual(
      describeBoardHrefSegments({
        stop: "940GZZLIVST",
        slots: { p1: ["rail", "bus"], p2: [] },
        bus: { stop: "490000091G", stopRoutes: { "490000091G": ["73"] } },
        river: { stop: "930GCAW" },
        cycle: { docks: ["BikePoints_237"] },
        status: { lines: ["elizabeth"], overview: "selection" },
      }).map((segment) => segment.setting),
      [
        "stop",
        "slot1",
        "busStop",
        "busRoutes",
        "riverStop",
        "cycleDocks",
        "statusLines",
        "statusOverview",
      ]
    )
  })

  it("lists segments in href order with literal commas", () => {
    const segments = describeBoardHrefSegments({
      stop: "940GZZLUOXC",
      stopName: "Oxford Circus",
      behaviour: "unattended",
      arrivals: {
        rows: [6, 2, 2],
        lineOrder: ["victoria", "central", "bakerloo"],
      },
      key: "abc123",
    })
    assert.deepEqual(
      segments.map((segment) => segment.setting),
      ["stop", "stopName", "behaviour", "arrivalsRows", "arrivalsLines", "key"]
    )
    assert.deepEqual(
      segments.map((segment) => segment.text),
      [
        "stop=940GZZLUOXC",
        "stopName=Oxford+Circus",
        "behaviour=unattended",
        "a.rows=6,2,2",
        "a.lines=victoria,central,bakerloo",
        "key=abc123",
      ]
    )
  })

  it("matches the hash portion of buildBoardHref exactly", () => {
    const next = {
      stop: "940GZZLUOXC",
      arrivals: { rows: 0 as const, lineOrder: ["central"] as const },
      key: "secret",
    }
    const segments = describeBoardHrefSegments(next)
    const fromSegments = `#${segments.map((segment) => segment.text).join("&")}`
    const href = buildBoardHref(next)
    assert.equal(fromSegments, href.slice(href.indexOf("#")))
    assert.match(href, /^\/board\/view\?stop=940GZZLUOXC(?:&a\.lines=[^#]+)?#/)
  })
})

describe("normalizeBoardHash", () => {
  it("is a no-op for an already-canonical hash", () => {
    assert.equal(
      normalizeBoardHash("#stop=940GZZLUOXC&a.rows=6"),
      "#stop=940GZZLUOXC&a.rows=6"
    )
  })

  it("trims, drops invalid slots, and clamps a.rows", () => {
    assert.equal(
      normalizeBoardHash("#stop=940GZZLUOXC&a.rows= 6 , abc ,2"),
      "#stop=940GZZLUOXC&a.rows=6,,2"
    )
    assert.equal(
      normalizeBoardHash("#stop=940GZZLUOXC&a.rows=99"),
      "#stop=940GZZLUOXC&a.rows=16"
    )
  })

  it("normalizes a.lines and omits default behaviour", () => {
    assert.equal(
      normalizeBoardHash(
        "#stop=940GZZLUOXC&behaviour=interactive&a.lines=Victoria,central,victoria,not-a-line"
      ),
      "#stop=940GZZLUOXC&a.lines=victoria,central"
    )
  })

  it("drops empty values and invalid behaviour", () => {
    assert.equal(
      normalizeBoardHash(
        "#stop=940GZZLUOXC&stopName=&behaviour=voice&fit=stretch"
      ),
      "#stop=940GZZLUOXC"
    )
  })

  it("keeps unknown params before the key", () => {
    assert.equal(
      normalizeBoardHash("#stop=940GZZLUOXC&future=yes&s.filter=tube&key=abc"),
      "#stop=940GZZLUOXC&future=yes&s.filter=tube&key=abc"
    )
  })

  it("applies a stopName override so a catalog name can be stripped", () => {
    assert.equal(
      normalizeBoardHash("#stop=940GZZLUOXC&stopName=Oxford+Circus", {
        stopName: undefined,
      }),
      "#stop=940GZZLUOXC"
    )
  })

  it("returns an empty fragment for a bare or empty hash", () => {
    assert.equal(normalizeBoardHash(""), "")
    assert.equal(normalizeBoardHash("#"), "")
  })
})

describe("glance priority and pair", () => {
  it("parses the ordered priority and the pair flag", () => {
    const config = parseBoardConfig(
      "stop=940GZZLUOXC&view=glance&a.priority=victoria:sb,central&a.pair=true"
    )
    assert.deepEqual(config.arrivals.priority, [
      { line: "victoria", bound: "southbound" },
      { line: "central" },
    ])
    assert.equal(config.arrivals.pair, true)
  })

  it("normalises once and is then stable (no hash rewrite loop)", () => {
    const once = normalizeBoardHash(
      "#stop=940GZZLUOXC&view=glance&a.priority=victoria:sb&a.pair=1"
    )
    assert.equal(normalizeBoardHash(once), once)
    assert.equal(once.match(/a\.pair=/g)?.length, 1)
    assert.equal(once.match(/a\.priority=/g)?.length, 1)
  })
})

describe("s.lines order", () => {
  it("survives a URL round trip in the chosen order", () => {
    const lines = ["bakerloo", "central", "victoria", "northern", "circle"]
    const href = buildBoardHref({ status: { lines } })
    assert.match(
      href,
      /s\.lines=bakerloo,central,victoria,northern,circle(&|$)/
    )
    const parsed = parseBoardConfig(href.slice(href.indexOf("#") + 1))
    assert.deepEqual(parsed.status.lines, lines)
    assert.equal(buildBoardHref({ status: parsed.status }), href)
  })
})

describe("dropUnknownStations", () => {
  it("drops stations the catalog does not know, and the link writes without them", () => {
    const parsed = parseBoardConfig(
      "#stop=940GZZLUOXC&a.more=940GZZLUXXX,940GZZLUBST"
    )
    const names = {
      "940GZZLUOXC": "Oxford Circus",
      "940GZZLUBST": "Baker Street",
    }
    const clean = dropUnknownStations(parsed, names)
    assert.deepEqual(clean.arrivals.moreStops, ["940GZZLUBST"])
    assert.equal(
      dropUnknownStations(
        parseBoardConfig("#stop=940GZZLUOXC&a.more=940GZZLUXXX"),
        names
      ).arrivals.moreStops,
      undefined
    )
    assert.ok(!buildBoardHref(clean).includes("940GZZLUXXX"))
  })
})

describe("resolveHubStations", () => {
  const hubs = {
    HUBKGX: "940GZZLUKSX",
    HUBVIC: "940GZZLUVIC",
  }

  it("reads a hub stop as its station", () => {
    const resolved = resolveHubStations(parseBoardConfig("#stop=HUBKGX"), hubs)
    assert.equal(resolved.stop, "940GZZLUKSX")
    assert.ok(!/HUB/i.test(buildBoardHref(resolved)))
  })

  it("reads hub ids in more stops as their stations", () => {
    const resolved = resolveHubStations(
      parseBoardConfig("#stop=940GZZLUOXC&a.more=HUBVIC,940GZZLUBST"),
      hubs
    )
    assert.deepEqual(resolved.arrivals.moreStops, [
      "940GZZLUVIC",
      "940GZZLUBST",
    ])
  })

  it("drops a repeat left by resolving", () => {
    const resolved = resolveHubStations(
      parseBoardConfig("#stop=HUBKGX&a.more=940GZZLUKSX,HUBVIC,940GZZLUVIC"),
      hubs
    )
    assert.equal(resolved.stop, "940GZZLUKSX")
    assert.deepEqual(resolved.arrivals.moreStops, ["940GZZLUVIC"])
    assert.equal(
      resolveHubStations(
        parseBoardConfig("#stop=HUBKGX&a.more=940GZZLUKSX"),
        hubs
      ).arrivals.moreStops,
      undefined
    )
  })

  it("leaves an unknown hub id alone", () => {
    const resolved = resolveHubStations(
      parseBoardConfig("#stop=HUBXYZ&a.more=HUBVIC"),
      hubs
    )
    assert.equal(resolved.stop, "HUBXYZ")
    assert.deepEqual(resolved.arrivals.moreStops, ["940GZZLUVIC"])
  })

  it("returns the same object when there is nothing to resolve", () => {
    const parsed = parseBoardConfig("#stop=940GZZLUOXC&a.more=940GZZLUBST")
    assert.equal(resolveHubStations(parsed, hubs), parsed)
    const empty = parseBoardConfig("")
    assert.equal(resolveHubStations(empty, hubs), empty)
  })
})
