import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { beforeEach, describe, it } from "node:test"
import {
  LYFT_MAX_CALLS_PER_MINUTE,
  getDockEBikes,
  isLyftEbikeEnabled,
  parseWebsiteEBikes,
  resetDockEBikesCache,
  stationIdOf,
  summariseLyftPanel,
  websiteSupplyRequest,
} from "@/lib/tfl/santander-ebikes"

const DIR = path.join(process.cwd(), "lib/tfl/observatory/fixtures/lyft-ebike")
const panel = (id: string) =>
  readFileSync(path.join(DIR, "lyft-panel-" + id + ".bin"))
const supply = JSON.parse(
  readFileSync(path.join(DIR, "website-supply.json"), "utf8")
)

type Station = { stationId: string; ebikesAvailable: number; ebikes: unknown[] }
const stationsOf = (json: typeof supply): Station[] =>
  json.data.supply.stations as Station[]
const withStations = (stations: Station[]) => ({
  data: { supply: { stations } },
})

const upstream = (
  overrides: {
    lyft?: (id: string) => Response
    website?: () => Response
    supply?: unknown
  } = {}
) => {
  const calls: string[] = []
  const fetchImpl = (async (
    input: string | URL | Request,
    init: RequestInit = {}
  ) => {
    const url = String(input)
    if (url.includes("lyftbikes")) {
      const id = JSON.parse(String(init.body)).device_id as string
      calls.push("lyft:" + id)
      return overrides.lyft
        ? overrides.lyft(id)
        : new Response(panel(id in { 6: 1, 14: 1, 46: 1 } ? id : "46"), {
            status: 200,
          })
    }
    calls.push("website")
    return overrides.website
      ? overrides.website()
      : Response.json(overrides.supply ?? supply)
  }) as typeof fetch
  const lyftCalls = () => calls.filter((c) => c.startsWith("lyft"))
  return { calls, lyftCalls, fetchImpl }
}

const ids = (...numbers: (number | string)[]) =>
  numbers.map((n) => "BikePoints_" + n)

beforeEach(() => {
  resetDockEBikesCache()
  delete process.env.LYFT_EBIKE_DISABLED
})

describe("getDockEBikes", () => {
  it("returns bike numbers and range from Lyft, best first, with a low flag", async () => {
    const up = upstream()
    const [six, fourteen] = await getDockEBikes(ids(6, 14), {
      fetchImpl: up.fetchImpl,
      now: 0,
    })
    assert.equal(six?.source, "lyft")
    assert.deepEqual(
      six?.eBikes.map((b) => b.id),
      ["62733", "60200", "62891"]
    )
    assert.equal(fourteen?.eBikes.at(-1)?.id, "60409")
    assert.equal(fourteen?.eBikes.at(-1)?.low, true)
    assert.deepEqual(up.lyftCalls().sort(), ["lyft:14", "lyft:6"])
  })

  it("shares one request per dock for 60 seconds, then refetches", async () => {
    const up = upstream()
    await Promise.all([
      getDockEBikes(ids(6), { fetchImpl: up.fetchImpl, now: 0 }),
      getDockEBikes(ids(6), { fetchImpl: up.fetchImpl, now: 0 }),
    ])
    await getDockEBikes(ids(6), { fetchImpl: up.fetchImpl, now: 59_000 })
    assert.equal(up.lyftCalls().length, 1)
    assert.equal(up.calls.filter((c) => c === "website").length, 1)
    await getDockEBikes(ids(6), { fetchImpl: up.fetchImpl, now: 61_000 })
    assert.equal(up.lyftCalls().length, 2)
  })

  it("falls back silently to website battery, then to counts", async () => {
    const blocked = upstream({ lyft: () => new Response("", { status: 403 }) })
    const [dock] = await getDockEBikes(ids(6), {
      fetchImpl: blocked.fetchImpl,
      now: 0,
    })
    assert.equal(dock?.source, "website")
    assert.ok(
      dock?.eBikes.every((b) => b.id === null && b.batteryPercent !== null)
    )

    resetDockEBikesCache()
    const down = upstream({ website: () => new Response("", { status: 502 }) })
    const [counts] = await getDockEBikes(ids(6), {
      fetchImpl: down.fetchImpl,
      now: 0,
    })
    assert.equal(counts?.source, "counts")
    assert.deepEqual(counts?.eBikes, [])
  })

  it("never throws, even when fetch throws", async () => {
    const result = await getDockEBikes(ids(6), {
      fetchImpl: (async () => {
        throw new TypeError("down")
      }) as typeof fetch,
      now: 0,
    })
    assert.equal(result[0]?.source, "counts")
  })

  it("makes no request when the kill switch is off", async () => {
    const up = upstream()
    const [dock] = await getDockEBikes(ids(6), {
      fetchImpl: up.fetchImpl,
      now: 0,
      enabled: false,
    })
    assert.equal(dock?.source, "counts")
    assert.equal(up.calls.length, 0)
  })

  it("makes no request when LYFT_EBIKE_DISABLED is set", async () => {
    process.env.LYFT_EBIKE_DISABLED = "1"
    const up = upstream()
    const [dock] = await getDockEBikes(ids(6), {
      fetchImpl: up.fetchImpl,
      now: 0,
    })
    assert.equal(dock?.source, "counts")
    assert.equal(up.calls.length, 0)
  })
})

