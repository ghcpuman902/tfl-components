import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { describe, it } from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { SourceNotice } from "@/components/tfl/source-notice"
import {
  normalizeSourceIssue,
  isPluralName,
  buildSourceNoticeLines,
  safeHref,
  scrubSecrets,
  hasCredential,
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
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim()

describe("SourceNotice developer copy", () => {
  it("missing-credentials: off line, signup link, config hint, docs link", () => {
    const html = render([SAMPLES["missing-credentials"]])
    const copy = text(html)
    assert.match(copy, /Bus GPS is off\. Needs a free BODS API key\./)
    assert.match(html, /href="https:\/\/www\.bus-data\.dft\.gov\.uk\/"/)
    assert.match(copy, /Get a key/)
    assert.match(
      copy,
      /Set BODS_API_KEY ?, or pass providers: \[new BodsProvider\(\{ apiKey \}\)\] to tfl-ts\./
    )
    assert.match(
      html,
      /href="https:\/\/data\.bus-data\.dft\.gov\.uk\/guidance\/"/
    )
  })

  it("invalid-credentials: rejected line and a check link", () => {
    const html = render([SAMPLES["invalid-credentials"]])
    assert.match(text(html), /Bus GPS rejected the key\. Check it/)
    assert.match(
      html,
      /href="https:\/\/data\.bus-data\.dft\.gov\.uk\/guidance\/"/
    )
  })

  it("unsupported-runtime: a relay need names the relay, with no invented env var", () => {
    const copy = text(render([SAMPLES["unsupported-runtime"]]))
    assert.match(copy, /Train movements need a relay\./)
    assert.doesNotMatch(copy, /TFL_RELAY_URL/)
  })

  it("unsupported-runtime: a Node need says to run on a Node server", () => {
    const copy = text(
      render([
        {
          ...SAMPLES["unsupported-runtime"],
          providerId: "bods",
          name: "Bus GPS",
          needs: "node",
        },
      ])
    )
    assert.match(
      copy,
      /Bus GPS needs a Node server\. Run it on a Node server\./
    )
    assert.doesNotMatch(copy, /TFL_RELAY_URL|relay/)
  })

  it("unsupported-runtime: uses relayHint when given", () => {
    const copy = text(
      render([
        { ...SAMPLES["unsupported-runtime"], relayHint: "Run the relay" },
      ])
    )
    assert.match(copy, /Run the relay\./)
  })

  it("relay-unreachable and stale: behind by age, arrivals still from TfL", () => {
    assert.match(
      text(render([SAMPLES["relay-unreachable"]])),
      /Train movements are behind by 4 min\. Arrivals still come from TfL\./
    )
    assert.match(
      text(render([SAMPLES.stale])),
      /Bus GPS is behind by 3 min\. Arrivals still come from TfL\./
    )
  })
  it("uses plural verbs for plural names and singular verbs for singular names", () => {
    const nrodMissing = {
      type: "missing-credentials",
      providerId: "nrod",
      name: "Train movements",
      credentials: BODS,
    }
    assert.match(text(render([nrodMissing])), /Train movements are off\./)
    const noClock = buildSourceNoticeLines(
      [SAMPLES["relay-unreachable"]],
      "developer"
    )
    assert.equal(
      `${noClock[0]!.headline} ${noClock[0]!.detail}`,
      "Train movements are behind. Arrivals still come from TfL."
    )
    assert.match(
      text(
        render([
          { type: "unavailable", providerId: "nrod", name: "Train movements" },
        ])
      ),
      /Train movements aren't available right now\./
    )
    assert.match(
      text(render([SAMPLES["missing-credentials"]])),
      /Bus GPS is off\./
    )
    assert.match(text(render([SAMPLES.stale])), /Bus GPS is behind by 3 min\./)
    assert.match(
      text(render([{ ...SAMPLES["unsupported-runtime"], name: "Bus GPS" }])),
      /Bus GPS needs a relay\./
    )
    for (const name of [
      "Bus GPS",
      "Bus Open Data Service",
      "Network Rail",
      "BODS",
    ]) {
      assert.equal(isPluralName(name), false, name)
    }
    for (const name of [
      "Train movements",
      "Live bus positions",
      "TfL arrivals",
    ]) {
      assert.equal(isPluralName(name), true, name)
    }
  })
})

describe("SourceNotice visitor copy", () => {
  for (const [type, issue] of Object.entries(SAMPLES)) {
    it(`${type}: calm line, no setup copy or links`, () => {
      const html = render([issue], "visitor")
      const copy = text(html)
      assert.match(copy, /available right now\./)
      assert.doesNotMatch(
        copy,
        /BODS_API_KEY|TFL_RELAY_URL|providers:|Get a key|Check it|Docs|key/i
      )
      assert.doesNotMatch(html, /<a /)
    })
  }

  it("says bus positions for bus GPS issues", () => {
    assert.equal(
      text(render([SAMPLES.stale], "visitor")),
      "Live bus positions aren't available right now."
    )
  })

  it("summarises several issues into one line", () => {
    const html = render(Object.values(SAMPLES), "visitor")
    assert.equal((html.match(/data-issue=/g) ?? []).length, 1)
  })
})

describe("SourceNotice behaviour", () => {
  it("is a status region and not a dialog", () => {
    const html = render([SAMPLES.stale])
    assert.match(html, /role="status"/)
    assert.doesNotMatch(
      html,
      /role="(dialog|alertdialog|alert)"|aria-modal|tabindex/i
    )
  })

  it("keeps an empty status region, with no border, for empty, missing, or unknown issues", () => {
    const empty =
      '<div role="status" data-slot="source-notice-empty" class="sr-only"></div>'
    assert.equal(render([]), empty)
    assert.equal(
      renderToStaticMarkup(createElement(SourceNotice, { issues: undefined })),
      empty
    )
    assert.equal(render([{ type: "mystery", providerId: "bods" }]), empty)
    assert.equal(render([null, "stale", 3, { type: "stale" }]), empty)
    assert.equal(render([SAMPLES.stale], "visitor").length > 0, true)
  })

  it("collapses repeats of the same provider and type", () => {
    const lines = buildSourceNoticeLines(
      [SAMPLES.stale, SAMPLES.stale, SAMPLES["missing-credentials"]],
      "developer",
      NOW
    )
    assert.deepEqual(
      lines.map((line) => line.type),
      ["stale", "missing-credentials"]
    )
  })

  it("accepts the installed tfl-ts kind shape", () => {
    const issue = normalizeSourceIssue({
      kind: "missing-credentials",
      providerId: "bods",
      name: "Bus Open Data Service",
      credentials: {
        kind: "api-key",
        configKeys: ["apiKey"],
        free: true,
        signupUrl: BODS.signupUrl,
        docsUrl: BODS.docsUrl,
        summary: BODS.summary,
      },
    })
    assert.equal(issue?.type, "missing-credentials")
    const copy = text(
      render([
        {
          kind: "missing-credentials",
          providerId: "bods",
          name: "Bus GPS",
          credentials: { ...BODS, envVars: undefined },
        },
      ])
    )
    assert.match(copy, /Set BODS_API_KEY/)
  })
})

describe("SourceNotice safety", () => {
  const SECRET = "0123456789abcdef0123456789abcdef"

  it("never echoes a secret passed in an unexpected field", () => {
    for (const audience of ["developer", "visitor"] as const) {
      for (const issue of Object.values(SAMPLES)) {
        const html = render(
          [{ ...issue, apiKey: SECRET, key: SECRET, secret: SECRET }],
          audience
        )
        assert.doesNotMatch(html, new RegExp(SECRET))
      }
    }
  })

  it("drops key-like text that leaks into displayed fields", () => {
    const html = render([
      {
        ...SAMPLES["missing-credentials"],
        name: `Bus GPS ${SECRET}`,
        credentials: { ...BODS, summary: `key ${SECRET}` },
      },
    ])
    assert.doesNotMatch(html, new RegExp(SECRET))
  })

  it("rejects unsafe link URLs", () => {
    assert.equal(safeHref("javascript:alert(1)"), null)
    assert.equal(safeHref("data:text/html,hi"), null)
    assert.equal(safeHref("//evil.example"), null)
    assert.equal(safeHref("/docs/live-bus-vehicles")?.external, false)
    assert.equal(safeHref("https://example.com/")?.external, true)
    const html = render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: {
          ...BODS,
          signupUrl: "javascript:alert(1)",
          docsUrl: "data:text/html,hi",
        },
      },
    ])
    assert.doesNotMatch(html, /javascript:|data:text|<a /)
  })
})

const NROD = {
  kind: "username-password",
  envVars: ["NROD_USERNAME", "NROD_PASSWORD"],
  configKeys: ["username", "password"],
  free: true,
  signupUrl: "https://publicdatafeeds.networkrail.co.uk/",
  docsUrl: "https://wiki.openraildata.com/",
  summary: "a free Network Rail Open Data account",
}

const NROD_MISSING = {
  type: "missing-credentials",
  providerId: "nrod",
  name: "Train movements",
  credentials: NROD,
  affects: ["movements"],
}

