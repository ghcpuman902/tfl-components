import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { RealtimePrediction } from "tfl-ts"
import { parseBoardConfig } from "@/lib/tfl/board-url-state"
import {
  decodeBoardShortSlug,
  encodeBoardShortSlug,
} from "@/lib/tfl/board-short-link"
import {
  homepageServingLines,
  stationArrivalsFromSnapshot,
  type StationArrivalsCache,
} from "@/lib/tfl/homepage-live/board-arrivals"
import { HOMEPAGE_LINE_IDS } from "@/lib/tfl/homepage-live/line-ids"
import {
  railModeForLineId,
  railModesForLineIds,
  railPolylinesForLine,
  railStationsById,
  railVehicleColor,
} from "@/lib/tfl/rail-vehicle-geometry"
import { stationCoord } from "@/lib/tfl/station-coords"
import {
  hopGraphForRailLine,
  stationHubCanonical,
} from "@/lib/tfl/vehicle-hop-graph"

// TfL data drifts from the bundled snapshot: ids get swapped, new stops and
// lines appear, fields come and go. None of it may throw or drop live rows.

const AT = Date.parse("2026-12-17T12:00:00Z")
const row = (
  fields: Partial<RealtimePrediction> & { etaSec: number }
): RealtimePrediction => {
  const { etaSec, ...rest } = fields
  return {
    lineId: "victoria",
    naptanId: "940GZZLUKSX",
    stationName: "King's Cross St. Pancras Underground Station",
    platformName: "Northbound - Platform 3",
    destinationName: "Walthamstow Central Underground Station",
    expectedArrival: new Date(AT + etaSec * 1000).toISOString(),
    timeToStation: etaSec,
    ...rest,
  } as RealtimePrediction
}

describe("swapped ids (windrush New Cross)", () => {
  it("the access-area id TfL now sends is the same station as the bundled one", () => {
    assert.equal(
      stationHubCanonical("9100NWCRELL1"),
      stationHubCanonical("910GNWCRELL")
    )
    const canonical = hopGraphForRailLine("windrush").canonical
    assert.equal(canonical("9100NWCRELL1"), canonical("910GNWCRELL"))
  })

  it("the access-area id has the station's coordinates", () => {
    const bundled = stationCoord("910GNWCRELL")
    assert.ok(bundled)
    assert.deepEqual(stationCoord("9100NWCRELL1"), bundled)
    assert.deepEqual(railStationsById().get("9100NWCRELL1"), railStationsById().get("910GNWCRELL"))
  })

  it("a New Cross arrival at the new id stays on the New Cross board", () => {
    const out = stationArrivalsFromSnapshot({
      rows: [row({ etaSec: 120, lineId: "windrush", naptanId: "9100NWCRELL1", stationName: "New Cross Station" })],
      stopIds: ["910GNWCRELL"],
      receivedAt: AT,
      stationName: "New Cross",
    })
    assert.equal(out.length, 1)
    assert.equal(out[0]?.unknown, undefined)
    assert.equal(out[0]?.stationName, "New Cross")
  })
})

describe("unknown ids", () => {
  it("a row at a stop id the bundle has never seen is kept under TfL's name and marked unknown", () => {
    const out = stationArrivalsFromSnapshot({
      rows: [
        row({ etaSec: 60, naptanId: "940GZZLUNEW1", vehicleId: "1" }),
        row({ etaSec: 60, naptanId: "940GZZLUNEW2", stationName: "Elsewhere Underground Station", vehicleId: "2" }),
      ],
      stopIds: ["940GZZLUKSX"],
      receivedAt: AT,
      stationName: "King's Cross St. Pancras",
    })
    assert.deepEqual(out.map((r) => r.vehicleId), ["1"])
    assert.equal(out[0]?.unknown, true)
    assert.equal(out[0]?.stationName, "King's Cross St. Pancras Underground Station")
  })

  it("a Board set to an unknown stop id still shows that stop's rows", () => {
    const out = stationArrivalsFromSnapshot({
      rows: [row({ etaSec: 30, naptanId: "940GZZLUNEW1", stationName: "Brand New" })],
      stopIds: ["940GZZLUNEW1"],
      receivedAt: AT,
    })
    assert.equal(out.length, 1)
    assert.equal(out[0]?.unknown, true)
  })
})

