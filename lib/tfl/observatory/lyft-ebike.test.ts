import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, it } from "node:test"
import {
  buildLyftEbikeWebhookPayload,
  isLyftEbikeWatchEnabled,
  runLyftEbikeWatch,
  sendLyftEbikeWebhook,
  summariseLyftPanel,
  type LyftEbikeWebhookPayload,
} from "@/lib/tfl/observatory/lyft-ebike"

const DIR = path.join(process.cwd(), "lib/tfl/observatory/fixtures/lyft-ebike")
const panel = (id: string) =>
  new Uint8Array(readFileSync(path.join(DIR, "lyft-panel-" + id + ".bin")))
const supply = JSON.parse(
  readFileSync(path.join(DIR, "website-supply.json"), "utf8")
)
const ENV = {
  OBSERVATORY_WEBHOOK_URL: "https://hooks.example.test/observatory",
  OBSERVATORY_WEBHOOK_SECRET: "test-secret",
}
const NOW = new Date("2026-12-17T12:40:00.000Z")

type Call = { url: string; init: RequestInit }

const upstream = (
  overrides: {
    lyft?: (id: string) => Response
    website?: () => Response
  } = {}
) => {
  const calls: Call[] = []
  const fetchImpl = (async (
    input: string | URL | Request,
    init: RequestInit = {}
  ) => {
    const url = String(input)
    calls.push({ url, init })
    if (url.includes("lyftbikes")) {
      const id = JSON.parse(String(init.body)).device_id as string
      return overrides.lyft
        ? overrides.lyft(id)
        : new Response(Buffer.from(panel(id)), { status: 200 })
    }
    if (url.includes("santandercycles"))
      return overrides.website ? overrides.website() : Response.json(supply)
    throw new Error("unexpected " + url)
  }) as typeof fetch
  return { calls, fetchImpl }
}

const hook = (status = 200) => {
  const calls: Call[] = []
  const fetchImpl = (async (
    input: string | URL | Request,
    init: RequestInit = {}
  ) => {
    calls.push({ url: String(input), init })
    return new Response(null, { status })
  }) as typeof fetch
  return { calls, fetchImpl }
}

describe("summariseLyftPanel", () => {
  it("reads bike numbers and ranges from a saved anonymous panel", () => {
    const summary = summariseLyftPanel(panel("6"))
    assert.equal(summary?.name, "Broadcasting House, Marylebone")
    assert.deepEqual(
      summary?.bikes.map((b) => b.id),
      ["62891", "60200", "62733"]
    )
    assert.ok(summary?.bikes.every((b) => typeof b.rangeMiles === "number"))
    assert.equal(summary?.hasLabels, true)
  })

  it("returns null for bytes that are not a panel", () => {
    assert.equal(summariseLyftPanel(new Uint8Array([0xff, 0xff])), null)
    assert.equal(summariseLyftPanel(new TextEncoder().encode("<html>")), null)
  })
})

describe("runLyftEbikeWatch", () => {
  it("is ok and silent when three healthy docks agree with the website", async () => {
    const up = upstream()
    const result = await runLyftEbikeWatch({
      fetchImpl: up.fetchImpl,
      now: NOW,
    })
    assert.equal(result.state, "ok")
    assert.deepEqual(result.problems, [])
    assert.equal(result.requests, 4)
    assert.equal(up.calls.filter((c) => c.url.includes("lyftbikes")).length, 3)
    const websiteCall = up.calls.find((c) => c.url.includes("santandercycles"))
    assert.ok(String(websiteCall?.init.body).includes("rideableId"))
    for (const call of up.calls) {
      const headers = Object.keys(call.init.headers as Record<string, string>)
      assert.ok(!headers.some((h) => /auth|session|cookie/i.test(h)))
    }
    const webhook = hook()
    assert.equal(
      await sendLyftEbikeWebhook(result, {
        env: ENV,
        fetchImpl: webhook.fetchImpl,
      }),
      "ok"
    )
    assert.equal(webhook.calls.length, 0)
  })

  it("reports broken when Lyft blocks or its panel no longer parses", async () => {
    const blocked = await runLyftEbikeWatch({
      fetchImpl: upstream({ lyft: () => new Response("", { status: 403 }) })
        .fetchImpl,
      now: NOW,
    })
    assert.equal(blocked.state, "broken")
    assert.deepEqual(
      new Set(blocked.problems.map((p) => p.code)),
      new Set(["lyft-http"])
    )

    const garbled = await runLyftEbikeWatch({
      fetchImpl: upstream({
        lyft: (id) => {
          const text = Buffer.from(panel(id))
            .toString("latin1")
            .replace(/Est\. Range/g, "Est. Rnage")
          return new Response(Buffer.from(text, "latin1"), { status: 200 })
        },
      }).fetchImpl,
      now: NOW,
    })
    assert.equal(garbled.state, "broken")
    assert.ok(garbled.problems.every((p) => p.code === "lyft-parse"))
  })

  it("reports degraded on a count mismatch and changed when website ids appear", async () => {
    const drifted = structuredClone(supply)
    const six = drifted.data.supply.stations.find(
      (s: { stationId: string }) => s.stationId === "6"
    )
    six.ebikesAvailable = 9
    const fourteen = drifted.data.supply.stations.find(
      (s: { stationId: string }) => s.stationId === "14"
    )
    fourteen.ebikes[0].rideableName = "60409"
    const result = await runLyftEbikeWatch({
      fetchImpl: upstream({ website: () => Response.json(drifted) }).fetchImpl,
      now: NOW,
    })
    assert.equal(result.state, "degraded")
    assert.deepEqual(
      result.problems.map((p) => p.code + ":" + p.stationId).sort(),
      ["count-mismatch:6", "website-ids-appeared:14"]
    )
  })

  it("never throws when every upstream fails", async () => {
    const result = await runLyftEbikeWatch({
      fetchImpl: (async () => {
        throw new TypeError("down")
      }) as typeof fetch,
      now: NOW,
    })
    assert.equal(result.state, "broken")
    assert.equal(result.docks.length, 3)
  })
})

