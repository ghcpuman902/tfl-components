import type {
  Capability,
  CredentialSpec,
  SourceIssue,
  SourceNoticeAudience,
  TravelMode,
} from "@/lib/tfl/source-issue"
import {
  TFL_API_PORTAL_PRODUCT_URL,
  TFL_API_PORTAL_SIGNUP_URL,
} from "@/lib/tfl/api-portal"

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

const TRAVEL_MODES = new Set<string>([
  "tube",
  "elizabeth-line",
  "overground",
  "dlr",
  "tram",
  "bus",
  "river-bus",
  "cable-car",
  "national-rail",
])

/** Default env vars per provider, used when a credential spec has no envVars. */
const DEFAULT_ENV_VARS = new Map<string, readonly string[]>([
  ["bods", ["BODS_API_KEY"]],
  ["tfl-unified", ["TFL_APP_KEY"]],
  ["nrod", ["NROD_USERNAME", "NROD_PASSWORD"]],
])

/** Fixed setup copy for providers tfl-ts or this site already knows. */
const KNOWN_PROVIDERS = new Map<
  string,
  { kind: CredentialSpec["kind"]; needs: string; config?: string }
>([
  [
    "bods",
    {
      kind: "api-key",
      needs: "a free BODS API key",
      config: "pass `providers: [new BodsProvider({ apiKey })]` to tfl-ts",
    },
  ],
  [
    "tfl-unified",
    {
      kind: "api-key",
      needs: "a free TfL app key",
      config: "pass `{ appKey }` to TflClient",
    },
  ],
  [
    "nrod",
    {
      kind: "username-password",
      needs: "a free Network Rail Open Data account",
    },
  ],
])

const CONFIG_KEYS = new Set([
  "apiKey",
  "appKey",
  "username",
  "password",
  "url",
  "feedUrl",
])

/** Plain words of letters, joined by single spaces or hyphens. */
const NAME_RE = /^[A-Za-z]{1,16}(?:[ -][A-Za-z]{1,16})*$/
const MAX_NAME = 40

/** Upper-case words joined by underscores, such as BODS_API_KEY. */
const ENV_VAR_RE = /^[A-Z][A-Z0-9]{0,15}(?:_[A-Z0-9]{1,16}){1,4}$/
const MAX_ENV_VAR = 40
const MAX_ENV_VARS = 4

/**
 * Links are matched exactly, so no extra query, fragment or login can ride
 * along. A fragment is kept only when it is part of the known URL.
 */
const EXTERNAL_LINKS = new Set([
  "https://www.bus-data.dft.gov.uk/",
  "https://data.bus-data.dft.gov.uk/guidance/",
  "https://data.bus-data.dft.gov.uk/account/signup/",
  "https://publicdatafeeds.networkrail.co.uk/",
  "https://wiki.openraildata.com/",
  "https://api-portal.tfl.gov.uk/",
  "https://api-portal.tfl.gov.uk/product",
  TFL_API_PORTAL_SIGNUP_URL,
  TFL_API_PORTAL_PRODUCT_URL,
  "https://tfl.gov.uk/info-for/open-data-users/",
])

const RELATIVE_LINKS = new Set([
  "/docs",
  "/docs/data-model",
  "/docs/live-bus-vehicles",
  "/docs/live-vehicle-tracking",
  "/docs/troubleshoot",
])

const isEnvVarName = (value: string): boolean =>
  value.length <= MAX_ENV_VAR && ENV_VAR_RE.test(value)

const isTravelMode = (value: string | undefined): value is TravelMode =>
  value !== undefined && TRAVEL_MODES.has(value)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

const str = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined

const num = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

/** A finite, non-negative duration, or undefined when it is unknown. */
const duration = (value: unknown): number | undefined => {
  const parsed = num(value)
  return parsed !== undefined && parsed >= 0 ? parsed : undefined
}

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : []

