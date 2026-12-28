import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { BODS_DESCRIPTOR } from "tfl-ts/providers"
import { SourceNotice } from "@/components/tfl/source-notice"
import {
  TFL_API_PORTAL_PRODUCT_URL,
  TFL_API_PORTAL_SIGNUP_URL,
} from "@/lib/tfl/api-portal"
import {
  buildSourceNoticeLines,
  normalizeSourceIssue,
  safeHref,
} from "@/lib/tfl/source-notice"

const BODS = {
  kind: "api-key",
  envVars: ["BODS_API_KEY"],
  configKeys: ["apiKey"],
  free: true,
  signupUrl: "https://www.bus-data.dft.gov.uk/",
  docsUrl: "https://data.bus-data.dft.gov.uk/guidance/",
  summary: "Register for a free BODS API key.",
}

const NROD = {
  kind: "username-password",
  envVars: ["NROD_USERNAME", "NROD_PASSWORD"],
  configKeys: ["username", "password"],
  free: true,
  signupUrl: "https://publicdatafeeds.networkrail.co.uk/",
  docsUrl: "https://wiki.openraildata.com/",
  summary: "a free Network Rail Open Data account",
}

const NOW = 1_800_000_000_000

const SAMPLES = {
  "missing-credentials": {
    type: "missing-credentials",
    providerId: "bods",
    name: "Bus GPS",
    credentials: BODS,
    affects: ["vehicle-positions"],
  },
  "invalid-credentials": {
    type: "invalid-credentials",
    providerId: "bods",
    name: "Bus GPS",
    credentials: BODS,
  },
  "unsupported-runtime": {
    type: "unsupported-runtime",
    providerId: "nrod",
    name: "Train movements",
    needs: "relay",
  },
  "relay-unreachable": {
    type: "relay-unreachable",
    providerId: "nrod",
    name: "Train movements",
    since: NOW - 4 * 60_000,
  },
  stale: { type: "stale", providerId: "bods", name: "Bus GPS", ageMs: 150_000 },
} as const

const render = (
  issues: readonly unknown[],
  audience: "developer" | "visitor" = "developer"
) =>
  renderToStaticMarkup(
    createElement(SourceNotice, { issues, audience, now: NOW })
  )

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim()

const line = (issue: unknown, now: number | undefined = NOW) =>
  buildSourceNoticeLines([issue], "developer", now)[0]!

const missing = (providerId: string, credentials: object, name = "Feed") => ({
  type: "missing-credentials",
  providerId,
  name,
  credentials: { ...BODS, ...credentials },
})

