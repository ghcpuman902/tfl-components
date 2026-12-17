import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { describe, it } from "node:test"
import { createStaticMetadataFetcher } from "@/lib/tfl/observatory/fetch"
import { runObservatoryPass } from "@/lib/tfl/observatory/observe"
import { createMemoryObservatoryRepository } from "@/lib/tfl/observatory/store"
import type {
  ObservatoryObservation,
  RawLine,
  RawStopPoint,
} from "@/lib/tfl/observatory/types"
import {
  sendObservatoryWebhook,
  type ObservatoryWebhookPayload,
} from "@/lib/tfl/observatory/webhook"

const ENV = {
  OBSERVATORY_WEBHOOK_URL: "https://hooks.example.test/observatory",
  OBSERVATORY_WEBHOOK_SECRET: "test-secret",
}

const lines: RawLine[] = [
  { id: "district", name: "District", modeName: "tube" },
  { id: "victoria", name: "Victoria", modeName: "tube" },
]

const stopsFor = (
  lineId: string,
  extras: RawStopPoint[] = []
): RawStopPoint[] => [
  ...Array.from({ length: 12 }, (_, index) => ({
    id: lineId + "-stop-" + index,
    commonName: lineId + " stop " + index,
  })),
  ...extras,
]

const route = (lineId: string, direction: string, ids: string[]) => ({
  lineId,
  direction,
  orderedLineRoutes: [{ name: "Main", naptanIds: ids }],
})

const routesFor = (lineId: string) => {
  const ids = Array.from(
    { length: 12 },
    (_, index) => lineId + "-stop-" + index
  )
  return {
    [lineId + ":inbound"]: route(lineId, "inbound", ids),
    [lineId + ":outbound"]: route(lineId, "outbound", [...ids].reverse()),
  }
}

const fetcher = (overrides?: {
  stops?: Record<string, RawStopPoint[]>
  census?: Partial<Record<"bus-lines" | "bus-points" | "bike-points", number>>
}) =>
  createStaticMetadataFetcher({
    lines,
    stops: overrides?.stops ?? {
      district: stopsFor("district"),
      victoria: stopsFor("victoria"),
    },
    routes: { ...routesFor("district"), ...routesFor("victoria") },
    census: overrides?.census,
  })

let day = 0

/** A baseline pass, then a second pass with the given fetcher; returns the second observation. */
const observe = async (
  second: ReturnType<typeof fetcher>,
  notify?: (events: unknown[]) => Promise<void>
): Promise<{
  baseline: ObservatoryObservation
  observation: ObservatoryObservation
}> => {
  day += 2
  const store = createMemoryObservatoryRepository()
  const seen: ObservatoryObservation[] = []
  const onObserved = async (observation: ObservatoryObservation) => {
    seen.push(observation)
  }
  const start = Date.parse("2026-08-01T04:15:00.000Z") + day * 86_400_000
  await runObservatoryPass({
    fetcher: fetcher(),
    store,
    nowMs: start,
    onObserved,
  })
  await runObservatoryPass({
    fetcher: second,
    store,
    nowMs: start + 86_400_000,
    onObserved,
    notify,
  })
  return { baseline: seen[0]!, observation: seen[1]! }
}

type Call = { url: string; init: RequestInit }

const mockFetch = (responses: (number | "throw" | "hang")[]) => {
  const calls: Call[] = []
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    const next = responses[Math.min(calls.length - 1, responses.length - 1)]
    if (next === "throw") throw new TypeError("network down")
    if (next === "hang") {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(init.signal?.reason)
        )
      })
    }
    return new Response(null, { status: next })
  }) as typeof fetch
  return { calls, impl }
}

const payloadOf = (call: Call): ObservatoryWebhookPayload =>
  JSON.parse(String(call.init.body)) as ObservatoryWebhookPayload

const quiet = async <T>(run: () => Promise<T>): Promise<T> => {
  const warn = console.warn
  console.warn = () => {}
  try {
    return await run()
  } finally {
    console.warn = warn
  }
}