describe("SourceNotice setup instructions", () => {
  it("Network Rail: lists both login env vars, account link, plural second sentence", () => {
    const html = render([NROD_MISSING])
    const copy = text(html)
    assert.match(
      copy,
      /Train movements are off\. They need a free Network Rail Open Data account\./
    )
    assert.match(
      copy,
      /Set NROD_USERNAME and NROD_PASSWORD ?, or configure the provider instance \( username and password \) and register it in providers ?\./
    )
    assert.match(copy, /Get an account/)
    assert.doesNotMatch(copy, /Get a key/)
    assert.doesNotMatch(copy, /\{ nrod:/)
  })

  it("Network Rail: falls back to both default env vars when none are given", () => {
    const copy = text(
      render([
        {
          ...NROD_MISSING,
          credentials: { ...NROD, envVars: undefined },
        },
      ])
    )
    assert.match(copy, /Set NROD_USERNAME and NROD_PASSWORD/)
  })

  it("BODS: config hint uses the providers array tfl-ts accepts", () => {
    const copy = text(render([SAMPLES["missing-credentials"]]))
    assert.match(copy, /providers: \[new BodsProvider\(\{ apiKey \}\)\]/)
    assert.doesNotMatch(copy, /providers: \{/)
  })

  it("never recommends TFL_RELAY_URL, which tfl-ts does not read", () => {
    for (const needs of ["node", "relay", undefined]) {
      const html = render([
        {
          type: "unsupported-runtime",
          providerId: "bods",
          name: "Bus GPS",
          needs,
        },
      ])
      assert.doesNotMatch(html, /TFL_RELAY_URL/)
    }
  })
})

describe("SourceNotice unknown ages", () => {
  const stale = (ageMs: unknown) => ({
    type: "stale",
    providerId: "bods",
    name: "Bus GPS",
    ...(ageMs === "absent" ? {} : { ageMs }),
  })

  for (const ageMs of [
    "absent",
    undefined,
    Number.NaN,
    -1,
    Infinity,
    "150000",
  ]) {
    it(
      "stale without a usable ageMs says behind, with no duration: " +
        String(ageMs),
      () => {
        const lines = buildSourceNoticeLines([stale(ageMs)], "developer", NOW)
        assert.equal(
          lines[0]!.headline,
          "Bus GPS is behind.",
          "ageMs " + String(ageMs)
        )
        assert.doesNotMatch(text(render([stale(ageMs)])), /behind by/)
      }
    )
  }

  it("stale with a real ageMs still says behind by that age", () => {
    assert.equal(
      buildSourceNoticeLines([stale(0)], "developer")[0]!.headline,
      "Bus GPS is behind by 1 s."
    )
  })

  it("relay-unreachable without a clock says behind, with no duration", () => {
    const lines = buildSourceNoticeLines(
      [SAMPLES["relay-unreachable"]],
      "developer"
    )
    assert.equal(lines[0]!.headline, "Train movements are behind.")
  })

  for (const since of [undefined, Number.NaN, "yesterday", -5]) {
    it(
      "relay-unreachable without a usable since says behind: " + String(since),
      () => {
        const lines = buildSourceNoticeLines(
          [{ ...SAMPLES["relay-unreachable"], since }],
          "developer",
          NOW
        )
        assert.equal(lines[0]!.headline, "Train movements are behind.")
      }
    )
  }
})

describe("SourceNotice credential safety", () => {
  const SECRET = "0123456789abcdef0123456789abcdef"

  it("rejects protocol-relative, backslash, control, credential and secret-query links", () => {
    for (const href of [
      "/\\outside.example",
      "/\t/outside.example",
      "/\n/outside.example",
      "/\u0000/outside.example",
      "//outside.example",
      "\\\\outside.example",
      "javascript:alert(1)",
      "data:text/html,hi",
      "https://user:pass@example.com/",
      "https://user@example.com/",
      "https://example.com/?api_key=abc",
      "https://example.com/?APP_KEY=abc",
      "https://example.com/?access_token=abc",
      "/docs?token=abc",
    ]) {
      assert.equal(safeHref(href), null, JSON.stringify(href))
    }
    assert.deepEqual(safeHref("/docs/live-bus-vehicles"), {
      href: "/docs/live-bus-vehicles",
      external: false,
    })
    assert.deepEqual(safeHref("https://example.com/?page=2"), {
      href: "https://example.com/?page=2",
      external: true,
    })
  })

  it("drops unsafe signup and docs links from the rendered notice", () => {
    const html = render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: {
          ...BODS,
          signupUrl: "/\\outside.example",
          docsUrl: "https://example.com/?api_key=abc",
        },
      },
    ])
    assert.doesNotMatch(html, /outside\.example|api_key|<a /)
  })

  it("never renders a synthetic 32-char secret from any rendered field", () => {
    const cases: Record<string, unknown>[] = [
      { ...SAMPLES["missing-credentials"], providerId: SECRET },
      {
        ...SAMPLES["missing-credentials"],
        providerId: SECRET,
        name: undefined,
      },
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, envVars: [SECRET] },
      },
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, configKeys: [SECRET] },
      },
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, envVars: [], configKeys: [SECRET] },
      },
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, signupUrl: "https://example.com/" + SECRET },
      },
      {
        ...SAMPLES["missing-credentials"],
        credentials: {
          ...BODS,
          signupUrl: "https://example.com/?ref=" + SECRET,
        },
      },
      {
        ...SAMPLES["missing-credentials"],
        credentials: {
          ...BODS,
          docsUrl: "https://" + SECRET + "@example.com/",
        },
      },
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, summary: "Register for " + SECRET },
      },
      { ...SAMPLES["missing-credentials"], name: "Bus GPS " + SECRET },
      {
        ...SAMPLES["unsupported-runtime"],
        relayHint: "Relay " + SECRET,
      },
      { ...SAMPLES["unsupported-runtime"], providerId: SECRET },
    ]
    for (const audience of ["developer", "visitor"] as const) {
      for (const issue of cases) {
        const html = render([issue], audience)
        assert.doesNotMatch(html, new RegExp(SECRET), JSON.stringify(issue))
      }
    }
  })

  it("drops identifiers that are not plain env, config or provider names", () => {
    const html = render([
      {
        ...SAMPLES["missing-credentials"],
        providerId: "bods<script>",
        credentials: {
          ...BODS,
          envVars: ["bods key", "lowercase_key"],
          configKeys: ["apiKey; alert(1)", "a b"],
        },
      },
    ])
    assert.doesNotMatch(html, /script|bods key|lowercase_key|alert|a b/)
  })

  it("omits relay hints that carry URL logins or auth headers", () => {
    for (const relayHint of [
      "Use https://user:demoPass@relay.example/",
      "Use https://user@relay.example/",
      "Authorization: Bearer sampleToken",
      "Authorization: Basic ZGVtbzpzYW1wbGU=",
      "Send token=abc123",
      "password: hunter2",
    ]) {
      const html = render([{ ...SAMPLES["unsupported-runtime"], relayHint }])
      assert.doesNotMatch(
        html,
        /user:demoPass@|user@relay|sampleToken|ZGVtbzpzYW1wbGU|abc123|hunter2|demoPass/,
        relayHint
      )
    }
  })

  it("scrubs URL logins and auth headers from displayed names", () => {
    const html = render([
      {
        ...SAMPLES.stale,
        name: "Bus GPS https://user:demoPass@relay.example/ Bearer sampleToken",
      },
    ])
    assert.doesNotMatch(html, /user:demoPass@|sampleToken|demoPass/)
  })
})

describe("SourceNotice modes", () => {
  it("visitor copy follows the no-coverage mode", () => {
    assert.equal(
      text(
        render(
          [
            {
              type: "no-coverage",
              providerId: "nrod",
              name: "Trains",
              mode: "tube",
            },
          ],
          "visitor"
        )
      ),
      "Some live data isn't available right now."
    )
    assert.equal(
      text(
        render(
          [
            {
              type: "no-coverage",
              providerId: "bods",
              name: "Bus GPS",
              mode: "tube",
            },
          ],
          "visitor"
        )
      ),
      "Some live data isn't available right now."
    )
    assert.equal(
      text(
        render(
          [
            {
              type: "no-coverage",
              providerId: "bods",
              name: "Bus GPS",
              mode: "bus",
            },
          ],
          "visitor"
        )
      ),
      "Live bus positions aren't available right now."
    )
  })

  it("keeps national-rail as a no-coverage mode and drops unknown modes", () => {
    const rail = normalizeSourceIssue({
      type: "no-coverage",
      providerId: "nrod",
      mode: "national-rail",
    })
    assert.equal(rail?.type === "no-coverage" && rail.mode, "national-rail")
    const unknown = normalizeSourceIssue({
      type: "no-coverage",
      providerId: "nrod",
      mode: "spaceship",
    })
    assert.equal(unknown, null)
  })
})

const FEED = {
  kind: "url",
  envVars: ["FEED_URL"],
  configKeys: ["feedUrl"],
  free: true,
  signupUrl: "https://example.com/feeds",
  docsUrl: "https://example.com/feeds/docs",
  summary: "a feed URL from the operator",
}

describe("SourceNotice review round 2", () => {
  const LETTER_HEX = "a0123456789abcdef0123456789abcdef"
  const MIXED = "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY"

  it("rejects refresh_token and id_token query parameters", () => {
    for (const href of [
      "https://example.com/?refresh_token=abc",
      "https://example.com/?id_token=abc",
      "https://example.com/?REFRESH_TOKEN=abc",
      "/docs?id_token=abc",
      "https://example.com/?client-secret=abc",
      "https://example.com/?session=abc",
      "https://example.com/?signature=abc",
    ]) {
      assert.equal(safeHref(href), null, href)
    }
    assert.deepEqual(safeHref("https://example.com/?page=2"), {
      href: "https://example.com/?page=2",
      external: true,
    })
    // "monkey" is not a documentation parameter, so the allowlist drops it.
    assert.equal(safeHref("https://example.com/?monkey=abc&page=2"), null)
  })

  it("never renders letter-prefixed hex or mixed-case secrets from identifiers", () => {
    for (const secret of [LETTER_HEX, MIXED, "sk_" + LETTER_HEX]) {
      const cases: Record<string, unknown>[] = [
        {
          ...SAMPLES["missing-credentials"],
          credentials: { ...BODS, envVars: [secret.toUpperCase()] },
        },
        {
          ...SAMPLES["missing-credentials"],
          credentials: { ...BODS, envVars: [], configKeys: [secret] },
        },
        {
          ...SAMPLES["missing-credentials"],
          providerId: secret.toLowerCase(),
          name: undefined,
        },
      ]
      for (const issue of cases) {
        const html = render([issue])
        assert.doesNotMatch(
          html,
          new RegExp(secret.replace(/^sk_/, ""), "i"),
          JSON.stringify(issue)
        )
      }
    }
  })

  it("still renders real env vars, config keys and provider ids", () => {
    const copy = text(render([NROD_MISSING]))
    assert.match(copy, /NROD_USERNAME and NROD_PASSWORD/)
    assert.match(copy, /username and password/)
    assert.match(text(render([SAMPLES["missing-credentials"]])), /BODS_API_KEY/)
    const tfl = text(
      render([
        {
          ...SAMPLES["missing-credentials"],
          providerId: "tfl-unified",
          name: "TfL arrivals",
          credentials: {
            ...BODS,
            envVars: ["TFL_APP_KEY"],
            configKeys: ["appKey"],
          },
        },
      ])
    )
    assert.match(tfl, /TFL_APP_KEY/)
    assert.match(tfl, /appKey/)
  })

  it("omits relay hints that carry a login without a scheme", () => {
    for (const relayHint of [
      "Use //user:pass@relay.example/",
      "Use user:pass@relay.example",
      "Use //user@relay.example/",
    ]) {
      const html = render([{ ...SAMPLES["unsupported-runtime"], relayHint }])
      assert.doesNotMatch(html, /user:pass@|user@relay|pass@/, relayHint)
    }
    assert.match(
      text(
        render([
          {
            ...SAMPLES["unsupported-runtime"],
            relayHint: "Run the relay next to the app",
          },
        ])
      ),
      /Run the relay next to the app\./
    )
  })

  it("rejects site-relative links that normalize to protocol-relative", () => {
    for (const href of [
      "/.//outside.example",
      "/..//outside.example",
      "/a/..//outside.example",
      "/%2e//outside.example",
    ]) {
      assert.equal(safeHref(href), null, href)
    }
    assert.deepEqual(safeHref("/docs/../live-bus-vehicles"), {
      href: "/live-bus-vehicles",
      external: false,
    })
  })

  it("uses URL wording for kind url credentials", () => {
    const missing = text(
      render([
        {
          type: "missing-credentials",
          providerId: "feed",
          name: "Live feed",
          credentials: FEED,
        },
      ])
    )
    assert.match(missing, /Get the feed URL/)
    assert.match(missing, /configure the provider instance \( feedUrl \) and register it in providers/)
    assert.doesNotMatch(missing, /key/i)
    const bare = text(
      render([
        {
          type: "missing-credentials",
          providerId: "feed",
          name: "Live feed",
          credentials: { ...FEED, envVars: [], configKeys: [] },
        },
      ])
    )
    assert.match(bare, /Add the feed URL to the server config\./)
    const invalid = text(
      render([
        {
          type: "invalid-credentials",
          providerId: "feed",
          name: "Live feed",
          credentials: FEED,
        },
      ])
    )
    assert.match(invalid, /Live feed rejected the URL\. Check the feed URL/)
    assert.doesNotMatch(invalid, /key/i)
  })

  it("does not crash on provider ids named after Object.prototype members", () => {
    for (const providerId of [
      "constructor",
      "__proto__",
      "toString",
      "valueOf",
      "hasOwnProperty",
    ]) {
      for (const type of ["missing-credentials", "invalid-credentials"]) {
        const html = render([
          {
            type,
            providerId,
            name: "Some source",
            credentials: { ...BODS, envVars: undefined },
          },
        ])
        assert.match(html, /role="status"/, providerId + " " + type)
        assert.doesNotMatch(html, /function|native code/, providerId)
      }
    }
  })

  it("does not say arrivals still come from TfL when TfL itself is the failing source", () => {
    for (const issue of [
      {
        type: "stale",
        providerId: "tfl-unified",
        name: "TfL arrivals",
        ageMs: 60_000,
      },
      { type: "rate-limited", providerId: "tfl-unified", name: "TfL arrivals" },
      { type: "unavailable", providerId: "tfl-unified", name: "TfL arrivals" },
    ]) {
      assert.doesNotMatch(text(render([issue])), /Arrivals still come from TfL/)
    }
    assert.match(text(render([SAMPLES.stale])), /Arrivals still come from TfL/)
  })

  it("keeps no-coverage issues for different modes from the same provider", () => {
    const bus = {
      type: "no-coverage",
      providerId: "bods",
      name: "Feed",
      mode: "bus",
    }
    const tube = {
      type: "no-coverage",
      providerId: "bods",
      name: "Feed",
      mode: "tube",
    }
    const lines = buildSourceNoticeLines([bus, tube], "developer")
    assert.equal(lines.length, 2)
    assert.equal(new Set(lines.map((line) => line.key)).size, 2)
    assert.equal(
      buildSourceNoticeLines([bus, tube], "visitor")[0]!.headline,
      buildSourceNoticeLines([tube, bus], "visitor")[0]!.headline
    )
    assert.equal(
      buildSourceNoticeLines([bus, tube], "visitor")[0]!.headline,
      "Some live data isn't available right now."
    )
  })
})