describe("SourceNotice developer copy", () => {
  it("explains each issue type with fixed copy", () => {
    assert.deepEqual(
      Object.values(SAMPLES).map((issue) => line(issue).headline),
      [
        "Bus GPS is off. Needs a free BODS API key.",
        "Bus GPS rejected the key.",
        "Train movements need a relay.",
        "Train movements are behind by 4 min.",
        "Bus GPS is behind by 3 min.",
      ]
    )
    assert.equal(line(SAMPLES.stale).detail, "Arrivals still come from TfL.")
  })

  it("gives BODS setup copy and both links", () => {
    const html = render([SAMPLES["missing-credentials"]])
    assert.match(
      text(html),
      /Set BODS_API_KEY, or pass providers: \[new BodsProvider\(\{ apiKey \}\)\] to tfl-ts\./
    )
    assert.deepEqual(
      line(SAMPLES["missing-credentials"]).links.map((l) => [l.label, l.href]),
      [
        ["Get a key", BODS.signupUrl],
        ["Docs", BODS.docsUrl],
      ]
    )
    assert.deepEqual(
      line(SAMPLES["invalid-credentials"]).links.map((l) => [l.label, l.href]),
      [["Check it", BODS.docsUrl]]
    )
  })

  it("uses account wording and both login env vars for Network Rail", () => {
    const issue = {
      type: "missing-credentials",
      providerId: "nrod",
      name: "Train movements",
      credentials: { ...NROD, envVars: undefined },
    }
    const result = line(issue)
    assert.equal(
      result.headline,
      "Train movements are off. They need a free Network Rail Open Data account."
    )
    assert.equal(
      result.hint,
      "Set `NROD_USERNAME` and `NROD_PASSWORD`, or configure the provider instance (`username` and `password`) and register it in `providers`."
    )
    assert.equal(result.links[0]!.label, "Get an account")
  })

  it("words other credentials by their kind", () => {
    const feed = { kind: "url", envVars: [], configKeys: [] }
    const result = line(missing("feed", feed))
    assert.equal(result.headline, "Feed is off. Needs a feed URL.")
    assert.equal(result.hint, "Add the feed URL to the server config.")
    assert.equal(result.links[0]!.label, "Get the feed URL")
    const invalid = line({
      ...missing("feed", feed),
      type: "invalid-credentials",
    })
    assert.equal(invalid.headline, "Feed rejected the URL.")
    assert.equal(invalid.links[0]!.label, "Check the feed URL")
    assert.equal(
      line(missing("other", { free: false })).headline,
      "Feed is off. Needs an API key."
    )
  })

  it("gives fixed runtime hints and ignores relayHint", () => {
    const relay = line({
      ...SAMPLES["unsupported-runtime"],
      relayHint: "Use wss://user:pass@relay.example",
    })
    assert.equal(
      relay.hint,
      "Connect the provider through a relay on your server."
    )
    const node = line({
      ...SAMPLES["unsupported-runtime"],
      name: "Bus GPS",
      needs: "node",
      relayHint: "Custom hint",
    })
    assert.equal(node.headline, "Bus GPS needs a Node server.")
    assert.equal(node.hint, "Run it on a Node server.")
  })

  it("covers rate limits, coverage and outages", () => {
    const base = { providerId: "nrod", name: "Train movements" }
    assert.equal(
      line({ ...base, type: "rate-limited" }).headline,
      "Train movements are rate-limited."
    )
    assert.equal(
      line({ ...base, type: "no-coverage", mode: "national-rail" }).headline,
      "Train movements aren't available right now for National Rail."
    )
    assert.equal(
      line({ ...base, type: "no-coverage" }).headline,
      "Train movements aren't available right now."
    )
    assert.equal(
      line({ type: "unavailable", providerId: "bods", name: "Bus GPS" })
        .headline,
      "Bus GPS isn't available right now."
    )
  })

  it("drops the arrivals reassurance when TfL itself is failing", () => {
    const tfl = { type: "unavailable", providerId: "tfl-unified", name: "TfL" }
    for (const issues of [
      [tfl, SAMPLES.stale],
      [SAMPLES.stale, tfl],
    ]) {
      assert.doesNotMatch(text(render(issues)), /Arrivals still come from TfL/)
    }
  })
})

describe("SourceNotice unknown ages", () => {
  it("says behind with no duration when the age is unknown", () => {
    for (const ageMs of [undefined, Number.NaN, -1, Infinity, "150000"]) {
      assert.equal(
        line({ ...SAMPLES.stale, ageMs }).headline,
        "Bus GPS is behind."
      )
    }
    for (const since of [undefined, Number.NaN, "yesterday", -5, NOW + 1]) {
      assert.equal(
        line({ ...SAMPLES["relay-unreachable"], since }).headline,
        "Train movements are behind."
      )
    }
    assert.equal(
      buildSourceNoticeLines([SAMPLES["relay-unreachable"]], "developer")[0]!
        .headline,
      "Train movements are behind."
    )
  })
})

describe("SourceNotice visitor copy", () => {
  it("shows one calm line with no setup copy or links", () => {
    for (const issue of Object.values(SAMPLES)) {
      const html = render([issue], "visitor")
      assert.match(text(html), /available right now\.$/)
      assert.doesNotMatch(html, /<a |<code>|BODS_API_KEY|providers:/)
    }
    const all = buildSourceNoticeLines(Object.values(SAMPLES), "visitor", NOW)
    assert.equal(all.length, 1)
    assert.equal(
      all[0]!.headline,
      "Live bus positions aren't available right now."
    )
  })

  it("stays generic for non-bus or unknown coverage", () => {
    for (const mode of ["tube", undefined]) {
      const issues = [
        SAMPLES.stale,
        { type: "no-coverage", providerId: "bods", mode },
      ]
      assert.equal(
        text(render(issues, "visitor")),
        "Some live data isn't available right now."
      )
    }
  })
})