describe("kill switch", () => {
  it("is on by default and off for 1, true, yes or on", () => {
    assert.equal(isLyftEbikeEnabled({}), true)
    assert.equal(isLyftEbikeEnabled({ LYFT_EBIKE_DISABLED: "" }), true)
    assert.equal(isLyftEbikeEnabled({ LYFT_EBIKE_DISABLED: "0" }), true)
    for (const value of ["1", "true", "TRUE", "yes", "on", " 1 "])
      assert.equal(isLyftEbikeEnabled({ LYFT_EBIKE_DISABLED: value }), false)
  })
})

describe("which docks reach Lyft", () => {
  it("rejects ids with a leading zero or no digits without any request", async () => {
    const up = upstream()
    const result = await getDockEBikes(
      ids("06", "0", "0046", "", "6a", "-6", "1000000"),
      { fetchImpl: up.fetchImpl, now: 0 }
    )
    assert.ok(result.every((dock) => dock.source === "counts"))
    assert.equal(up.calls.length, 0)
    assert.equal(stationIdOf("BikePoints_06"), null)
    assert.equal(stationIdOf("BikePoints_46"), "46")
    assert.equal(stationIdOf("BikePoints_999999"), "999999")
  })

  it("skips Lyft for a dock the website does not list", async () => {
    const up = upstream()
    const [dock] = await getDockEBikes(ids(99999), {
      fetchImpl: up.fetchImpl,
      now: 0,
    })
    assert.equal(dock?.source, "counts")
    assert.equal(up.lyftCalls().length, 0)
  })

  it("skips Lyft for a dock the website says has no e-bikes", async () => {
    const empty = withStations(
      stationsOf(supply).map((s) =>
        s.stationId === "46" ? { ...s, ebikesAvailable: 0, ebikes: [] } : s
      )
    )
    const up = upstream({ supply: empty })
    const [dock] = await getDockEBikes(ids(46), {
      fetchImpl: up.fetchImpl,
      now: 0,
    })
    assert.equal(dock?.source, "website")
    assert.deepEqual(dock?.eBikes, [])
    assert.equal(up.lyftCalls().length, 0)
  })

  it("skips Lyft when the website cannot be read", async () => {
    const up = upstream({ website: () => new Response("", { status: 500 }) })
    await getDockEBikes(ids(6, 14, 46), { fetchImpl: up.fetchImpl, now: 0 })
    assert.equal(up.lyftCalls().length, 0)
  })

  it("holds a global ceiling per instance, then falls back to website", async () => {
    const many = withStations(
      Array.from({ length: 50 }, (_, i) => ({
        ...stationsOf(supply)[0]!,
        stationId: String(i + 1),
      }))
    )
    const up = upstream({ supply: many })
    const docks = await getDockEBikes(
      ids(...Array.from({ length: 50 }, (_, i) => i + 1)),
      { fetchImpl: up.fetchImpl, now: 0 }
    )
    assert.equal(up.lyftCalls().length, LYFT_MAX_CALLS_PER_MINUTE)
    assert.equal(
      docks.filter((d) => d.source === "lyft").length,
      LYFT_MAX_CALLS_PER_MINUTE
    )
    assert.equal(
      docks.filter((d) => d.source === "website").length,
      50 - LYFT_MAX_CALLS_PER_MINUTE
    )

    // A minute later the budget is back.
    const later = await getDockEBikes(ids(1), {
      fetchImpl: up.fetchImpl,
      now: 61_000,
    })
    assert.equal(later[0]?.source, "lyft")
  })
})