describe("SourceNotice review round 3", () => {
  const MIXED = "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY"
  const TFL_MISSING = {
    type: "missing-credentials",
    providerId: "tfl-unified",
    name: "TfL arrivals",
    credentials: {
      ...BODS,
      envVars: ["TFL_APP_KEY"],
      configKeys: ["appKey"],
    },
  }

  it("drops credential assignments and secret-parameter URLs from text fields", () => {
    for (const leak of [
      "NROD_PASSWORD=hunter2",
      "Relay NROD_PASSWORD=hunter2",
      "See https://relay.example/?refresh_token=demo123",
      "See https://relay.example/?id_token=demo123",
      "See https://relay.example/#access_token=demo123",
      "See https://relay.example/#id_token=demo123",
      "clientSecret: demo123",
      "refreshToken=demo123",
    ]) {
      const relay = render([
        { ...SAMPLES["unsupported-runtime"], relayHint: leak },
      ])
      assert.doesNotMatch(relay, /hunter2|demo123/, leak)
      const named = text(
        render([{ ...SAMPLES.stale, name: "Bus GPS " + leak }])
      )
      assert.doesNotMatch(named, /hunter2|demo123/, leak)
      const summary = text(
        render([
          {
            ...SAMPLES["missing-credentials"],
            credentials: { ...BODS, summary: leak },
          },
        ])
      )
      assert.doesNotMatch(summary, /hunter2|demo123/, leak)
    }
  })

  it("keeps ordinary hint prose such as key: value", () => {
    for (const relayHint of [
      "Use key: value pairs in the relay config",
      "Run the relay next to the app",
      "See /docs?section=auth-guide for details",
    ]) {
      assert.match(
        text(render([{ ...SAMPLES["unsupported-runtime"], relayHint }])),
        new RegExp(relayHint.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") + "\\."),
        relayHint
      )
    }
  })

  it("rejects sk_-prefixed mixed-case secrets in identifiers", () => {
    for (const secret of [
      "sk_" + MIXED,
      "sk_live_AbCdEfGhIjKl",
      "sk_AbCdEfGhIjKlMnOp",
      "pk_test_AbCdEfGhIjKl",
      "sk_abcdefgh",
    ]) {
      const cases: Record<string, unknown>[] = [
        {
          ...SAMPLES["missing-credentials"],
          credentials: { ...BODS, envVars: [secret.toUpperCase()] },
        },
        {
          ...SAMPLES["missing-credentials"],
          credentials: { ...BODS, envVars: [], configKeys: [secret] },
        },
        {
          ...SAMPLES["missing-credentials"],
          providerId: secret.toLowerCase(),
          name: undefined,
        },
      ]
      for (const issue of cases) {
        assert.doesNotMatch(
          render([issue]),
          new RegExp(secret.replace(/^(sk|pk)_/i, ""), "i"),
          JSON.stringify(issue)
        )
      }
    }
    const copy = text(render([NROD_MISSING]))
    assert.match(copy, /NROD_USERNAME and NROD_PASSWORD/)
    assert.match(text(render([SAMPLES["missing-credentials"]])), /BODS_API_KEY/)
    assert.match(text(render([TFL_MISSING])), /TFL_APP_KEY/)
  })

  it("rejects camelCase and fragment secret parameters in links", () => {
    for (const href of [
      "/docs?refreshToken=demo123",
      "https://id.example/#id_token=demo123",
      "/docs?apiKey=abc",
      "/docs#?access_token=xyz",
      "https://id.example/#/callback?id_token=xyz",
      "/docs?redirect=%3Frefresh_token%3Dxyz",
    ]) {
      assert.equal(safeHref(href), null, href)
    }
    for (const href of [
      "/docs?section=auth-guide",
      "/docs#overview",
      "https://example.com/?page=2",
      "/docs?design=1",
    ]) {
      assert.equal(safeHref(href)?.href, href, href)
    }
    const html = render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: {
          ...BODS,
          signupUrl: "/docs?refreshToken=demo123",
          docsUrl: "https://id.example/#id_token=demo123",
        },
      },
    ])
    assert.doesNotMatch(html, /demo123|<a /)
  })

  it("tfl-unified: tells developers to pass { appKey } to TflClient", () => {
    const copy = text(render([TFL_MISSING]))
    assert.match(copy, /Set TFL_APP_KEY ?, or pass \{ appKey \} to TflClient\./)
    assert.doesNotMatch(copy, /providers/)
    const bare = text(
      render([
        {
          ...TFL_MISSING,
          credentials: { ...TFL_MISSING.credentials, envVars: [] },
        },
      ])
    )
    assert.match(bare, /Set TFL_APP_KEY ?, or pass \{ appKey \} to TflClient\./)
    assert.doesNotMatch(bare, /providers/)
  })

  it("drops the arrivals reassurance when any issue is TfL itself", () => {
    const copy = text(
      render([
        {
          type: "unavailable",
          providerId: "tfl-unified",
          name: "TfL arrivals",
        },
        { type: "stale", providerId: "bods", name: "Bus GPS", ageMs: 60_000 },
      ])
    )
    assert.match(copy, /TfL arrivals aren't available right now\./)
    assert.doesNotMatch(copy, /Arrivals still come from TfL/)
    assert.match(text(render([SAMPLES.stale])), /Arrivals still come from TfL/)
  })

  it("uses mode-neutral copy when a no-coverage issue has no mode", () => {
    for (const mode of [undefined, null]) {
      const issue = {
        type: "no-coverage",
        providerId: "nrod",
        name: "Trains",
        mode,
      }
      assert.notEqual(normalizeSourceIssue(issue), null)
      assert.equal(
        text(render([issue], "visitor")),
        "Some live data isn't available right now."
      )
      assert.doesNotMatch(text(render([issue])), /bus/i)
    }
  })

  it("gives distinct custom providers distinct keys", () => {
    const lines = buildSourceNoticeLines(
      [
        { type: "unavailable", providerId: "CustomA" },
        { type: "unavailable", providerId: "CustomB" },
      ],
      "developer"
    )
    assert.equal(lines.length, 2)
    assert.equal(new Set(lines.map((line) => line.key)).size, 2)
  })
})

describe("SourceNotice round-4 security and serialization regressions", () => {
  it("drops credential assignments preceded by a prose label across all text fields", () => {
    for (const leak of [
      "Relay: NROD_PASSWORD=hunter2",
      "Config: clientSecret: demo123",
      "Relay: credentials[password]=hunter2",
      "Header: Authorization: demo123",
      '{"password":"hunter2"}',
    ]) {
      const relay = render([
        { ...SAMPLES["unsupported-runtime"], relayHint: leak },
      ])
      assert.doesNotMatch(relay, /hunter2|demo123/, leak)
      const named = text(
        render([{ ...SAMPLES.stale, name: leak }])
      )
      assert.doesNotMatch(named, /hunter2|demo123/, leak)
      const summary = text(
        render([
          {
            ...SAMPLES["missing-credentials"],
            credentials: { ...BODS, summary: leak },
          },
        ])
      )
      assert.doesNotMatch(summary, /hunter2|demo123/, leak)
      assert.doesNotMatch(scrubSecrets(leak), /hunter2|demo123/, leak)
    }
  })

  it("excludes raw providerId from React keys and serialized RSC Flight payloads", () => {
    const secretProviderId = "0123456789abcdef0123456789abcdef"
    const issue = {
      ...SAMPLES["missing-credentials"],
      providerId: secretProviderId,
      name: "Custom feed",
    }
    const lines = buildSourceNoticeLines([issue], "developer", NOW)
    assert.equal(lines.length, 1)
    assert.doesNotMatch(lines[0]!.key, new RegExp(secretProviderId))

    const elementTree = SourceNotice({
      issues: [issue],
      audience: "developer",
      now: NOW,
    })
    assert.doesNotMatch(
      JSON.stringify(elementTree),
      new RegExp(secretProviderId)
    )

    // Serialize through the production RSC Flight serializer bundled with Next.js.
    const rscScript = [
      'import React from "react";',
      'import rsdw from "next/dist/compiled/react-server-dom-webpack/server.edge";',
      'import { buildSourceNoticeLines } from "./lib/tfl/source-notice";',
      "const secret = process.env.RSC_TEST_SECRET;",
      "const lines = buildSourceNoticeLines([{",
      '  type: "missing-credentials",',
      "  providerId: secret,",
      '  name: "Custom feed",',
      "  credentials: {",
      '    kind: "api-key",',
      "    envVars: [],",
      "    configKeys: [],",
      "    free: true,",
      '    signupUrl: "",',
      '    docsUrl: "",',
      '    summary: "Register for a key.",',
      "  },",
      '  affects: ["vehicle-positions"],',
      '}], "developer");',
      "const tree = React.createElement(",
      '  "div",',
      "  null,",
      "  lines.map((line) =>",
      '    React.createElement("div", { key: line.key, "data-issue": line.type }, line.headline, line.detail, line.hint)',
      "  )",
      ");",
      "const stream = rsdw.renderToReadableStream(tree, {});",
      "process.stdout.write(await new Response(stream).text());",
    ].join("\n")

    const payload = execFileSync(
      process.execPath,
      ["--conditions=react-server", "--import", "tsx", "-e", rscScript],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: "production",
          RSC_TEST_SECRET: secretProviderId,
        },
        encoding: "utf8",
      }
    )
    assert.match(payload, /Custom feed is off/)
    assert.doesNotMatch(payload, new RegExp(secretProviderId))
  })

  it("rejects recognized secret prefixes in ordinary text and links while keeping API_REFERENCE_KEY", () => {
    const prose = "Use sk_live_AbCdEfGhIjKl"
    assert.doesNotMatch(
      render([{ ...SAMPLES["unsupported-runtime"], relayHint: prose }]),
      /sk_live_AbCdEfGhIjKl/
    )
    assert.doesNotMatch(
      render([{ ...SAMPLES.stale, name: prose }]),
      /sk_live_AbCdEfGhIjKl/
    )
    assert.doesNotMatch(
      render([
        {
          ...SAMPLES["missing-credentials"],
          credentials: { ...BODS, summary: prose },
        },
      ]),
      /sk_live_AbCdEfGhIjKl/
    )
    assert.doesNotMatch(scrubSecrets(prose), /sk_live_AbCdEfGhIjKl/)

    for (const href of [
      "/docs?x=sk_live_AbCdEfGhIjKl",
      "/docs/sk_live_AbCdEfGhIjKl",
      "/docs?x=api_live_AbCdEfGhIjKl",
      "/docs?x=api_12345678",
    ]) {
      assert.equal(safeHref(href), null, href)
    }

    const html = render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: {
          ...BODS,
          signupUrl: "/docs?x=sk_live_AbCdEfGhIjKl",
          docsUrl: "/docs/sk_live_AbCdEfGhIjKl",
        },
      },
    ])
    assert.doesNotMatch(html, /sk_live_AbCdEfGhIjKl|<a /)

    // Legitimate API-prefixed configuration names and docs slugs survive.
    const customApi = text(
      render([
        {
          type: "missing-credentials",
          providerId: "custom-api",
          name: "Custom API",
          credentials: {
            ...BODS,
            envVars: ["API_REFERENCE_KEY"],
            configKeys: ["apiReferenceKey"],
            docsUrl: "/docs/api-reference-guide",
          },
          affects: ["vehicle-positions"],
        },
      ])
    )
    assert.match(customApi, /API_REFERENCE_KEY/)
    assert.match(customApi, /apiReferenceKey/)
    assert.equal(
      safeHref("/docs/api-reference-guide")?.href,
      "/docs/api-reference-guide"
    )
  })

  it("rejects authorization, bracket-delimited, and encoded secret parameters in links", () => {
    for (const href of [
      "/docs?authorization=demo123",
      "/docs?proxy-authorization=demo123",
      "/docs?cookie=sid123",
      "/docs?credentials[password]=hunter2",
      "https://id.example/#credentials%5Bpassword%5D=hunter2",
      "/docs?user.api_key=demo123",
      "https://user:pass@example.com/docs",
    ]) {
      assert.equal(safeHref(href), null, href)
    }

    for (const href of [
      "/docs?section=auth-guide",
      "/docs#overview",
      "https://example.com/?page=2",
      "/docs?design=1",
    ]) {
      assert.equal(safeHref(href)?.href, href, href)
    }

    const html = render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: {
          ...BODS,
          signupUrl: "/docs?authorization=demo123",
          docsUrl: "https://id.example/#credentials%5Bpassword%5D=hunter2",
        },
      },
    ])
    assert.doesNotMatch(html, /demo123|hunter2|<a /)
  })
})