describe("schedule and kill switch", () => {
  it("runs every 6 hours, not more often", () => {
    const config = JSON.parse(
      readFileSync(path.join(process.cwd(), "vercel.json"), "utf8")
    ) as {
      crons: { path: string; schedule: string }[]
    }
    const cron = config.crons.find((c) => c.path === "/api/cron/lyft-ebike")
    assert.equal(cron?.schedule, "40 */6 * * *")
  })

  it("can be turned off with LYFT_EBIKE_DISABLED", () => {
    assert.equal(isLyftEbikeWatchEnabled({}), true)
    assert.equal(isLyftEbikeWatchEnabled({ LYFT_EBIKE_DISABLED: "1" }), false)
  })

  it("sends the same observation once per 6-hour slot", async () => {
    const failing = upstream({ lyft: () => new Response("", { status: 500 }) })
    const at = async (iso: string) =>
      buildLyftEbikeWebhookPayload(
        await runLyftEbikeWatch({
          fetchImpl: failing.fetchImpl,
          now: new Date(iso),
        })
      )?.observationId
    const early = await at("2026-12-17T06:40:00.000Z")
    const sameSlot = await at("2026-12-17T11:59:00.000Z")
    const nextSlot = await at("2026-12-17T12:40:00.000Z")
    assert.equal(early, sameSlot)
    assert.notEqual(early, nextSlot)
  })
})

describe("sendLyftEbikeWebhook", () => {
  it("posts a signed lyft-ebike item once per observation", async () => {
    const result = await runLyftEbikeWatch({
      fetchImpl: upstream({ lyft: () => new Response("", { status: 500 }) })
        .fetchImpl,
      now: NOW,
    })
    const webhook = hook()
    assert.equal(
      await sendLyftEbikeWebhook(result, {
        env: ENV,
        fetchImpl: webhook.fetchImpl,
      }),
      "sent"
    )
    assert.equal(
      await sendLyftEbikeWebhook(result, {
        env: ENV,
        fetchImpl: webhook.fetchImpl,
      }),
      "duplicate"
    )
    assert.equal(webhook.calls.length, 1)
    const call = webhook.calls[0]
    assert.ok(call)
    const { url, init } = call
    assert.equal(url, ENV.OBSERVATORY_WEBHOOK_URL)
    const body = String(init.body)
    const headers = init.headers as Record<string, string>
    assert.equal(
      headers["x-hub-signature-256"],
      "sha256=" +
        createHmac("sha256", ENV.OBSERVATORY_WEBHOOK_SECRET)
          .update(body)
          .digest("hex")
    )
    const payload = JSON.parse(body) as LyftEbikeWebhookPayload
    assert.equal(headers["idempotency-key"], payload.observationId)
    assert.equal(payload.items[0]?.kind, "lyft-ebike")
    assert.equal(payload.items[0]?.state, "broken")
    assert.ok(!body.includes("test-secret"))
  })

  it("skips when unconfigured and retries once on a 5xx", async () => {
    const result = await runLyftEbikeWatch({
      fetchImpl: upstream({ website: () => new Response("", { status: 502 }) })
        .fetchImpl,
      now: new Date("2026-12-17T18:40:00.000Z"),
    })
    assert.equal(
      await sendLyftEbikeWebhook(result, { env: {} }),
      "unconfigured"
    )
    const failing = hook(503)
    assert.equal(
      await sendLyftEbikeWebhook(result, {
        env: ENV,
        fetchImpl: failing.fetchImpl,
        retryDelayMs: 0,
      }),
      "failed"
    )
    assert.equal(failing.calls.length, 2)
  })

  it("builds nothing for an ok result", () => {
    assert.equal(
      buildLyftEbikeWebhookPayload({
        state: "ok",
        observedAt: NOW.toISOString(),
        problems: [],
        docks: [],
        requests: 4,
      }),
      null
    )
  })
})