describe("back-off after Lyft failures", () => {
  it("pauses one minute after a generic failure", async () => {
    const up = upstream({ lyft: () => new Response("", { status: 500 }) })
    await getDockEBikes(ids(6), { fetchImpl: up.fetchImpl, now: 0 })
    await getDockEBikes(ids(14), { fetchImpl: up.fetchImpl, now: 30_000 })
    assert.equal(up.lyftCalls().length, 1)
    await getDockEBikes(ids(46), { fetchImpl: up.fetchImpl, now: 61_000 })
    assert.equal(up.lyftCalls().length, 2)
  })

  for (const status of [403, 429]) {
    it("pauses fifteen minutes after a " + status, async () => {
      const up = upstream({ lyft: () => new Response("", { status }) })
      await getDockEBikes(ids(6), { fetchImpl: up.fetchImpl, now: 0 })
      await getDockEBikes(ids(14), { fetchImpl: up.fetchImpl, now: 5 * 60_000 })
      await getDockEBikes(ids(46), {
        fetchImpl: up.fetchImpl,
        now: 14 * 60_000,
      })
      assert.equal(up.lyftCalls().length, 1)
      await getDockEBikes(ids(6), {
        fetchImpl: up.fetchImpl,
        now: 15 * 60_000 + 1,
      })
      assert.equal(up.lyftCalls().length, 2)
    })
  }
})

describe("panel that says N e-bikes but lists none", () => {
  const renamed = () => {
    const text = panel("6")
      .toString("latin1")
      .replace(/PolarisEbikeListComponent/g, "PolarisEbikeListWidgetXyz")
    return Buffer.from(text, "latin1")
  }

  it("reads the availability count", () => {
    assert.equal(
      summariseLyftPanel(new Uint8Array(panel("6")))?.eBikesAvailable,
      3
    )
    const summary = summariseLyftPanel(new Uint8Array(renamed()))
    assert.equal(summary?.eBikesAvailable, 3)
    assert.equal(summary?.hasList, false)
    assert.equal(summary?.bikes.length, 0)
  })

  it("falls back to the website instead of reporting no e-bikes", async () => {
    const up = upstream({
      lyft: () => new Response(renamed(), { status: 200 }),
    })
    const [dock] = await getDockEBikes(ids(6), {
      fetchImpl: up.fetchImpl,
      now: 0,
    })
    assert.equal(up.lyftCalls().length, 1)
    assert.equal(dock?.source, "website")
    assert.equal(dock?.eBikes.length, 3)
  })
})

describe("website query and parser", () => {
  it("does not ask for rideableId", () => {
    assert.ok(!String(websiteSupplyRequest().body).includes("rideableId"))
  })

  it("rejects unknown shapes and tolerates missing battery fields", () => {
    assert.equal(parseWebsiteEBikes({ errors: [] }), null)
    const map = parseWebsiteEBikes({
      data: { supply: { stations: [{ stationId: "9", ebikes: [{}] }] } },
    })
    assert.deepEqual(map?.get("9"), {
      eBikes: [
        { id: null, rangeMiles: null, batteryPercent: null, low: false },
      ],
      available: 1,
    })
  })
})