describe("SourceNotice round-5 security and hardening regressions", () => {
  const fields = (leak: string): string[] => [
    render([{ ...SAMPLES["unsupported-runtime"], relayHint: leak }]),
    render([{ ...SAMPLES.stale, name: leak }]),
    render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, summary: leak },
      },
    ]),
  ]

  it("drops formatted and multiword credential labels from all three text fields", () => {
    for (const leak of [
      "Relay: `NROD_PASSWORD`=hunter2",
      "`NROD_PASSWORD`: hunter2",
      "**API_KEY**=hunter2",
      "*password*: hunter2",
      "__NROD_PASSWORD__: hunter2",
      "BODS API key: demo123",
      "TfL API key: abc123",
      "auth key: abc123",
      "private key: abc123",
      "accesskey: demo123",
      "passphrase: hunter2",
      "pass_phrase: hunter2",
    ]) {
      for (const html of fields(leak)) {
        assert.doesNotMatch(html, /hunter2|demo123|abc123/, leak)
      }
      assert.doesNotMatch(scrubSecrets(leak), /hunter2|demo123|abc123/, leak)
    }
  })

  it("keeps bare key prose that is not a credential label", () => {
    for (const relayHint of [
      "Key: press Enter",
      "Use key: value pairs in the relay config",
      "Sort by primary key: id",
    ]) {
      assert.match(
        text(render([{ ...SAMPLES["unsupported-runtime"], relayHint }])),
        new RegExp(relayHint.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") + "\\."),
        relayHint
      )
    }
  })

  it("rejects normalized credential query and fragment parameters in links", () => {
    for (const href of [
      "/docs?passphrase=hunter2",
      "https://id.example/#passphrase=hunter2",
      "/docs?pass_phrase=hunter2",
      "/docs?privatekey=demo123",
      "/docs?private_key=demo123",
      "/docs?privateKey=demo123",
      "/docs?accesskey=demo123",
      "/docs?access_key=demo123",
      "/docs?ACCESS-KEY=demo123",
      "/docs?accessKey=demo123",
      "/docs#accesskey=demo123",
      "/docs?secretkey=demo123",
      "/docs?authkey=demo123",
      "/docs?sessionkey=demo123",
      "/docs?encryptionkey=demo123",
      "/docs?signingkey=demo123",
      "/docs?x%5Baccesskey%5D=demo123",
      "/docs?%2561ccesskey=demo123",
    ]) {
      assert.equal(safeHref(href), null, href)
    }

    for (const href of [
      "/docs?section=auth-guide",
      "/docs#overview",
      "https://example.com/?page=2",
      "/docs?design=1",
    ]) {
      assert.equal(safeHref(href)?.href, href, href)
    }

    const bad = render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: {
          ...BODS,
          signupUrl: "/docs?passphrase=hunter2",
          docsUrl: "https://id.example/#accesskey=demo123",
        },
      },
    ])
    assert.doesNotMatch(bad, /hunter2|demo123|<a /)

    const good = render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: {
          ...BODS,
          signupUrl: "/docs?section=auth-guide",
          docsUrl: "https://example.com/?page=2",
        },
      },
    ])
    assert.match(good, /href="\/docs\?section=auth-guide"/)
    assert.match(good, /href="https:\/\/example\.com\/\?page=2"/)
    assert.doesNotMatch(good, /monkey/)
  })

  it("rejects recognized secret prefixes wrapped in formatting or joined by a hyphen", () => {
    for (const leak of [
      "Use _sk_live_AbCdEfGhIjKl_",
      "**sk_live_AbCdEfGhIjKl**",
      "Use `sk_live_AbCdEfGhIjKl`",
    ]) {
      for (const html of fields(leak)) {
        assert.doesNotMatch(html, /sk_live_AbCdEfGhIjKl/, leak)
      }
    }
    assert.equal(safeHref("/docs?x=abc-sk_live_AbCdEfGhIjKl"), null)
    const html = render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: {
          ...BODS,
          signupUrl: "/docs?x=abc-sk_live_AbCdEfGhIjKl",
        },
      },
    ])
    assert.doesNotMatch(html, /sk_live_AbCdEfGhIjKl|abc-sk_live/)
    assert.equal(hasCredential("mask_live_abcdef"), false)
    assert.equal(safeHref("/docs/api-reference-guide")?.href, "/docs/api-reference-guide")
  })

  it("bounds scanning of long punctuation metadata", () => {
    for (const piece of [".", "-_=", "*", ":"]) {
      const value = piece.repeat(Math.ceil(8000 / piece.length)).slice(0, 8000)
      const started = performance.now()
      scrubSecrets(value)
      safeHref("/" + value)
      const elapsed = performance.now() - started
      assert.ok(elapsed < 5, `${piece} took ${elapsed.toFixed(2)} ms`)
    }
  })

  it("names the validated mode in developer no-coverage headlines", () => {
    const lines = buildSourceNoticeLines(
      [
        {
          type: "no-coverage",
          providerId: "sources",
          name: "Data sources",
          mode: "tube",
        },
        {
          type: "no-coverage",
          providerId: "sources",
          name: "Data sources",
          mode: "national-rail",
        },
      ],
      "developer"
    )
    assert.equal(lines.length, 2)
    assert.equal(
      lines[0]!.headline,
      "Data sources aren't available right now for the Tube."
    )
    assert.equal(
      lines[1]!.headline,
      "Data sources aren't available right now for National Rail."
    )
    assert.equal(
      buildSourceNoticeLines(
        [{ type: "unavailable", providerId: "nrod", name: "Train movements" }],
        "developer"
      )[0]!.headline,
      "Train movements aren't available right now."
    )
  })

  it("keeps round-5 leaks out of the production RSC Flight payload", () => {
    const rscScript = [
      'import React from "react";',
      'import rsdw from "next/dist/compiled/react-server-dom-webpack/server.edge";',
      'import { buildSourceNoticeLines } from "./lib/tfl/source-notice";',
      "const cases = JSON.parse(process.env.RSC_TEST_CASES ?? '[]');",
      'const children = [];',
      "for (const leak of cases) {",
      "  const issues = [",
      '    { type: "unsupported-runtime", providerId: "nrod", name: "Trains", needs: "relay", relayHint: leak.text },',
      '    { type: "stale", providerId: "bods", name: leak.text, ageMs: 60000 },',
      "    {",
      '      type: "missing-credentials",',
      '      providerId: "bods",',
      '      name: "Bus GPS",',
      "      credentials: {",
      '        kind: "api-key",',
      "        envVars: [],",
      "        configKeys: [],",
      "        free: true,",
      "        signupUrl: leak.href,",
      '        docsUrl: leak.fragment,',
      "        summary: leak.text,",
      "      },",
      '      affects: ["vehicle-positions"],',
      "    },",
      "  ];",
      '  const lines = buildSourceNoticeLines(issues, "developer");',
      "  children.push(",
      "    ...lines.map((line) =>",
      "      React.createElement(",
      '        "div",',
      '        { key: line.key, "data-issue": line.type },',
      "        line.headline,",
      "        line.detail,",
      "        line.hint,",
      "        ...line.links.map((link) =>",
      '          React.createElement("a", { key: link.label, href: link.href }, link.label)',
      "        )",
      "      )",
      "    )",
      "  );",
      "}",
      'const tree = React.createElement("div", null, children);',
      "const stream = rsdw.renderToReadableStream(tree, {});",
      "process.stdout.write(await new Response(stream).text());",
    ].join("\n")

    const cases = [
      {
        text: "Relay: `NROD_PASSWORD`=hunter2",
        href: "/docs?passphrase=hunter2",
        fragment: "https://id.example/#passphrase=hunter2",
      },
      {
        text: "BODS API key: demo123",
        href: "/docs?accesskey=demo123",
        fragment: "/docs#privatekey=demo123",
      },
      {
        text: "Use _sk_live_AbCdEfGhIjKl_",
        href: "/docs?x=abc-sk_live_AbCdEfGhIjKl",
        fragment: "/docs#x=abc-sk_live_AbCdEfGhIjKl",
      },
    ]
    const payload = execFileSync(
      process.execPath,
      ["--conditions=react-server", "--import", "tsx", "-e", rscScript],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: "production",
          RSC_TEST_CASES: JSON.stringify(cases),
        },
        encoding: "utf8",
      }
    )
    assert.match(payload, /Bus GPS is off/)
    assert.doesNotMatch(payload, /hunter2|demo123|sk_live_AbCdEfGhIjKl/)
  })
})