describe("observatory webhook", () => {
  it("skips silently when either env var is unset or empty", async () => {
    const { observation } = await observe(
      fetcher({ census: { "bus-points": 32_555 } })
    )
    for (const env of [
      {},
      { OBSERVATORY_WEBHOOK_URL: ENV.OBSERVATORY_WEBHOOK_URL },
      { OBSERVATORY_WEBHOOK_SECRET: ENV.OBSERVATORY_WEBHOOK_SECRET },
      { OBSERVATORY_WEBHOOK_URL: "", OBSERVATORY_WEBHOOK_SECRET: "x" },
    ]) {
      const { calls, impl } = mockFetch([200])
      assert.equal(
        await sendObservatoryWebhook(observation, { env, fetchImpl: impl }),
        "unconfigured"
      )
      assert.equal(calls.length, 0)
    }
  })

  it("sends nothing for a baseline run or a run with no diffs", async () => {
    const { baseline, observation } = await observe(fetcher())
    for (const item of [baseline, observation]) {
      const { calls, impl } = mockFetch([200])
      assert.equal(
        await sendObservatoryWebhook(item, { env: ENV, fetchImpl: impl }),
        "no-diff"
      )
      assert.equal(calls.length, 0)
    }
  })

  it("sends a below-threshold count shift with alerted false", async () => {
    const { observation } = await observe(
      fetcher({ census: { "bus-points": 32_555 } })
    )
    const { calls, impl } = mockFetch([200])
    assert.equal(
      await sendObservatoryWebhook(observation, { env: ENV, fetchImpl: impl }),
      "sent"
    )
    const payload = payloadOf(calls[0]!)
    assert.equal(payload.event, "observatory.change")
    assert.equal(payload.alerted, false)
    assert.deepEqual(
      payload.items.map((item) => item.subjectId),
      ["census:bus-points"]
    )
    const item = payload.items[0]!
    assert.equal(item.kind, "census")
    assert.equal(item.alerted, false)
    assert.deepEqual(item.count, { before: 32_554, after: 32_555 })
    assert.deepEqual(item.changes[0], {
      type: "count-changed",
      id: "bus-points",
      name: "Bus stops",
      before: 32_554,
      after: 32_555,
    })
  })

  it("sends a confirmed stop change with ids, names, line and alerted true, signed", async () => {
    const extras: RawStopPoint[] = [
      { id: "district-new-1", commonName: "New Halt" },
      { id: "district-new-2", commonName: "Newer Halt" },
    ]
    const renamed = stopsFor("district", extras).map((stop) =>
      stop.id === "district-stop-3"
        ? { ...stop, commonName: "Renamed Halt" }
        : stop
    )
    const { observation } = await observe(
      fetcher({ stops: { district: renamed, victoria: stopsFor("victoria") } })
    )
    const { calls, impl } = mockFetch([200])
    assert.equal(
      await sendObservatoryWebhook(observation, { env: ENV, fetchImpl: impl }),
      "sent"
    )
    const call = calls[0]!
    const body = String(call.init.body)
    const headers = call.init.headers as Record<string, string>
    assert.equal(call.url, ENV.OBSERVATORY_WEBHOOK_URL)
    assert.equal(call.init.method, "POST")
    assert.equal(
      headers["x-hub-signature-256"],
      "sha256=" +
        createHmac("sha256", ENV.OBSERVATORY_WEBHOOK_SECRET)
          .update(body)
          .digest("hex")
    )
    assert.ok(!JSON.stringify(headers).includes(ENV.OBSERVATORY_WEBHOOK_SECRET))
    const payload = payloadOf(call)
    assert.equal(headers["idempotency-key"], payload.observationId)
    assert.equal(payload.alerted, true)
    assert.match(payload.observatoryUrl, /\/observatory$/)
    const item = payload.items.find(
      (entry) => entry.subjectId === "stops:district"
    )!
    assert.equal(item.kind, "stop-points")
    assert.equal(item.state, "changed")
    assert.equal(item.confirmed, true)
    assert.equal(item.alerted, true)
    assert.equal(item.line, "district")
    assert.equal(item.mode, "tube")
    assert.deepEqual(item.added, ["New Halt", "Newer Halt"])
    assert.deepEqual(item.removed, [])
    assert.deepEqual(item.ids, [
      "district-new-1",
      "district-new-2",
      "district-stop-3",
    ])
    assert.deepEqual(item.count, { before: 12, after: 14 })
    assert.ok(
      item.changes.some(
        (change) =>
          change.type === "renamed" &&
          change.id === "district-stop-3" &&
          change.before === "district stop 3" &&
          change.after === "Renamed Halt"
      )
    )
  })

  it("sends a TfL response problem", async () => {
    const { observation } = await observe(
      fetcher({ stops: { district: stopsFor("district"), victoria: [] } })
    )
    const { calls, impl } = mockFetch([200])
    assert.equal(
      await sendObservatoryWebhook(observation, { env: ENV, fetchImpl: impl }),
      "sent"
    )
    const item = payloadOf(calls[0]!).items.find(
      (entry) => entry.subjectId === "stops:victoria"
    )!
    assert.equal(item.state, "unavailable")
    assert.equal(item.alerted, true)
    assert.equal(item.line, "victoria")
  })

  it("retries once on a 5xx or network error and never on a 4xx", async () => {
    const shift = (n: number) => fetcher({ census: { "bike-points": 798 + n } })
    const cases: [(number | "throw")[], string, number][] = [
      [[503, 200], "sent", 2],
      [["throw", 200], "sent", 2],
      [[400], "failed", 1],
      [[500, 502], "failed", 2],
      [["throw", "throw"], "failed", 2],
    ]
    let n = 0
    for (const [responses, outcome, count] of cases) {
      n += 1
      const { observation } = await observe(shift(n))
      const { calls, impl } = mockFetch(responses)
      const result = await quiet(() =>
        sendObservatoryWebhook(observation, {
          env: ENV,
          fetchImpl: impl,
          retryDelayMs: 0,
        })
      )
      assert.equal(result, outcome)
      assert.equal(calls.length, count)
    }
  })

  it("gives up after a timeout without throwing", async () => {
    const { observation } = await observe(
      fetcher({ census: { "bike-points": 790 } })
    )
    const { calls, impl } = mockFetch(["hang"])
    const result = await quiet(() =>
      sendObservatoryWebhook(observation, {
        env: ENV,
        fetchImpl: impl,
        timeoutMs: 20,
        retryDelayMs: 0,
      })
    )
    assert.equal(result, "failed")
    assert.equal(calls.length, 2)
  })

  it("sends one observation only once", async () => {
    const { observation } = await observe(
      fetcher({ census: { "bus-lines": 642 } })
    )
    const { calls, impl } = mockFetch([200])
    assert.equal(
      await sendObservatoryWebhook(observation, { env: ENV, fetchImpl: impl }),
      "sent"
    )
    assert.equal(
      await sendObservatoryWebhook(observation, { env: ENV, fetchImpl: impl }),
      "duplicate"
    )
    assert.equal(calls.length, 1)
  })

  it("leaves the email alert alone when the webhook hook throws", async () => {
    const store = createMemoryObservatoryRepository()
    const start = Date.parse("2026-09-01T04:15:00.000Z")
    await runObservatoryPass({ fetcher: fetcher(), store, nowMs: start })
    const emailed: unknown[] = []
    const result = await quiet(() =>
      runObservatoryPass({
        fetcher: fetcher({
          stops: { district: stopsFor("district"), victoria: [] },
        }),
        store,
        nowMs: start + 86_400_000,
        notify: async (events) => {
          emailed.push(...events)
        },
        onObserved: async () => {
          throw new Error("hook failed")
        },
      })
    )
    assert.equal(result.ran, true)
    assert.equal(emailed.length, result.notableEvents.length)
    assert.ok(emailed.length > 0)
  })
  it("sends an unconfirmed (suspect) stop diff with alerted false", async () => {
    const base = fetcher()
    let reads = 0
    const flaky = {
      ...base,
      getStopPoints: async (lineId: string) => {
        if (lineId !== "district") return base.getStopPoints(lineId)
        reads += 1
        return stopsFor("district", [
          { id: "district-blip-" + reads, commonName: "Blip Halt " + reads },
        ])
      },
    }
    const { observation } = await observe(flaky as ReturnType<typeof fetcher>)
    const { calls, impl } = mockFetch([200])
    const outcome = await sendObservatoryWebhook(observation, {
      env: ENV,
      fetchImpl: impl,
    })
    const item = calls[0]
      ? payloadOf(calls[0]).items.find(
          (entry) => entry.subjectId === "stops:district"
        )
      : undefined
    assert.equal(outcome, "sent")
    assert.equal(item?.state, "suspect")
    assert.equal(item?.confirmed, false)
    assert.equal(item?.alerted, false)
    assert.deepEqual(item?.added, ["Blip Halt 2"])
    assert.deepEqual(item?.ids, ["district-blip-2"])
  })
})