/** Returns the link only when it is exactly one of the known links. */
export const safeHref = (
  value: unknown
): { href: string; external: boolean } | null => {
  if (typeof value !== "string") return null
  if (EXTERNAL_LINKS.has(value)) return { href: value, external: true }
  if (RELATIVE_LINKS.has(value)) return { href: value, external: false }
  return null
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
      return {
        type,
        providerId,
        name,
        since: duration(input.since) ?? Number.NaN,
      }
    case "stale":
      return { type, providerId, name, ageMs: duration(input.ageMs) }
    case "rate-limited":
      return { type, providerId, name, retryAfterMs: num(input.retryAfterMs) }
    case "no-coverage": {
      // A missing mode stays unknown; only an unrecognized mode drops the issue.
      if (input.mode == null) return { type, providerId, name }
      const mode = str(input.mode)
      if (!isTravelMode(mode)) return null
      return { type, providerId, name, mode }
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

const joinNames = (names: readonly string[]): string =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`

const codeList = (names: readonly string[]): string =>
  joinNames(names.map((name) => `\`${name}\``))

const CREDENTIAL_COPY = {
  "api-key": {
    thing: "key",
    rejected: "key",
    free: "a free API key",
    paid: "an API key",
    get: "Get a key",
    check: "Check it",
  },
  "username-password": {
    thing: "login",
    rejected: "login",
    free: "a free account",
    paid: "an account",
    get: "Get an account",
    check: "Check it",
  },
  url: {
    thing: "feed URL",
    rejected: "URL",
    free: "a feed URL",
    paid: "a feed URL",
    get: "Get the feed URL",
    check: "Check the feed URL",
  },
} satisfies Record<CredentialSpec["kind"], Record<string, string>>

const knownProvider = (providerId: string, credentials: CredentialSpec) => {
  const known = KNOWN_PROVIDERS.get(providerId)
  return known?.kind === credentials.kind ? known : undefined
}