describe("SourceNotice round-6 structural redaction", () => {
  const fields = (leak: string): string[] => [
    render([{ ...SAMPLES["unsupported-runtime"], relayHint: leak }]),
    render([{ ...SAMPLES.stale, name: leak }]),
    render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, summary: leak },
      },
    ]),
  ]

  const ROUND6_ASSIGNMENTS = [
    "clientsecret=demo123",
    "accesstoken=demo123",
    "sessionId=demo123",
    'auth["password"] = "hunter2"',
    "Relay: ` NROD_PASSWORD `=hunter2",
  ]

  const ROUND6_URLS = [
    "/docs?passcode=demo123",
    "https://id.example/#otp=demo123",
    "/docs?totp=demo123",
    "/docs?password1=demo123",
    "/docs?passwordConfirmation=demo123",
    "/docs?oauth_verifier=demo123",
    "/docs?foo_cred=demo123",
    "/docs?pin=1234",
  ]

  it("drops normalized credential assignments from all three text fields", () => {
    for (const leak of [
      ...ROUND6_ASSIGNMENTS,
      "password1=demo123",
      "passwordConfirmation: demo123",
      "confirmPassword=demo123",
      "oldPassword=demo123",
      "newPassword=demo123",
      "currentPassword=demo123",
      "credentials['secret'] = demo123",
      "credentials[password]=demo123",
      'auth["password"]="hunter2"',
      "oauth_verifier=demo123",
      "passcode: demo123",
      "session_id=demo123",
    ]) {
      assert.equal(hasCredential(leak), true, leak)
      for (const html of fields(leak)) {
        assert.doesNotMatch(html, /hunter2|demo123/, leak)
      }
      assert.doesNotMatch(scrubSecrets(leak), /hunter2|demo123/, leak)
    }
  })

  it("keeps ordinary key prose and configuration names", () => {
    for (const prose of [
      "Key: press Enter",
      "Use key: value pairs in the relay config",
      "Sort by primary key: id",
      "Order by the key: name",
      "`key`: value",
      "monkey: banana",
      "hotkey: F5",
      "compass=1",
    ]) {
      assert.equal(hasCredential(prose), false, prose)
      assert.equal(scrubSecrets(prose), prose, prose)
    }
    for (const name of ["API_REFERENCE_KEY", "apiReferenceKey"]) {
      assert.equal(hasCredential(name), false, name)
    }
  })

  it("renders only links whose query and fragment parameters are allowlisted", () => {
    for (const href of ROUND6_URLS) {
      assert.equal(safeHref(href), null, href)
    }
    for (const href of [
      "https://example.com/?monkey=abc&page=2",
      "/docs?keyboard=1",
      "/docs?keyword=search",
      "/docs?section=auth-guide&unknown=1",
      "/docs#otp=demo123",
      "/docs#%6Ftp%3Ddemo123",
      "/docs?%70asscode=demo123",
      "/docs#sk_live_AbCdEfGhIjKl",
      "/docs?section=" + "a1".repeat(20),
    ]) {
      assert.equal(safeHref(href), null, href)
    }
    for (const href of [
      "/docs",
      "/docs/api-reference-guide",
      "/docs?section=auth-guide",
      "/docs#overview",
      "/docs#configuration",
      "/docs?page=2",
      "/docs?design=1",
      "/docs?section=auth-guide&page=2",
      "/docs?SECTION=auth-guide",
      "https://example.com/?page=2",
      "https://www.bus-data.dft.gov.uk/",
      "https://data.bus-data.dft.gov.uk/guidance/",
    ]) {
      assert.equal(safeHref(href)?.href, href, href)
    }
    const html = render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: {
          ...BODS,
          signupUrl: "/docs?passcode=demo123",
          docsUrl: "https://id.example/#otp=demo123",
        },
      },
    ])
    assert.doesNotMatch(html, /demo123|<a /)
  })

  it("matches every known secret prefix wrapped in punctuation", () => {
    const prefixes = [
      "sk_live_AbCdEfGhIjKl",
      "pk_test_AbCdEfGhIjKl",
      "rk_live_AbCdEfGhIjKl",
      "tok_AbCdEfGh12",
      "sec_AbCdEfGh12",
      "pat_AbCdEfGh12",
      "ghp_AbCdEfGhIjKl",
      "gho_AbCdEfGhIjKl",
      "ghu_AbCdEfGhIjKl",
      "ghs_AbCdEfGhIjKl",
      "ghr_AbCdEfGhIjKl",
      "xoxb_AbCdEfGhIjKl",
      "xoxp_AbCdEfGhIjKl",
      "github_pat_AbCdEfGhIjKl",
      "AIzaSyAbCdEfGhIjKl",
      "AKIAIOSFODNN7EXAMPLE",
      "api_live_AbCdEfGhIjKl",
      "api_12345678",
    ]
    const wrappers: [string, string][] = [
      ["_", "_"],
      ["-", "-"],
      ["*", "*"],
      ["`", "`"],
    ]
    for (const secret of prefixes) {
      assert.equal(hasCredential(secret), true, secret)
      for (const [open, close] of wrappers) {
        const leak = "Use " + open + secret + close
        assert.equal(hasCredential(leak), true, leak)
        for (const html of fields(leak)) {
          assert.doesNotMatch(html, new RegExp(secret), leak)
        }
      }
      for (const href of [
        "/docs?x=_" + secret + "_",
        "/docs#x=-" + secret + "-",
        // Allowlisted names, so only the prefix check can reject these.
        "/docs?section=_" + secret + "_",
        "/docs#tab=-" + secret + "-",
        "/docs?page=" + secret,
        "/docs/" + secret + "_",
      ]) {
        assert.equal(safeHref(href), null, href)
      }
    }
    for (const ok of [
      "API_REFERENCE_KEY",
      "apiReferenceKey",
      "/docs/api-reference-guide",
      "mask_live_abcdef",
    ]) {
      assert.equal(hasCredential(ok), false, ok)
    }
    assert.equal(
      safeHref("/docs/api-reference-guide")?.href,
      "/docs/api-reference-guide"
    )
  })

  it("scans worst-case punctuation just below the length cap in linear time", () => {
    const inputs = [
      "_".repeat(26) + "*".repeat(960),
      "_*".repeat(493),
      "`".repeat(986),
      ("_".repeat(10) + "* `").repeat(60),
      "_".repeat(500) + ":".repeat(486),
      "*".repeat(500) + "=".repeat(486),
      "_".repeat(1024),
      "` *_`".repeat(204),
    ].map((value) => value.slice(0, 1024))
    for (const value of inputs) {
      hasCredential(value)
      let worst = 0
      for (let i = 0; i < 5; i++) {
        const started = performance.now()
        hasCredential(value)
        worst = Math.max(worst, performance.now() - started)
      }
      assert.ok(worst < 5, value.length + " chars took " + worst.toFixed(2) + " ms")
      const started = performance.now()
      buildSourceNoticeLines(
        [
          { ...SAMPLES.stale, name: value },
          { ...SAMPLES["unsupported-runtime"], relayHint: value },
          {
            ...SAMPLES["missing-credentials"],
            credentials: { ...BODS, summary: value },
          },
        ],
        "developer"
      )
      const elapsed = performance.now() - started
      assert.ok(elapsed < 10, "lines took " + elapsed.toFixed(2) + " ms")
    }
  })

  it("keeps round-6 leaks out of the production RSC Flight payload", () => {
    const rscScript = [
      'import React from "react";',
      'import rsdw from "next/dist/compiled/react-server-dom-webpack/server.edge";',
      'import { buildSourceNoticeLines } from "./lib/tfl/source-notice";',
      "const cases = JSON.parse(process.env.RSC_TEST_CASES ?? '[]');",
      "const children = [];",
      "for (const leak of cases) {",
      "  const issues = [",
      '    { type: "unsupported-runtime", providerId: "nrod", name: "Trains", needs: "relay", relayHint: leak.text },',
      '    { type: "stale", providerId: "bods", name: leak.text, ageMs: 60000 },',
      "    {",
      '      type: "missing-credentials",',
      '      providerId: "bods",',
      '      name: "Bus GPS",',
      "      credentials: {",
      '        kind: "api-key",',
      "        envVars: [],",
      "        configKeys: [],",
      "        free: true,",
      "        signupUrl: leak.href,",
      "        docsUrl: leak.fragment,",
      "        summary: leak.text,",
      "      },",
      '      affects: ["vehicle-positions"],',
      "    },",
      "  ];",
      '  const lines = buildSourceNoticeLines(issues, "developer");',
      "  children.push(",
      "    ...lines.map((line) =>",
      "      React.createElement(",
      '        "div",',
      '        { key: line.key, "data-issue": line.type },',
      "        line.headline,",
      "        line.detail,",
      "        line.hint,",
      "        ...line.links.map((link) =>",
      '          React.createElement("a", { key: link.label, href: link.href }, link.label)',
      "        )",
      "      )",
      "    )",
      "  );",
      "}",
      'const tree = React.createElement("div", null, children);',
      "const stream = rsdw.renderToReadableStream(tree, {});",
      "process.stdout.write(await new Response(stream).text());",
    ].join("\n")

    const cases = ROUND6_ASSIGNMENTS.map((text, index) => ({
      text,
      href: ROUND6_URLS[index]!,
      fragment: ROUND6_URLS[index + 3]!,
    }))
    cases.push({
      text: "Use _AKIAIOSFODNN7EXAMPLE_",
      href: "/docs?section=_AKIAIOSFODNN7EXAMPLE_",
      fragment: "/docs#tab=-AKIAIOSFODNN7EXAMPLE-",
    })
    const payload = execFileSync(
      process.execPath,
      ["--conditions=react-server", "--import", "tsx", "-e", rscScript],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: "production",
          RSC_TEST_CASES: JSON.stringify(cases),
        },
        encoding: "utf8",
      }
    )
    assert.match(payload, /Bus GPS is off/)
    assert.doesNotMatch(payload, /hunter2|demo123|AKIAIOSFODNN7EXAMPLE/)
  })
})

describe("SourceNotice round-7 regressions", () => {
  const fields = (leak: string): string[] => [
    render([{ ...SAMPLES["unsupported-runtime"], relayHint: leak }]),
    render([{ ...SAMPLES.stale, name: leak }]),
    render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, summary: leak },
      },
    ]),
  ]

  const B1_LEAKS = [
    "DB_PASS=hunter2",
    "DB_PWD=hunter2",
    "MYSQL_PWD=hunter2",
    "REDIS_AUTH=hunter2",
    "dbPass=hunter2",
    "auth.sessionId=demo123",
    "APP_SESSION_ID=demo123",
    'config["DB_PASS"] = "hunter2"',
  ]

  const B2_LEAKS = [
    "password\u00a0=\u00a0hunter2",
    "password\u2009: hunter2",
    "Relay: `\u00a0NROD_PASSWORD\u00a0`=hunter2",
  ]

  const B3_URLS = [
    "/docs?section=Bearer+demo123",
    "/docs?section=Basic+ZGVtbzpodW50ZXIy",
    "/docs?section=API+key%3A+hunter2",
    "/docs#tab=password+%3A+hunter2",
  ]

  const flight = (cases: unknown[]): string => {
    const rscScript = [
      'import React from "react";',
      'import rsdw from "next/dist/compiled/react-server-dom-webpack/server.edge";',
      'import { buildSourceNoticeLines } from "./lib/tfl/source-notice";',
      "const cases = JSON.parse(process.env.RSC_TEST_CASES ?? '[]');",
      "const children = [];",
      "for (const leak of cases) {",
      "  const issues = [",
      '    { type: "unsupported-runtime", providerId: "nrod", name: "Trains", needs: "relay", relayHint: leak.text },',
      '    { type: "stale", providerId: "bods", name: leak.text, ageMs: 60000 },',
      "    {",
      '      type: "missing-credentials",',
      '      providerId: "bods",',
      '      name: "Bus GPS",',
      "      credentials: {",
      '        kind: "api-key",',
      "        envVars: [],",
      "        configKeys: [],",
      "        free: true,",
      "        signupUrl: leak.href,",
      "        docsUrl: leak.fragment,",
      "        summary: leak.text,",
      "      },",
      '      affects: ["vehicle-positions"],',
      "    },",
      "  ];",
      '  const lines = buildSourceNoticeLines(issues, "developer");',
      "  children.push(",
      "    ...lines.map((line) =>",
      "      React.createElement(",
      '        "div",',
      '        { key: line.key, "data-issue": line.type },',
      "        line.headline,",
      "        line.detail,",
      "        line.hint,",
      "        ...line.links.map((link) =>",
      '          React.createElement("a", { key: link.label, href: link.href }, link.label)',
      "        )",
      "      )",
      "    )",
      "  );",
      "}",
      'const tree = React.createElement("div", null, children);',
      "const stream = rsdw.renderToReadableStream(tree, {});",
      "process.stdout.write(await new Response(stream).text());",
    ].join("\n")
    return execFileSync(
      process.execPath,
      ["--conditions=react-server", "--import", "tsx", "-e", rscScript],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: "production",
          RSC_TEST_CASES: JSON.stringify(cases),
        },
        encoding: "utf8",
      }
    )
  }

  it("drops credential words at separator and camelCase boundaries", () => {
    for (const leak of [
      ...B1_LEAKS,
      "db_pass: hunter2",
      "redis.auth=hunter2",
      "MYSQL_PWD: hunter2",
      "app-session-id=demo123",
      "config['DB_PWD'] = hunter2",
    ]) {
      assert.equal(hasCredential(leak), true, leak)
      for (const html of fields(leak)) {
        assert.doesNotMatch(html, /hunter2|demo123/, leak)
      }
      assert.doesNotMatch(scrubSecrets(leak), /hunter2|demo123/, leak)
    }
  })

  it("keeps ordinary words that merely contain pass, pwd or auth", () => {
    for (const prose of [
      "bypass=true",
      "author=alice",
      "compass=1",
      "trespass=1",
      "authority: local",
      "passport=1",
      "Sort by primary key: id",
      "Key: press Enter",
      "the key: x",
      "`key`: value",
      "monkey: banana",
      "hotkey: F5",
    ]) {
      assert.equal(hasCredential(prose), false, prose)
      assert.equal(scrubSecrets(prose), prose, prose)
    }
  })

  it("recognizes assignments separated by Unicode whitespace", () => {
    for (const leak of B2_LEAKS) {
      assert.equal(hasCredential(leak), true, leak)
      for (const html of fields(leak)) {
        assert.doesNotMatch(html, /hunter2/, leak)
      }
    }
    assert.doesNotMatch(scrubSecrets(B2_LEAKS[0]!), /hunter2/)
    assert.doesNotMatch(scrubSecrets(B2_LEAKS[1]!), /hunter2/)
  })

  it("rejects allowlisted parameters whose form-decoded values are credentials", () => {
    for (const href of B3_URLS) {
      assert.equal(safeHref(href), null, href)
      assert.equal(hasCredential("See " + href), true, href)
    }
    for (const href of [
      "/docs?section=auth-guide",
      "/docs?page=2",
      "/docs#tab=overview",
      "/docs?section=C%2B%2B",
    ]) {
      assert.equal(safeHref(href)?.href, href, href)
    }
    const html = render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: {
          ...BODS,
          signupUrl: "/docs?section=Bearer+demo123",
          docsUrl: "/docs#tab=password+%3A+hunter2",
        },
      },
    ])
    assert.doesNotMatch(html, /demo123|hunter2|<a /)
  })

  it("matches allowlisted parameter names exactly", () => {
    for (const href of [
      "/docs?!page=1",
      "/docs?/page=1",
      "/docs?+page+=1",
      "/docs?page%20=1",
      "/docs?%20page=1",
      "/docs#tab!=1",
    ]) {
      assert.equal(safeHref(href), null, href)
    }
    for (const href of ["/docs?page=1", "/docs?%73ection=a", "/docs?SeCtiOn=auth"]) {
      assert.equal(safeHref(href)?.href, href, href)
    }
  })

  it("scrubs whole quoted credential values that contain spaces", () => {
    assert.equal(scrubSecrets("password='hello hunter2'"), "")
    assert.equal(scrubSecrets('password="hello hunter2"'), "")
    assert.equal(scrubSecrets("Set password=` hello hunter2 ` now"), "Set now")
  })

  it("keeps round-7 leaks out of the production RSC Flight payload", () => {
    const cases = [...B1_LEAKS, ...B2_LEAKS].map((text) => ({
      text,
      href: "",
      fragment: "",
    }))
    cases.push(
      { text: "Feed", href: B3_URLS[0]!, fragment: B3_URLS[1]! },
      { text: "Feed", href: B3_URLS[2]!, fragment: B3_URLS[3]! }
    )
    const payload = flight(cases)
    assert.match(payload, /Bus GPS is off/)
    assert.doesNotMatch(payload, /hunter2|demo123|ZGVtbzpodW50ZXIy/)
  })
})