describe("SourceNotice behaviour", () => {
  it("is a status region that stays mounted while empty", () => {
    const html = render([SAMPLES.stale])
    assert.match(html, /role="status"/)
    assert.doesNotMatch(html, /role="(dialog|alertdialog|alert)"|tabindex/i)
    const empty =
      '<div role="status" data-slot="source-notice-empty" class="sr-only"></div>'
    assert.equal(render([]), empty)
    assert.equal(
      renderToStaticMarkup(createElement(SourceNotice, { issues: undefined })),
      empty
    )
    assert.equal(
      render([
        null,
        "stale",
        { type: "mystery", providerId: "bods" },
        { type: "stale" },
        { type: "missing-credentials", providerId: "bods" },
        { type: "no-coverage", providerId: "bods", mode: "spaceship" },
      ]),
      empty
    )
  })

  it("accepts the tfl-ts kind shape", () => {
    const issue = {
      kind: "missing-credentials",
      providerId: BODS_DESCRIPTOR.id,
      name: BODS_DESCRIPTOR.name,
      credentials: BODS_DESCRIPTOR.credentials,
    }
    assert.equal(normalizeSourceIssue(issue)?.type, "missing-credentials")
    const result = line(issue)
    assert.equal(
      result.headline,
      "Bus Open Data Service is off. Needs a free BODS API key."
    )
    assert.match(result.hint!, /^Set `BODS_API_KEY`/)
    assert.equal(result.links.length, 2)
  })

  it("collapses repeats but keeps separate coverage modes", () => {
    const coverage = (mode: string) => ({
      type: "no-coverage",
      providerId: "bods",
      mode,
    })
    const lines = buildSourceNoticeLines(
      [SAMPLES.stale, SAMPLES.stale, coverage("bus"), coverage("tube")],
      "developer",
      NOW
    )
    assert.equal(lines.length, 3)
    assert.equal(new Set(lines.map((l) => l.key)).size, 3)
  })

  it("handles provider ids named after Object.prototype members", () => {
    for (const providerId of ["constructor", "__proto__", "toString"]) {
      const html = render([
        { type: "missing-credentials", providerId, credentials: BODS },
      ])
      assert.match(html, /role="status"/)
      assert.doesNotMatch(html, /function|native code/)
    }
  })
})

