import type {
  Capability,
  CredentialSpec,
  SourceIssue,
  SourceNoticeAudience,
} from "@/lib/tfl/source-issue"

export type SourceNoticeLink = {
  label: string
  href: string
  external: boolean
}

export type SourceNoticeLine = {
  key: string
  type: SourceIssue["type"]
  headline: string
  detail?: string
  hint?: string
  links: SourceNoticeLink[]
}

const KNOWN_TYPES = new Set<string>([
  "missing-credentials",
  "invalid-credentials",
  "unsupported-runtime",
  "relay-unreachable",
  "stale",
  "rate-limited",
  "no-coverage",
  "unavailable",
])

/** Default env var per provider, used when a credential spec has no envVars. */
const DEFAULT_ENV_VARS: Record<string, string> = {
  bods: "BODS_API_KEY",
  "tfl-unified": "TFL_APP_KEY",
  nrod: "NROD_USERNAME",
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

const str = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined

const num = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : []

/**
 * Only http(s) and site-relative links are rendered. Anything else
 * (`javascript:`, `data:`, protocol-relative) is dropped.
 */
export const safeHref = (
  value: unknown
): { href: string; external: boolean } | null => {
  const raw = str(value)?.trim()
  if (!raw) return null
  if (raw.startsWith("/") && !raw.startsWith("//")) {
    return { href: raw, external: false }
  }
  try {
    const url = new URL(raw)
    if (url.protocol === "https:" || url.protocol === "http:") {
      return { href: url.href, external: true }
    }
  } catch {
    return null
  }
  return null
}

const SECRET_PATTERNS: readonly RegExp[] = [
  /\b[0-9a-f]{16,}\b/gi,
  /\b[A-Za-z0-9_-]{28,}\b/g,
  /\b(?:api[_-]?key|app[_-]?key|token|secret|password)\s*[=:]\s*\S+/gi,
]

/** Drops text that looks like a key or token, in case one leaks into a field. */
export const scrubSecrets = (value: string): string => {
  let next = value
  for (const pattern of SECRET_PATTERNS) next = next.replace(pattern, "")
  return next.replace(/\s{2,}/g, " ").trim()
}

const readCredentials = (value: unknown): CredentialSpec | null => {
  if (!isRecord(value)) return null
  const kind = str(value.kind)
  return {
    kind: kind === "username-password" || kind === "url" ? kind : "api-key",
    envVars: strings(value.envVars),
    configKeys: strings(value.configKeys),
    free: value.free !== false,
    signupUrl: str(value.signupUrl) ?? "",
    docsUrl: str(value.docsUrl) ?? "",
    summary: str(value.summary) ?? "",
  }
}

/**
 * Accepts the plan's `type` shape and the installed tfl-ts `kind` shape.
 * Returns null for anything unknown or malformed. Only known fields are
 * copied, so extra fields never reach the UI.
 */
export const normalizeSourceIssue = (input: unknown): SourceIssue | null => {
  if (!isRecord(input)) return null
  const type = str(input.type) ?? str(input.kind)
  const providerId = str(input.providerId)
  if (!type || !KNOWN_TYPES.has(type) || !providerId) return null
  const name = str(input.name) ?? providerId
  switch (type) {
    case "missing-credentials": {
      const credentials = readCredentials(input.credentials)
      if (!credentials) return null
      return {
        type,
        providerId,
        name,
        credentials,
        affects: strings(input.affects) as Capability[],
      }
    }
    case "invalid-credentials": {
      const credentials = readCredentials(input.credentials)
      if (!credentials) return null
      return { type, providerId, name, credentials }
    }
    case "unsupported-runtime":
      return {
        type,
        providerId,
        name,
        needs: input.needs === "relay" ? "relay" : "node",
        relayHint: str(input.relayHint),
      }
    case "relay-unreachable":
      return { type, providerId, name, since: num(input.since) ?? Number.NaN }
    case "stale":
      return { type, providerId, name, ageMs: num(input.ageMs) ?? 0 }
    case "rate-limited":
      return { type, providerId, name, retryAfterMs: num(input.retryAfterMs) }
    case "no-coverage":
      return {
        type,
        providerId,
        name,
        mode: (str(input.mode) ?? "bus") as never,
      }
    default:
      return { type: "unavailable", providerId, name }
  }
}

export const formatAge = (ms: number): string => {
  if (!Number.isFinite(ms) || ms < 0) return "a while"
  const seconds = Math.round(ms / 1000)
  if (seconds < 90) return `${Math.max(seconds, 1)} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 90) return `${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 36) return `${hours} h`
  return `${Math.round(hours / 24)} days`
}

const link = (label: string, url: unknown): SourceNoticeLink[] => {
  const safe = safeHref(url)
  return safe ? [{ label, ...safe }] : []
}

const configHint = (
  providerId: string,
  credentials: CredentialSpec
): string => {
  const env =
    credentials.envVars?.find(Boolean) ??
    DEFAULT_ENV_VARS[providerId] ??
    undefined
  const configKey = credentials.configKeys.find(Boolean)
  const config = configKey
    ? `pass \`providers: { ${providerId}: { ${configKey} } }\` to tfl-ts`
    : undefined
  if (env && config) return `Set \`${env}\`, or ${config}.`
  if (env) return `Set \`${env}\`, or pass the key in the provider config.`
  if (config) return `${config[0]!.toUpperCase()}${config.slice(1)}.`
  return "Add the key to the server config."
}

/** "Register for a free BODS API key." reads as "a free BODS API key". */
const needsPhrase = (summary: string): string => {
  const text = summary.replace(/[.!?]+$/, "")
  const rest = text.replace(/^register for\s+/i, "")
  return rest === text ? text : rest
}

/**
 * Plural subject names such as "Train movements" take "are" and "need".
 * A last word ending in s counts as plural unless it is an acronym (GPS,
 * BODS) or a singular word ending in s (status, bus, access).
 */
const PLURAL_WORDS = new Set([
  "movements",
  "positions",
  "arrivals",
  "services",
  "updates",
  "trains",
  "buses",
])
const SINGULAR_S_WORDS = new Set(["status", "bus", "pass", "access", "news"])

export const isPluralName = (name: string): boolean => {
  const last = name.trim().split(/\s+/).pop() ?? ""
  const lower = last.toLowerCase()
  if (PLURAL_WORDS.has(lower)) return true
  if (!/s$/.test(lower) || /(ss|us|is)$/.test(lower)) return false
  if (SINGULAR_S_WORDS.has(lower)) return false
  return last !== last.toUpperCase()
}

const be = (name: string): string => (isPluralName(name) ? "are" : "is")

const endSentence = (text: string): string =>
  /[.!?]$/.test(text) ? text : `${text}.`

const visitorHeadline = (issues: readonly SourceIssue[]): string => {
  const positions = issues.some(
    (issue) =>
      issue.providerId === "bods" ||
      (issue.type === "missing-credentials" &&
        issue.affects?.includes("vehicle-positions"))
  )
  return positions
    ? "Live bus positions aren't available right now."
    : "Some live data isn't available right now."
}

const developerLine = (
  issue: SourceIssue,
  now?: number
): SourceNoticeLine | null => {
  const name = scrubSecrets(issue.name ?? issue.providerId) || "This source"
  const key = `${issue.providerId}:${issue.type}`
  switch (issue.type) {
    case "missing-credentials": {
      const summary = scrubSecrets(issue.credentials.summary)
      return {
        key,
        type: issue.type,
        headline: summary
          ? `${name} ${be(name)} off. Needs ${needsPhrase(summary)}.`
          : `${name} ${be(name)} off.`,
        hint: configHint(issue.providerId, issue.credentials),
        links: [
          ...link("Get a key", issue.credentials.signupUrl),
          ...link("Docs", issue.credentials.docsUrl),
        ],
      }
    }
    case "invalid-credentials":
      return {
        key,
        type: issue.type,
        headline: `${name} rejected the key.`,
        links: link(
          "Check it",
          issue.credentials.docsUrl || issue.credentials.signupUrl
        ),
      }
    case "unsupported-runtime": {
      const hint = issue.relayHint ? scrubSecrets(issue.relayHint) : ""
      return {
        key,
        type: issue.type,
        headline: `${name} ${isPluralName(name) ? "need" : "needs"} a Node server or a relay.`,
        hint: hint ? endSentence(hint) : "Set `TFL_RELAY_URL` on the server.",
        links: [],
      }
    }
    case "relay-unreachable":
    case "stale": {
      const age =
        issue.type === "stale"
          ? formatAge(issue.ageMs)
          : now === undefined
            ? undefined
            : formatAge(now - issue.since)
      return {
        key,
        type: issue.type,
        headline:
          age === undefined
            ? `${name} ${be(name)} behind.`
            : `${name} ${be(name)} behind by ${age}.`,
        detail: "Arrivals still come from TfL.",
        links: [],
      }
    }
    case "rate-limited":
      return {
        key,
        type: issue.type,
        headline: `${name} ${be(name)} rate-limited.`,
        detail: "Arrivals still come from TfL.",
        links: [],
      }
    case "no-coverage":
    case "unavailable":
      return {
        key,
        type: issue.type,
        headline: `${name} ${isPluralName(name) ? "aren't" : "isn't"} available right now.`,
        detail: "Arrivals still come from TfL.",
        links: [],
      }
  }
}

/**
 * Turns raw issues into the lines to render. Unknown issues are dropped and
 * repeats of the same provider and type collapse into one line. Visitors get
 * one calm line with no setup copy or links.
 */
export const buildSourceNoticeLines = (
  issues: readonly unknown[] | null | undefined,
  audience: SourceNoticeAudience,
  now?: number
): SourceNoticeLine[] => {
  if (!Array.isArray(issues)) return []
  const normalized: SourceIssue[] = []
  const seen = new Set<string>()
  for (const raw of issues) {
    const issue = normalizeSourceIssue(raw)
    if (!issue) continue
    const key = `${issue.providerId}:${issue.type}`
    if (seen.has(key)) continue
    seen.add(key)
    normalized.push(issue)
  }
  if (normalized.length === 0) return []
  if (audience === "visitor") {
    return [
      {
        key: "visitor",
        type: normalized[0]!.type,
        headline: visitorHeadline(normalized),
        links: [],
      },
    ]
  }
  return normalized
    .map((issue) => developerLine(issue, now))
    .filter((line): line is SourceNoticeLine => line !== null)
}