describe("SourceNotice round-8 regressions", () => {
  const fields = (leak: string): string[] => [
    render([{ ...SAMPLES["unsupported-runtime"], relayHint: leak }]),
    render([{ ...SAMPLES.stale, name: leak }]),
    render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, summary: leak },
      },
    ]),
  ]

  const expectDropped = (leak: string, secret = /hunter2|demo123|abc123def456ghi789jkl012mn|Kj37e9hupjVZE1B4tidnMX/) => {
    assert.equal(hasCredential(leak), true, leak)
    for (const html of fields(leak)) {
      assert.doesNotMatch(html, secret, leak)
    }
    assert.doesNotMatch(scrubSecrets(leak), secret, leak)
  }

  const expectKept = (prose: string) => {
    assert.equal(hasCredential(prose), false, prose)
    assert.equal(scrubSecrets(prose), prose, prose)
  }

  it("checks every segment of a nested property or index chain", () => {
    for (const leak of [
      "config[password][0]=hunter2",
      "config[DB_PASS][0]=hunter2",
      "config[DB_PASS].value=hunter2",
      "credentials[0][value]=hunter2",
      'config["DB_PASS"][0]="hunter2"',
      'a.b["auth"][0].value=demo123',
      "config [ password ] [ 0 ] = hunter2",
      "config . password = hunter2",
      "foo['auth'].bar=hunter2",
      "token[1].x=demo123",
      "config[stripeKey][0]=demo123",
    ]) {
      expectDropped(leak)
    }
    for (const prose of [
      "items[0].name=Oxford Circus",
      "matrix[0][1]=2",
      "user[email]=a",
      "a.b.c=1",
      "list[2]=x",
    ]) {
      expectKept(prose)
    }
  })

  it("recognizes compound key assignments and hyphenated API qualifiers", () => {
    for (const leak of [
      "AZURE_STORAGE_KEY=demo123",
      "OPENAI_KEY=demo123",
      "stripe.key=demo123",
      "stripeKey=demo123",
      "stripeKey: demo123",
      "X-API key: hunter2",
      "BODS-API key: hunter2",
      "my-api key: hunter2",
      "BODS_API key: hunter2",
    ]) {
      expectDropped(leak)
    }
    for (const href of [
      "/docs?section=X-API+key%3A+hunter2",
      "/docs#tab=BODS-API+key%3A+hunter2",
      "/docs?section=my-api+key%3A+hunter2",
      "/docs?section=X-API%2Bkey%253A%2Bhunter2",
    ]) {
      assert.equal(safeHref(href), null, href)
      assert.equal(hasCredential("See " + href), true, href)
    }
    for (const prose of [
      "bypass=true",
      "author=alice",
      "compass=1",
      "trespass=1",
      "authority: local",
      "passport=1",
      "underpass=1",
      "bypassCache=1",
      "db.compass=1",
      "monkey=banana",
      "hotkey=F5",
      "Sort by primary key: id",
      "Key: press Enter",
      "the key: x",
      "API_REFERENCE_KEY",
      "apiReferenceKey",
    ]) {
      expectKept(prose)
    }
    assert.equal(
      safeHref("/docs/api-reference-guide")?.href,
      "/docs/api-reference-guide"
    )
  })

  it("recognizes conventional session-cookie assignments", () => {
    for (const leak of [
      "PHPSESSID=abc123def456ghi789jkl012mn",
      "JSESSIONID=Kj37e9hupjVZE1B4tidnMX",
      "JSESSIONID=demo123",
      "phpsessid=demo123",
      "ASPSESSIONID=demo123",
      "ASPSESSIONIDQWERTYUI=demo123",
      "SESSIONID=demo123",
      "SESSID=demo123",
      "CFID=demo123",
      "CFTOKEN=demo123",
      "connect.sid=demo123",
      "config[connect.sid]=demo123",
      "cookies[PHPSESSID][0]=demo123",
    ]) {
      expectDropped(leak)
    }
    for (const prose of ["sid=1", "consider=1", "confid=1", "jsession=1"]) {
      expectKept(prose)
    }
  })

  it("suppresses credential words followed by another word in the label", () => {
    for (const leak of [
      "password_value=hunter2",
      "token_value=demo123",
      "secret_value=demo123",
      "api_key_value=demo123",
      "auth_token_raw=demo123",
      "password_str=hunter2",
    ]) {
      expectDropped(leak)
    }
    for (const leak of [
      "DB_PASS=hunter2",
      "auth.sessionId=demo123",
      "config[password][0]=hunter2",
      "passwordConfirmation=demo123",
      "password_hash=demo123",
    ]) {
      expectDropped(leak)
    }
    // Flag-like names such as passThrough=1 and passwordRequired=true stay
    // suppressed too: any sensitive word in the label counts.
    for (const flag of ["passThrough=1", "passwordRequired=true"]) {
      assert.equal(hasCredential(flag), true, flag)
    }
    // "Basic Setup" stays rejected: "Setup" is valid Base64 text.
    assert.equal(safeHref("/docs?section=Basic+Setup"), null)
  })

  it("scrubs quoted values that contain escaped quotes", () => {
    assert.equal(scrubSecrets('password="hello \\" hunter2"'), "")
    assert.equal(scrubSecrets("password='a \\' hunter2'"), "")
    assert.equal(scrubSecrets("password=`a \\` hunter2`"), "")
    assert.equal(scrubSecrets("password='a \\\\' hunter2'"), "hunter2'")
  })

  it("rejects a second question mark before a parameter name", () => {
    for (const href of ["/docs??page=1", "/docs?%3Fpage=1", "/docs#??tab=1"]) {
      assert.equal(safeHref(href), null, href)
    }
    for (const href of ["/docs?page=1", "/docs#?tab=1", "/docs#tab=overview"]) {
      assert.equal(safeHref(href)?.href, href, href)
    }
  })

  it("scans a long documentation URL with repeated parameters quickly", () => {
    const url = "/docs?" + "page=1&".repeat(142) + "tab=%2525252520"
    assert.equal(url.length, 1015)
    assert.equal(hasCredential(url), false)
    assert.equal(safeHref(url)?.href, url)
    for (let i = 0; i < 5; i++) hasCredential(url)
    const times = Array.from({ length: 41 }, () => {
      const started = performance.now()
      hasCredential(url)
      return performance.now() - started
    }).sort((a, b) => a - b)
    assert.ok(times[20]! < 5, `median ${times[20]}`)
  })
})

describe("SourceNotice round-9 regressions", () => {
  const fields = (leak: string): string[] => [
    render([{ ...SAMPLES["unsupported-runtime"], relayHint: leak }]),
    render([{ ...SAMPLES.stale, name: leak }]),
    render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, summary: leak },
      },
    ]),
  ]

  const lines = (leak: string): string =>
    JSON.stringify(
      buildSourceNoticeLines(
        [
          { ...SAMPLES["unsupported-runtime"], relayHint: leak },
          { ...SAMPLES.stale, name: leak },
          {
            ...SAMPLES["missing-credentials"],
            credentials: { ...BODS, summary: leak },
          },
        ] as never,
        "developer",
        NOW
      )
    )

  const secret = /hunter2|demo123/

  const expectDropped = (leak: string) => {
    assert.equal(hasCredential(leak), true, leak)
    for (const html of fields(leak)) {
      assert.doesNotMatch(html, secret, leak)
    }
    assert.doesNotMatch(scrubSecrets(leak), secret, leak)
    assert.doesNotMatch(lines(leak), secret, leak)
  }

  const expectKept = (prose: string) => {
    assert.equal(hasCredential(prose), false, prose)
    assert.equal(scrubSecrets(prose), prose, prose)
    assert.ok(lines(prose).includes(prose), prose)
  }

  it("keeps property boundaries across spaced dots and nested indices", () => {
    for (const leak of [
      "config . auth=hunter2",
      "config . pwd=hunter2",
      "config . sessionId=demo123",
      "config . password.value=hunter2",
      "config.password . value=hunter2",
      "config . password . value=hunter2",
      "auth . sessionId=demo123",
      "config[DB_PASS][a[0]]=hunter2",
      'config["DB_PASS"][a[0]]=hunter2',
      "config[DB_PASS][a[b[0]]]=hunter2",
      "config[password][a[0]].value=hunter2",
    ]) {
      expectDropped(leak)
    }
    for (const prose of [
      "items[a[0]].name=Oxford Circus",
      "matrix[a[0]][1]=2",
      "a . b . c=1",
      "config . monkey=banana",
    ]) {
      expectKept(prose)
    }
  })

  it("recognizes qualified keys across bracket and dot boundaries", () => {
    for (const leak of [
      'config["stripe"]["key"]=demo123',
      "config[0].key=hunter2",
      "stripe . key=demo123",
      'stripe["key"]=demo123',
      "stripe[key]=demo123",
      "config.OPENAI_KEY.value=demo123",
      "config.stripeKey.value=demo123",
      "stripeKey.value=demo123",
      "config[stripe][key][0]=demo123",
      "config . stripe . key . value=demo123",
    ]) {
      expectDropped(leak)
    }
    for (const prose of [
      "API_REFERENCE_KEY",
      "apiReferenceKey",
      "Sort by primary key: id",
      "Key: press Enter",
      "the key: x",
      "monkey=banana",
      "hotkey=F5",
      "items[0].name=Oxford Circus",
      "matrix[0][1]=2",
      "user[email]=a",
      "a.b.c=1",
      "list[2]=x",
      "bypass=true",
      "author=alice",
      "compass=1",
      "trespass=1",
      "authority: local",
      "passport=1",
      "underpass=1",
      "bypassCache=1",
      "db.compass=1",
      "sid=1",
      "consider=1",
      "confid=1",
      "jsession=1",
    ]) {
      expectKept(prose)
    }
  })

  it("recognizes mixed-case qualifiers such as TfL before key", () => {
    for (const leak of [
      "TfL key: demo123",
      "TfL Key: demo123",
      "BoDS key: demo123",
      "ApI key: demo123",
      "SsH key: demo123",
      "NrOD key: demo123",
    ]) {
      expectDropped(leak)
    }
    for (const href of [
      "/docs?section=TfL+key%3A+demo123",
      "/docs#tab=TfL+key%3A+hunter2",
      "/docs?section=BoDS+key%3A+demo123",
      "/docs?tab=TfL%2Bkey%253A%2Bdemo123",
    ]) {
      assert.equal(safeHref(href), null, href)
      assert.equal(hasCredential("See " + href), true, href)
      for (const html of fields("See " + href)) {
        assert.doesNotMatch(html, secret, href)
      }
    }
    for (const prose of ["TfL arrivals", "the key: x", "Sort by primary key: id"]) {
      expectKept(prose)
    }
  })

  it("keeps the earlier round-eight suppressions", () => {
    for (const leak of [
      "password_value=hunter2",
      "token_value=demo123",
      "secret_value=demo123",
      "api_key_value=demo123",
      "auth_token_raw=demo123",
      "password_str=hunter2",
      "config . password = hunter2",
      "config[stripeKey][0]=demo123",
    ]) {
      expectDropped(leak)
    }
    assert.equal(scrubSecrets('password="hello \\" hunter2"'), "")
    for (const href of ["/docs??page=1", "/docs?%3Fpage=1", "/docs#??tab=1"]) {
      assert.equal(safeHref(href), null, href)
    }
  })
})