describe("SourceNotice accepted values", () => {
  const SECRET = "0123456789abcdef0123456789abcdef"

  it("shows plain source names and falls back otherwise", () => {
    const named = (name: string) =>
      line({ type: "rate-limited", providerId: "custom", name }).headline
    assert.equal(
      named("Live bus positions"),
      "Live bus positions are rate-limited."
    )
    assert.equal(named("tfl-unified"), "tfl-unified is rate-limited.")
    for (const name of [
      "",
      SECRET,
      `Bus GPS ${SECRET}`,
      "key=abc",
      "user:pass@host",
      "a".repeat(17),
      "Bus GPS ".repeat(6).trim(),
      "Bus  GPS",
      "Bus GPS\n",
      "Bus `GPS`",
    ]) {
      assert.equal(named(name), "This source is rate-limited.", name)
    }
  })

  it("shows only strict env var names", () => {
    const hint = (envVars: string[]) =>
      line(missing("custom", { envVars, configKeys: [] })).hint
    assert.equal(
      hint(["FEED_URL", "FEED_URL"]),
      "Set `FEED_URL`, or pass the key in the provider config."
    )
    for (const env of [
      "feed_url",
      "FEED_URL=abc",
      "FEEDURL",
      SECRET.toUpperCase(),
      `A_${SECRET.toUpperCase()}`,
      "FEED__URL",
      "FEED_URL\n",
      "AAAAAAAAAAAA_BBBBBBBBBBBB_CCCCCCCCCCCC_DDDDDDDDDDDD",
    ]) {
      assert.equal(hint([env]), "Add the key to the server config.", env)
    }
    assert.equal(
      hint(["A_B", "C_D", "E_F", "G_H", "I_J"])!.includes("I_J"),
      false
    )
  })

  it("shows only known config keys", () => {
    assert.equal(
      line(missing("custom", { envVars: [], configKeys: ["apiKey", SECRET] }))
        .hint,
      "Configure the provider instance (`apiKey`) and register it in `providers`."
    )
  })

  it("links only to known URLs and paths, matched exactly", () => {
    assert.deepEqual(safeHref(BODS.signupUrl), {
      href: BODS.signupUrl,
      external: true,
    })
    assert.deepEqual(safeHref("/docs/live-bus-vehicles"), {
      href: "/docs/live-bus-vehicles",
      external: false,
    })
    for (const href of [
      "https://example.com/",
      "http://www.bus-data.dft.gov.uk/",
      `${BODS.signupUrl}?key=${SECRET}`,
      `${BODS.signupUrl}#${SECRET}`,
      `${BODS.signupUrl}${SECRET}`,
      "https://user:pass@www.bus-data.dft.gov.uk/",
      "https://www.bus-data.dft.gov.uk.evil.example/",
      "javascript:alert(1)",
      "//evil.example",
      "/docs/../live-bus-vehicles",
      "/docs/live-bus-vehicles?x=1",
      undefined,
    ]) {
      assert.equal(safeHref(href), null, String(href))
    }
    const invalid = line({
      ...SAMPLES["invalid-credentials"],
      credentials: { ...BODS, docsUrl: "https://example.com/" },
    })
    assert.equal(invalid.links[0]!.href, BODS.signupUrl)
  })

  it("keeps the signup links this site uses, including the product fragment", () => {
    const bodsSignup = "https://data.bus-data.dft.gov.uk/account/signup/"
    for (const href of [
      bodsSignup,
      TFL_API_PORTAL_SIGNUP_URL,
      TFL_API_PORTAL_PRODUCT_URL,
    ]) {
      assert.deepEqual(safeHref(href), { href, external: true }, href)
    }
    assert.equal(
      TFL_API_PORTAL_PRODUCT_URL,
      "https://api-portal.tfl.gov.uk/product#product=2357355709892"
    )
    for (const href of [
      bodsSignup,
      TFL_API_PORTAL_SIGNUP_URL,
      TFL_API_PORTAL_PRODUCT_URL,
    ]) {
      const html = render([
        missing("custom", { signupUrl: href, docsUrl: "https://example.com/" }),
      ])
      assert.ok(
        html.includes(`href="${href}"`),
        `missing link ${href} in ${html}`
      )
      assert.match(text(html), /Get a key/)
    }
    const invalid = line({
      type: "invalid-credentials",
      providerId: "tfl-unified",
      name: "TfL",
      credentials: {
        ...BODS,
        signupUrl: TFL_API_PORTAL_PRODUCT_URL,
        docsUrl: "https://example.com/",
      },
    })
    assert.equal(invalid.links[0]!.href, TFL_API_PORTAL_PRODUCT_URL)
    for (const href of [
      `${TFL_API_PORTAL_PRODUCT_URL}&key=${SECRET}`,
      "https://api-portal.tfl.gov.uk/product#product=1",
      `${TFL_API_PORTAL_SIGNUP_URL}/`,
      `${bodsSignup}?key=${SECRET}`,
    ]) {
      assert.equal(safeHref(href), null, href)
    }
  })

  it("never echoes summaries, provider ids or extra fields", () => {
    for (const audience of ["developer", "visitor"] as const) {
      for (const issue of Object.values(SAMPLES)) {
        const html = render(
          [
            {
              ...issue,
              providerId: SECRET,
              apiKey: SECRET,
              relayHint: SECRET,
              credentials: { ...BODS, summary: SECRET },
            },
          ],
          audience
        )
        assert.doesNotMatch(html, new RegExp(SECRET))
      }
    }
  })
})
