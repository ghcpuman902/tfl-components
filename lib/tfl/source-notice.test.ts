import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { SourceNotice } from "@/components/tfl/source-notice"
import {
  normalizeSourceIssue,
  isPluralName,
  buildSourceNoticeLines,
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
      /Set BODS_API_KEY ?, or pass providers: \{ bods: \{ apiKey \} \} to tfl-ts\./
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

  it("unsupported-runtime: Node or relay, with the relay env hint", () => {
    const copy = text(render([SAMPLES["unsupported-runtime"]]))
    assert.match(copy, /Train movements need a Node server or a relay\./)
    assert.match(copy, /Set TFL_RELAY_URL on the server\./)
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
      /Bus GPS needs a Node server or a relay\./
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

  it("renders nothing for empty, missing, or unknown issues", () => {
    assert.equal(render([]), "")
    assert.equal(
      renderToStaticMarkup(createElement(SourceNotice, { issues: undefined })),
      ""
    )
    assert.equal(render([{ type: "mystery", providerId: "bods" }]), "")
    assert.equal(render([null, "stale", 3, { type: "stale" }]), "")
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