describe("known ids missing from live data", () => {
  it("serves the stop's last rows marked stale, then lets them go", () => {
    const cache: StationArrivalsCache = new Map()
    const first = stationArrivalsFromSnapshot({
      rows: [row({ etaSec: 200, vehicleId: "a" })],
      stopIds: ["940GZZLUKSX"],
      receivedAt: AT,
      cache,
    })
    assert.equal(first[0]?.stale, undefined)

    const later = AT + 20_000
    const gap = stationArrivalsFromSnapshot({
      rows: [row({ etaSec: 60, naptanId: "940GZZLUOXC", vehicleId: "b" })],
      stopIds: ["940GZZLUKSX"],
      receivedAt: later,
      cache,
    })
    assert.deepEqual(gap.map((r) => [r.vehicleId, r.stale, r.timeToStation]), [["a", true, 180]])

    const gone = stationArrivalsFromSnapshot({
      rows: [],
      stopIds: ["940GZZLUKSX"],
      receivedAt: AT + 120_000,
      cache,
    })
    assert.deepEqual(gone, [])
  })
})

describe("new lines and modes", () => {
  it("a line this build has never seen gets a neutral mode, no track and a colour, never tube", () => {
    assert.equal(railModeForLineId("brand-new-line"), "unknown")
    assert.equal(railModeForLineId("central"), "tube")
    assert.deepEqual(railModesForLineIds(["central", "brand-new-line"]), ["tube"])
    assert.deepEqual(railPolylinesForLine("brand-new-line"), [])
    assert.match(railVehicleColor("brand-new-line"), /^#|^oklch|^rgb/i)
  })

  it("the homepage polls every rail line in the bundle, the base list first, once each", () => {
    for (const id of ["victoria", "elizabeth", "windrush", "tram", "dlr"]) {
      assert.ok(HOMEPAGE_LINE_IDS.includes(id), id)
    }
    assert.equal(new Set(HOMEPAGE_LINE_IDS).size, HOMEPAGE_LINE_IDS.length)
    assert.equal(HOMEPAGE_LINE_IDS.includes("rb1"), false)
    assert.deepEqual(
      homepageServingLines([{ lineId: "windrush" }, { lineId: "thameslink" }] as never)?.map((l) => l.lineId),
      ["windrush"]
    )
  })
})

describe("extra and missing optional fields", () => {
  it("unexpected fields pass through and rows missing optional fields do not throw", () => {
    const extra = { ...row({ etaSec: 45 }), brandNewField: { nested: true } } as RealtimePrediction
    const bare = { lineId: "victoria", naptanId: "940GZZLUKSX" } as RealtimePrediction
    const out = stationArrivalsFromSnapshot({
      rows: [extra, bare],
      stopIds: ["940GZZLUKSX"],
      receivedAt: AT,
    })
    assert.equal(out.length, 1)
    assert.deepEqual((out[0] as unknown as { brandNewField: unknown }).brandNewField, { nested: true })
  })
})

describe("short links resolve by stop id", () => {
  const hash = "#stop=940GZZLUNEW1&stopName=Brand+New&p1=rail"

  it("a link made before the index knew the stop still opens once the index adopts its name", () => {
    const slug = encodeBoardShortSlug(parseBoardConfig(hash), () => undefined)
    assert.ok(slug)
    const decoded = decodeBoardShortSlug(slug, () => "Brand New")
    assert.equal(decoded?.config.stop, "940GZZLUNEW1")
    assert.equal(decoded?.config.stopName, "Brand New")
  })

  it("a link whose name the index later renamed still opens, keeping the saved name", () => {
    const slug = encodeBoardShortSlug(parseBoardConfig(hash), () => undefined)
    assert.ok(slug)
    const decoded = decodeBoardShortSlug(slug, () => "Renamed")
    assert.equal(decoded?.config.stopName, "Brand New")
  })

  it("a link that relied on the index name opens with no name when the stop leaves the index", () => {
    const named = (id: string) => (id === "910GNWCRELL" ? "New Cross" : undefined)
    const slug = encodeBoardShortSlug(parseBoardConfig("#stop=910GNWCRELL&stopName=New+Cross&p1=rail"), named)
    assert.ok(slug)
    const decoded = decodeBoardShortSlug(slug, () => undefined)
    assert.equal(decoded?.config.stop, "910GNWCRELL")
    assert.equal(decoded?.config.stopName, undefined)
  })

  it("a stop id TfL swapped picks up the bundled station's name", () => {
    const slug = encodeBoardShortSlug(parseBoardConfig("#stop=9100NWCRELL1&p1=rail"))
    assert.ok(slug)
    const named = (id: string) => (id === "910GNWCRELL" ? "New Cross" : undefined)
    assert.equal(decodeBoardShortSlug(slug, named)?.config.stopName, "New Cross")
  })
})