describe("SourceNotice round-10 regressions", () => {
  const fields = (leak: string): string[] => [
    render([{ ...SAMPLES["unsupported-runtime"], relayHint: leak }]),
    render([{ ...SAMPLES.stale, name: leak }]),
    render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, summary: leak },
      },
    ]),
  ]

  const lines = (leak: string): string =>
    JSON.stringify(
      buildSourceNoticeLines(
        [
          { ...SAMPLES["unsupported-runtime"], relayHint: leak },
          { ...SAMPLES.stale, name: leak },
          {
            ...SAMPLES["missing-credentials"],
            credentials: { ...BODS, summary: leak },
          },
        ] as never,
        "developer",
        NOW
      )
    )

  const secret = /hunter2|demo123/

  const expectDropped = (leak: string) => {
    assert.equal(hasCredential(leak), true, leak)
    for (const html of fields(leak)) {
      assert.doesNotMatch(html, secret, leak)
    }
    assert.doesNotMatch(scrubSecrets(leak), secret, leak)
    assert.doesNotMatch(lines(leak), secret, leak)
  }

  const expectKept = (prose: string) => {
    assert.equal(hasCredential(prose), false, prose)
    assert.equal(scrubSecrets(prose), prose, prose)
    const normalized = prose.replace(/\s+/g, " ")
    assert.ok(lines(prose).includes(JSON.stringify(normalized).slice(1, -1)), prose)
  }

  it("handles long, deeply nested, quote-containing and malformed bracket chains", () => {
    const host80 =
      "prod-eu-west-1.reporting.read-replica.cluster-customer-database.example.internal"
    const nested17 =
      "config[DB_PASS]" + "[a".repeat(17) + "[0]" + "]".repeat(17) + "=hunter2"
    const nested50 =
      "config[DB_PASS]" + "[a".repeat(50) + "[0]" + "]".repeat(50) + "=hunter2"
    const longIndex500 = `config[DB_PASS]["${"a".repeat(500)}"]=hunter2`

    for (const leak of [
      `config[DB_PASS]["${host80}"]=hunter2`,
      `config[DB_PASS]["${"x".repeat(79)}"]=hunter2`,
      longIndex500,
      nested17,
      nested50,
      "config[DB_PASS]['a]']=hunter2",
      "config[DB_PASS]['[a']=hunter2",
      "config[DB_PASS]['a]']['b]']=hunter2",
      'config[DB_PASS]["a]"]=hunter2',
      'config[DB_PASS]["a\\"]b"]=hunter2',
      'config[DB_PASS]["a\\\\"]b"]=hunter2',
      'config[DB_PASS]["unterminated]=hunter2',
      "config[DB_PASS][a]]]=hunter2",
      "config[DB_PASS][unclosed=hunter2",
      'config["a]"]["key"]=demo123',
      'config [DB_PASS] ["a]"]=hunter2',
    ]) {
      expectDropped(leak)
    }

    for (const prose of [
      'items["a]"].name=Oxford Circus',
      `items["${"station-name ".repeat(8).trim()}"].name=Oxford Circus`,
      "foo [key: hello]",
    ]) {
      expectKept(prose)
    }
  })

  it("keeps property chains connected across asymmetric whitespace before dots", () => {
    for (const leak of [
      "config.password .value=hunter2",
      "config.DB_PASS .value=hunter2",
      "config.stripeKey .value=demo123",
      "config[0].key .value=hunter2",
      "stripe .key: hunter2",
      "config.password\n.value=hunter2",
      "config.password\r\n.value=hunter2",
      "config.password\t.value=hunter2",
      "config [0] .key .value=hunter2",
      "config[DB_PASS] .value=hunter2",
    ]) {
      expectDropped(leak)
    }

    for (const prose of ["a .b=1", "items[0] .name=Oxford Circus"]) {
      expectKept(prose)
    }
    assert.equal(hasCredential("a\n.b=1"), false)
    assert.equal(scrubSecrets("a\n.b=1"), "a\n.b=1")
  })

  it("recognizes mixed-case credential qualifiers after separator prefixes", () => {
    for (const leak of [
      "X-TfL key: demo123",
      "X-ApI key: hunter2",
      "BODS-ApI key: hunter2",
      "x-tfl-api key: demo123",
      "foo_TfL key: demo123",
      "foo.BoDS key: demo123",
      "X-SsH key: demo123",
      "X-NrOD key: demo123",
    ]) {
      expectDropped(leak)
    }

    for (const href of [
      "/docs?section=X-TfL+key%3A+demo123",
      "/docs#tab=X-ApI+key%3A+hunter2",
      "/docs?section=BODS-ApI+key%3A+demo123",
      "/docs?tab=foo_TfL%2Bkey%253A%2Bdemo123",
      "/docs#section=x-tfl-api+key%3A+demo123",
    ]) {
      assert.equal(safeHref(href), null, href)
      assert.equal(hasCredential("See " + href), true, href)
      for (const html of fields("See " + href)) {
        assert.doesNotMatch(html, secret, href)
      }
    }

    for (const prose of [
      "X-Primary key: id",
      "the key: x",
      "Sort by primary key: id",
    ]) {
      expectKept(prose)
    }
  })

  it("scans long, deeply nested, malformed and multi-separator bracket chains in linear time", () => {
    const cases = [
      `config[DB_PASS]["${"a.".repeat(250)}"]=hunter2`,
      "config[DB_PASS]" + "[a".repeat(50) + "[0]" + "]".repeat(50) + "=hunter2",
      "config[DB_PASS]" + "[".repeat(1001) + "=hunter2",
      "[a]]]".repeat(200) + "=1",
      "[".repeat(1022) + "=1",
      "[a=x]".repeat(204),
      "[a:b]".repeat(204),
      "[1:2]".repeat(204),
      "[i:]".repeat(255),
      "[[a]=1]".repeat(146),
      "]=x".repeat(341),
      "[".repeat(256) + "]=a".repeat(256),
      "[".repeat(96) + "12345.".repeat(96) + "x" + "]=a".repeat(96),
      "x.".repeat(256) + "x key" + "[:]".repeat(169),
      "*".repeat(512) + "a" + "[:]".repeat(170),
    ]
    for (const input of cases) {
      const stale = [{ ...SAMPLES.stale, name: input }] as never
      for (let i = 0; i < 5; i++) {
        hasCredential(input)
        buildSourceNoticeLines(stale, "developer", NOW)
      }
      const scanTimes = Array.from({ length: 41 }, () => {
        const started = performance.now()
        hasCredential(input)
        return performance.now() - started
      }).sort((a, b) => a - b)
      const lineTimes = Array.from({ length: 41 }, () => {
        const started = performance.now()
        buildSourceNoticeLines(stale, "developer", NOW)
        return performance.now() - started
      }).sort((a, b) => a - b)
      assert.ok(
        scanTimes[20]! < 2,
        `hasCredential median ${scanTimes[20]}ms for len=${input.length}`
      )
      assert.ok(
        lineTimes[20]! < 2,
        `buildSourceNoticeLines median ${lineTimes[20]}ms for len=${input.length}`
      )
    }
    // Verify linear scaling (4x input length must stay well below quadratic 16x).
    const measureMedian = (input: string): number => {
      for (let i = 0; i < 10; i++) hasCredential(input)
      const times = Array.from({ length: 41 }, () => {
        const started = performance.now()
        hasCredential(input)
        return performance.now() - started
      }).sort((a, b) => a - b)
      return times[20]!
    }
    const assertLinear = (label: string, smallInput: string, largeInput: string) => {
      const small = measureMedian(smallInput)
      const large = measureMedian(largeInput)
      assert.ok(
        large < Math.max(0.25, small * 8),
        `${label} scaling looks super-linear: small=${small}ms vs large=${large}ms`
      )
    }
    assertLinear(
      "nested",
      "[".repeat(64) + "]=a".repeat(64),
      "[".repeat(256) + "]=a".repeat(256)
    )
    assertLinear(
      "digit-heavy",
      "[".repeat(24) + "12345.".repeat(24) + "x" + "]=a".repeat(24),
      "[".repeat(96) + "12345.".repeat(96) + "x" + "]=a".repeat(96)
    )
    assertLinear(
      "repeated bare-key qualifier",
      "x.".repeat(64) + "x key" + "[:]".repeat(41),
      "x.".repeat(256) + "x key" + "[:]".repeat(169)
    )
    assertLinear(
      "repeated opening formatting",
      "*".repeat(128) + "a" + "[:]".repeat(42),
      "*".repeat(512) + "a" + "[:]".repeat(170)
    )
  })
})

describe("SourceNotice round-11 regressions", () => {
  const fields = (leak: string): string[] => [
    render([{ ...SAMPLES["unsupported-runtime"], relayHint: leak }]),
    render([{ ...SAMPLES.stale, name: leak }]),
    render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, summary: leak },
      },
    ]),
  ]

  const lines = (leak: string): string =>
    JSON.stringify(
      buildSourceNoticeLines(
        [
          { ...SAMPLES["unsupported-runtime"], relayHint: leak },
          { ...SAMPLES.stale, name: leak },
          {
            ...SAMPLES["missing-credentials"],
            credentials: { ...BODS, summary: leak },
          },
        ] as never,
        "developer",
        NOW
      )
    )

  const secret = /hunter2|demo123/

  const expectDropped = (leak: string) => {
    assert.equal(hasCredential(leak), true, leak)
    for (const html of fields(leak)) {
      assert.doesNotMatch(html, secret, leak)
    }
    assert.doesNotMatch(scrubSecrets(leak), secret, leak)
    assert.doesNotMatch(lines(leak), secret, leak)
  }

  const expectKept = (prose: string) => {
    assert.equal(hasCredential(prose), false, prose)
    assert.equal(scrubSecrets(prose), prose, prose)
    const normalized = prose.replace(/\s+/g, " ")
    assert.ok(lines(prose).includes(JSON.stringify(normalized).slice(1, -1)), prose)
  }

  it("preserves earlier sensitive properties across malformed bracket tails", () => {
    const boundary1024 = "config[DB_PASS]" + "[".repeat(1001) + "=hunter2"
    assert.equal(boundary1024.length, 1024)
    for (const leak of [
      "config[DB_PASS]['a[b']]=hunter2",
      "config[DB_PASS]['[']]=hunter2",
      "config[DB_PASS][a]][b]]=hunter2",
      "config[DB_PASS][ unclosed=hunter2",
      "config[DB_PASS] [unclosed=hunter2",
      'config[DB_PASS]["host"=hunter2',
      "config[DB_PASS][=hunter2",
      boundary1024,
      `config[DB_PASS]["${"a.".repeat(250)}"]=hunter2`,
    ]) {
      expectDropped(leak)
    }

    for (const prose of [
      "foo [key: hello]",
      "Note [don't] foo [key: hello]",
      'Say "key": hello',
      'items["a]"].name=Oxford Circus',
    ]) {
      expectKept(prose)
    }
  })

  it("retains whole normalized qualifiers alongside prefixed final-part qualifiers", () => {
    for (const leak of [
      "A.P.I key: hunter2",
      "A-P-I key: hunter2",
      "S.S.H key: hunter2",
      "T.F.L key: hunter2",
      "X-TfL key: demo123",
      "X-ApI key: hunter2",
      "BODS-ApI key: hunter2",
      "x-tfl-api key: demo123",
      "foo_TfL key: demo123",
    ]) {
      expectDropped(leak)
    }

    for (const href of [
      "/docs?section=A.P.I+key%3A+hunter2",
      "/docs#tab=S.S.H+key%3A+demo123",
      "/docs?section=X-TfL+key%3A+demo123",
      "/docs#tab=X-ApI+key%3A+hunter2",
      "/docs?section=BODS-ApI+key%3A+demo123",
    ]) {
      assert.equal(safeHref(href), null, href)
      assert.equal(hasCredential("See " + href), true, href)
      for (const html of fields("See " + href)) {
        assert.doesNotMatch(html, secret, href)
      }
    }

    for (const prose of [
      "X-Primary key: id",
      "the key: x",
      "Sort by primary key: id",
    ]) {
      expectKept(prose)
    }
  })

  it("handles $, Unicode identifier suffixes and backtick-quoted indices", () => {
    for (const leak of [
      "config.password.$value=hunter2",
      "config.DB_PASS.$value=hunter2",
      "config.password.値=hunter2",
      "config.stripeKey.$value=hunter2",
      "config.stripeKey.値=hunter2",
      "config[DB_PASS][`a[`]=hunter2",
      "config[DB_PASS][`a\\`[`]=hunter2",
      "config[`a[`][`key`]=demo123",
    ]) {
      expectDropped(leak)
    }

    for (const prose of [
      "$value=1",
      "café: open",
      "items[0].$name=Oxford Circus",
      "items[0].値=Oxford Circus",
      "items[`a[`].name=Oxford Circus",
    ]) {
      expectKept(prose)
    }
  })
})