const configHint = (
  providerId: string,
  credentials: CredentialSpec
): string => {
  const givenEnv = [...new Set(credentials.envVars ?? [])]
    .filter(isEnvVarName)
    .slice(0, MAX_ENV_VARS)
  const env =
    givenEnv.length > 0 ? givenEnv : (DEFAULT_ENV_VARS.get(providerId) ?? [])
  const configKeys = [...new Set(credentials.configKeys)].filter((key) =>
    CONFIG_KEYS.has(key)
  )
  const { thing } = CREDENTIAL_COPY[credentials.kind]
  const config =
    knownProvider(providerId, credentials)?.config ??
    (configKeys.length > 0
      ? `configure the provider instance (${codeList(configKeys)}) and register it in \`providers\``
      : undefined)
  if (env.length > 0 && config) return `Set ${codeList(env)}, or ${config}.`
  if (env.length > 0) {
    return `Set ${codeList(env)}, or pass the ${thing} in the provider config.`
  }
  if (config) return `${config[0]!.toUpperCase()}${config.slice(1)}.`
  return `Add the ${thing} to the server config.`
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

const displayName = (issue: SourceIssue): string => {
  const raw = issue.name ?? issue.providerId
  return raw.length <= MAX_NAME && NAME_RE.test(raw) ? raw : "This source"
}

const visitorHeadline = (issues: readonly SourceIssue[]): string => {
  const nonBusCoverage = issues.some(
    (issue) => issue.type === "no-coverage" && issue.mode !== "bus"
  )
  const positions =
    !nonBusCoverage &&
    issues.some(
      (issue) =>
        issue.providerId === "bods" ||
        (issue.type === "no-coverage" && issue.mode === "bus") ||
        (issue.type === "missing-credentials" &&
          issue.affects?.includes("vehicle-positions"))
    )
  return positions
    ? "Live bus positions aren't available right now."
    : "Some live data isn't available right now."
}

const MODE_LABELS = new Map<string, string>([
  ["tube", "the Tube"],
  ["elizabeth-line", "the Elizabeth line"],
  ["overground", "the Overground"],
  ["dlr", "the DLR"],
  ["tram", "trams"],
  ["bus", "buses"],
  ["river-bus", "the river bus"],
  ["cable-car", "the cable car"],
  ["national-rail", "National Rail"],
])

const developerLine = (
  issue: SourceIssue,
  now: number | undefined,
  arrivalsFromTfl: boolean,
  index: number
): SourceNoticeLine => {
  const name = displayName(issue)
  // Never embed providerId in React keys: RSC serializes element keys to clients.
  const key =
    issue.type === "no-coverage"
      ? `${index}:${issue.type}:${issue.mode ?? "unknown"}`
      : `${index}:${issue.type}`
  const arrivalsDetail = arrivalsFromTfl
    ? "Arrivals still come from TfL."
    : undefined
  switch (issue.type) {
    case "missing-credentials": {
      const { credentials } = issue
      const copy = CREDENTIAL_COPY[credentials.kind]
      const known = knownProvider(issue.providerId, credentials)
      const needs = !credentials.free ? copy.paid : (known?.needs ?? copy.free)
      return {
        key,
        type: issue.type,
        headline: `${name} ${be(name)} off. ${isPluralName(name) ? "They need" : "Needs"} ${needs}.`,
        hint: configHint(issue.providerId, credentials),
        links: [
          ...link(copy.get, credentials.signupUrl),
          ...link("Docs", credentials.docsUrl),
        ],
      }
    }
    case "invalid-credentials": {
      const { credentials } = issue
      const copy = CREDENTIAL_COPY[credentials.kind]
      const docs = link(copy.check, credentials.docsUrl)
      return {
        key,
        type: issue.type,
        headline: `${name} rejected the ${copy.rejected}.`,
        links: docs.length > 0 ? docs : link(copy.check, credentials.signupUrl),
      }
    }
    case "unsupported-runtime": {
      const relay = issue.needs === "relay"
      return {
        key,
        type: issue.type,
        headline: `${name} ${isPluralName(name) ? "need" : "needs"} a ${relay ? "relay" : "Node server"}.`,
        hint: relay
          ? "Connect the provider through a relay on your server."
          : "Run it on a Node server.",
        links: [],
      }
    }
    case "relay-unreachable":
    case "stale": {
      const ms =
        issue.type === "stale"
          ? issue.ageMs
          : now === undefined || !Number.isFinite(issue.since)
            ? undefined
            : duration(now - issue.since)
      const age = ms === undefined ? undefined : formatAge(ms)
      return {
        key,
        type: issue.type,
        headline:
          age === undefined
            ? `${name} ${be(name)} behind.`
            : `${name} ${be(name)} behind by ${age}.`,
        detail: arrivalsDetail,
        links: [],
      }
    }
    case "rate-limited":
      return {
        key,
        type: issue.type,
        headline: `${name} ${be(name)} rate-limited.`,
        detail: arrivalsDetail,
        links: [],
      }
    case "no-coverage":
    case "unavailable": {
      const mode =
        issue.type === "no-coverage" && issue.mode
          ? MODE_LABELS.get(issue.mode)
          : undefined
      return {
        key,
        type: issue.type,
        headline: `${name} ${isPluralName(name) ? "aren't" : "isn't"} available right now${mode ? ` for ${mode}` : ""}.`,
        detail: arrivalsDetail,
        links: [],
      }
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
    const key =
      issue.type === "no-coverage"
        ? `${issue.providerId}:${issue.type}:${issue.mode}`
        : `${issue.providerId}:${issue.type}`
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
  const arrivalsFromTfl = !normalized.some(
    (issue) => issue.providerId === "tfl-unified"
  )
  return normalized.map((issue, index) =>
    developerLine(issue, now, arrivalsFromTfl, index)
  )
}
