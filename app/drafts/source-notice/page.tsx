import type { Metadata } from "next"
import { SourceNotice } from "@/components/tfl/source-notice"
import { DocsReadableWidth } from "@/components/docs/docs-readable-width"
import type { SourceNoticeAudience } from "@/lib/tfl/source-issue"

export const metadata: Metadata = {
  title: "Draft: Source notice",
  description: "Notes shown when an optional data source is off or behind.",
  robots: { index: false, follow: false },
}

const BODS_CREDENTIALS = {
  kind: "api-key",
  envVars: ["BODS_API_KEY"],
  configKeys: ["apiKey"],
  free: true,
  signupUrl: "https://www.bus-data.dft.gov.uk/",
  docsUrl: "https://data.bus-data.dft.gov.uk/guidance/",
  summary: "Register for a free BODS API key.",
}

const NROD_CREDENTIALS = {
  kind: "username-password",
  envVars: ["NROD_USERNAME", "NROD_PASSWORD"],
  configKeys: ["username", "password"],
  free: true,
  signupUrl: "https://publicdatafeeds.networkrail.co.uk/",
  docsUrl: "https://wiki.openraildata.com/",
  summary: "a free Network Rail Open Data account",
}

const NOW = Date.UTC(2026, 10, 27, 12, 0, 0)

const SAMPLES: { label: string; issues: unknown[] }[] = [
  {
    label: "missing-credentials",
    issues: [
      {
        type: "missing-credentials",
        providerId: "bods",
        name: "Bus GPS",
        credentials: BODS_CREDENTIALS,
        affects: ["vehicle-positions"],
      },
    ],
  },
  {
    label: "invalid-credentials",
    issues: [
      {
        type: "invalid-credentials",
        providerId: "bods",
        name: "Bus GPS",
        credentials: BODS_CREDENTIALS,
      },
    ],
  },
  {
    label: "unsupported-runtime",
    issues: [
      {
        type: "unsupported-runtime",
        providerId: "nrod",
        name: "Train movements",
        needs: "relay",
      },
    ],
  },
  {
    label: "relay-unreachable",
    issues: [
      {
        type: "relay-unreachable",
        providerId: "nrod",
        name: "Train movements",
        since: NOW - 4 * 60_000,
      },
    ],
  },
  {
    label: "stale",
    issues: [
      {
        type: "stale",
        providerId: "bods",
        name: "Bus GPS",
        ageMs: 150_000,
      },
    ],
  },
  {
    label: "stale, age unknown",
    issues: [
      {
        type: "stale",
        providerId: "nrod",
        name: "Train movements",
      },
    ],
  },
  {
    label: "missing-credentials + stale (Network Rail)",
    issues: [
      {
        type: "missing-credentials",
        providerId: "nrod",
        name: "Train movements",
        credentials: NROD_CREDENTIALS,
        affects: ["movements"],
      },
      {
        type: "stale",
        providerId: "bods",
        name: "Bus GPS",
        ageMs: 150_000,
      },
      {
        type: "stale",
        providerId: "bods",
        name: "Bus GPS",
        ageMs: 150_000,
      },
    ],
  },
]

const AUDIENCES: SourceNoticeAudience[] = ["developer", "visitor"]

export default function SourceNoticeDraftPage() {
  return (
    <DocsReadableWidth>
      <article className="space-y-8">
        <header className="space-y-1">
          <p className="text-sm text-muted-foreground">Draft</p>
          <h1 className="tfl-title text-3xl text-foreground">Source notice</h1>
        </header>
        {AUDIENCES.map((audience) => (
          <section
            key={audience}
            className="space-y-4"
            aria-labelledby={`audience-${audience}`}
            data-audience-section={audience}
          >
            <h2
              id={`audience-${audience}`}
              className="text-lg font-semibold capitalize"
            >
              {audience}
            </h2>
            {SAMPLES.map((sample) => (
              <div key={sample.label} className="space-y-1.5">
                <p className="px-1 text-xs text-muted-foreground">
                  {sample.label}
                </p>
                <SourceNotice
                  issues={sample.issues}
                  audience={audience}
                  now={NOW}
                />
              </div>
            ))}
          </section>
        ))}
        <section className="space-y-1.5" aria-labelledby="empty-heading">
          <h2 id="empty-heading" className="text-lg font-semibold">
            Empty and unknown
          </h2>
          <SourceNotice issues={[]} />
          <SourceNotice issues={[{ type: "mystery", providerId: "x" }]} />
          <p className="px-1 text-xs text-muted-foreground">
            Nothing renders for empty or unknown issues.
          </p>
        </section>
      </article>
    </DocsReadableWidth>
  )
}