describe("SourceNotice round-12 regressions", () => {
  const fields = (leak: string): string[] => [
    render([{ ...SAMPLES["unsupported-runtime"], relayHint: leak }]),
    render([{ ...SAMPLES.stale, name: leak }]),
    render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, summary: leak },
      },
    ]),
  ]

  const lines = (leak: string): string =>
    JSON.stringify(
      buildSourceNoticeLines(
        [
          { ...SAMPLES["unsupported-runtime"], relayHint: leak },
          { ...SAMPLES.stale, name: leak },
          {
            ...SAMPLES["missing-credentials"],
            credentials: { ...BODS, summary: leak },
          },
        ] as never,
        "developer",
        NOW
      )
    )

  const secret = /hunter2|demo123/

  const expectDropped = (leak: string) => {
    assert.equal(hasCredential(leak), true, leak)
    for (const html of fields(leak)) {
      assert.doesNotMatch(html, secret, leak)
    }
    assert.doesNotMatch(scrubSecrets(leak), secret, leak)
    assert.doesNotMatch(lines(leak), secret, leak)
  }

  const expectKept = (prose: string) => {
    assert.equal(hasCredential(prose), false, prose)
    assert.equal(scrubSecrets(prose), prose, prose)
    const normalized = prose.replace(/\s+/g, " ")
    assert.ok(lines(prose).includes(JSON.stringify(normalized).slice(1, -1)), prose)
  }

  it("does not let prose apostrophes corrupt bracket matching", () => {
    for (const leak of [
      "[don't] config[DB_PASS]['prod db']='hunter2'",
      "[don't] config['DB_PASS']['prod db']='hunter2'",
      `[don't] config[DB_PASS]["prod db"]='hunter2'`,
      "config[DB_PASS][O'Brien]='hunter2'",
      "['unclosed] config[DB_PASS]['prod db']='hunter2'",
    ]) {
      expectDropped(leak)
    }

    for (const prose of [
      "foo [key: hello]",
      "Note [don't] foo [key: hello]",
      "Note [don't] foo [key: hello] don't",
      'Say "key": hello',
      'Say "a key": hello',
    ]) {
      expectKept(prose)
    }
  })

  it("preserves earlier sensitive properties across balanced-tail and quoted malformed indices", () => {
    for (const leak of [
      "config[DB_PASS][host=hunter2]",
      "[config[DB_PASS][prod=hunter2]",
      'config[DB_PASS]["a b"=hunter2',
      'config[DB_PASS]["a\\"b"=hunter2',
      "config[DB_PASS]['a/b'=hunter2",
      "config[DB_PASS][`a\\`b`=hunter2",
      "config[DB_PASS][a[b]['a b'=hunter2",
    ]) {
      expectDropped(leak)
    }

    const href = "/docs?section=config%5BDB_PASS%5D%5B%22a+b%22%3A+hunter2"
    assert.equal(safeHref(href), null, href)
    assert.equal(hasCredential("See " + href), true, href)
    for (const html of fields("See " + href)) {
      assert.doesNotMatch(html, secret, href)
    }
  })

  it("recognizes astral Unicode identifiers and underscore-only property suffixes", () => {
    for (const leak of [
      "config.password.\u{10400}=hunter2",
      "config.password.\u{10400}value=hunter2",
      "config.DB_PASS.\u{20BB7}=hunter2",
      "config.password._=hunter2",
      "config.password.__=hunter2",
      "config.DB_PASS._=hunter2",
      "config.stripeKey._=hunter2",
    ]) {
      expectDropped(leak)
    }

    for (const href of [
      "/docs?section=config.password.%F0%90%90%80%3A+hunter2",
      "/docs#tab=config.password._%3A+hunter2",
    ]) {
      assert.equal(safeHref(href), null, href)
      assert.equal(hasCredential("See " + href), true, href)
      for (const html of fields("See " + href)) {
        assert.doesNotMatch(html, secret, href)
      }
    }

    for (const prose of [
      "$value=1",
      "café: open",
      "items[0].$name=Oxford Circus",
      "items[0].値=Oxford Circus",
    ]) {
      expectKept(prose)
    }
  })

  it("recognizes prefixed, internally separated credential qualifiers without flagging hyphenated prose", () => {
    for (const leak of [
      "BODS-A.P.I key: hunter2",
      "X-A.P.I key: hunter2",
      "X-A-P-I key: hunter2",
      "X-T.F.L key: hunter2",
      "X.S.S.H key: hunter2",
    ]) {
      expectDropped(leak)
    }

    for (const href of [
      "/docs?section=BODS-A.P.I+key%3A+hunter2",
      "/docs#tab=X-A-P-I+key%3A+hunter2",
    ]) {
      assert.equal(safeHref(href), null, href)
      assert.equal(hasCredential("See " + href), true, href)
      for (const html of fields("See " + href)) {
        assert.doesNotMatch(html, secret, href)
      }
    }

    for (const prose of [
      "Re-fresh key: F5",
      "X-Primary key: id",
      "the key: x",
      "Sort by primary key: id",
    ]) {
      expectKept(prose)
    }
  })
})

describe("SourceNotice round-13 regressions", () => {
  const fields = (leak: string): string[] => [
    render([{ ...SAMPLES["unsupported-runtime"], relayHint: leak }]),
    render([{ ...SAMPLES.stale, name: leak }]),
    render([
      {
        ...SAMPLES["missing-credentials"],
        credentials: { ...BODS, summary: leak },
      },
    ]),
  ]

  const lines = (leak: string): string =>
    JSON.stringify(
      buildSourceNoticeLines(
        [
          { ...SAMPLES["unsupported-runtime"], relayHint: leak },
          { ...SAMPLES.stale, name: leak },
          {
            ...SAMPLES["missing-credentials"],
            credentials: { ...BODS, summary: leak },
          },
        ] as never,
        "developer",
        NOW
      )
    )

  const secret = /hunter2|demo123/

  const expectDropped = (leak: string) => {
    assert.equal(hasCredential(leak), true, leak)
    for (const html of fields(leak)) {
      assert.doesNotMatch(html, secret, leak)
    }
    assert.doesNotMatch(lines(leak), secret, leak)
  }

  const expectRejectedUrls = (urls: readonly string[]) => {
    for (const href of urls) {
      assert.equal(safeHref(href), null, href)
      assert.equal(hasCredential("See " + href), true, href)
      for (const html of fields("See " + href)) {
        assert.doesNotMatch(html, secret, href)
      }
      assert.doesNotMatch(lines("See " + href), secret, href)
    }
  }

  const expectKept = (prose: string) => {
    assert.equal(hasCredential(prose), false, prose)
    assert.equal(scrubSecrets(prose), prose, prose)
  }

  it("preserves credential properties across quoted expressions containing brackets", () => {
    for (const leak of [
      'config[DB_PASS][("]")]=hunter2',
      'config[DB_PASS][foo("]")]=hunter2',
      'config[DB_PASS]["prod]" + env]=hunter2',
      "config[DB_PASS][`]`+i]=hunter2",
    ]) {
      expectDropped(leak)
    }

    expectRejectedUrls([
      "/docs?section=DB_PASS%5B(%22%5D%22)%5D%3A+hunter2",
      "/docs#tab=DB_PASS%5B(%22%5D%22)%5D%3A+hunter2",
    ])
  })

  it("prevents earlier prose apostrophes from corrupting subsequent bracket groups", () => {
    for (const leak of [
      `['tis] config[DB_PASS]["a']/[b"]=hunter2`,
      "['tis] config[OPENAI_KEY][users']=hunter2",
    ]) {
      expectDropped(leak)
    }

    expectRejectedUrls([
      "/docs?section=%5B'tis%5D+DB_PASS%5B%22a'%5D%2F%5Bb%22%5D%3A+hunter2",
    ])
  })

  it("recovers sensitive prefixes across spaced balanced tails and unmatched quoted tails", () => {
    for (const leak of [
      "config[DB_PASS] [host=hunter2]",
      'config[DB_PASS] ["a b"=hunter2]',
      'config[DB_PASS]["a b=hunter2',
      'config[DB_PASS]["a b=hunter2]',
      'config[DB_PASS]["host=hunter2]',
      "config[DB_PASS]['a/b=hunter2",
      'config[DB_PASS]["a\\"b=hunter2',
      "config[DB_PASS][a[b] [prod=hunter2]]",
      "config[DB_PASS][O'Brien=hunter2]",
    ]) {
      expectDropped(leak)
    }

    expectRejectedUrls([
      "/docs?section=config%5BDB_PASS%5D+%5Bhost%3A+hunter2%5D",
      "/docs#tab=config%5BDB_PASS%5D%5B%22a+b%3A+hunter2",
      "/docs?section=config%5BDB_PASS%5D%5B%22host%3A+hunter2%5D",
    ])

    for (const prose of [
      "foo [key: hello]",
      "Note [don't] foo [key: hello]",
      "Note [don't] foo [key: hello] don't",
      'Say "key": hello',
      'Say "a key": hello',
    ]) {
      expectKept(prose)
    }
  })

  it("recognizes underscore-formatted quoted and emphasized credential labels while keeping underscore segments", () => {
    for (const leak of [
      "__`password`__: hunter2",
      "_`DB_PASS`_=hunter2",
      '_"password"_=hunter2',
      '__"password"__=hunter2',
      "__**password**__: hunter2",
      "_ password _=hunter2",
      "config.password._=hunter2",
      "config.password.__=hunter2",
      "config.DB_PASS._=hunter2",
      "config.stripeKey._=hunter2",
      "_.key: hunter2",
    ]) {
      expectDropped(leak)
    }

    expectRejectedUrls([
      "/docs?section=__%60password%60__%3A+hunter2",
      "/docs#tab=_%22password%22_%3A+hunter2",
    ])
  })

  it("retains non-ASCII, $ and underscore-only property prefixes before key", () => {
    for (const leak of [
      "設定.key.value=hunter2",
      '設定["key"].value=hunter2',
      "$.key.value=hunter2",
      "_.key.value=hunter2",
      "設定.key: hunter2",
      "$.key: hunter2",
      "_.key: hunter2",
    ]) {
      expectDropped(leak)
    }

    expectRejectedUrls([
      "/docs?section=%E8%A8%AD%E5%AE%9A.key%3A+hunter2",
      "/docs#tab=%24.key%3A+hunter2",
      "/docs?section=_.key%3A+hunter2",
    ])
  })

  it("recognizes partially separated credential qualifiers without flagging hyphenated prose", () => {
    for (const leak of [
      "A.PI key: hunter2",
      "AP-I key: hunter2",
      "A-PI key: hunter2",
      "Tf.L key: hunter2",
      "Tf-L key: hunter2",
      "SS-H key: hunter2",
      "BOD-S key: hunter2",
      "B.O.DS key: hunter2",
    ]) {
      expectDropped(leak)
    }

    expectRejectedUrls([
      "/docs?section=AP-I+key%3A+hunter2",
      "/docs#tab=Tf.L+key%3A+hunter2",
    ])

    for (const prose of [
      "Re-fresh key: F5",
      "X-Primary key: id",
      "the key: x",
      "Sort by primary key: id",
      "Jean-Paul key: F5",
      "J.S. Smith key: F5",
      "D-pad key: Enter",
      "re-open key: F5",
    ]) {
      expectKept(prose)
    }
  })
})
