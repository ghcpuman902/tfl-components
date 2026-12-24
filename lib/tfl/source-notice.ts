import type {
  Capability,
  CredentialSpec,
  SourceIssue,
  SourceNoticeAudience,
  TravelMode,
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

/**
 * Provider classes exported by tfl-ts, with the constructor option for each
 * credential config key. tfl-ts takes `providers: DataProvider[]`.
 */
const PROVIDER_CLASSES = new Map<
  string,
  { className: string; options: ReadonlyMap<string, string> }
>([
  [
    "bods",
    { className: "BodsProvider", options: new Map([["apiKey", "apiKey"]]) },
  ],
])

const ENV_VAR_RE = /^[A-Z][A-Z0-9_]{0,63}$/
const CONFIG_KEY_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/
const PROVIDER_ID_RE = /^[a-z][a-z0-9-]{0,31}$/

/**
 * True for identifier-shaped values that look like a leaked secret: a run of
 * 24+ hex characters (with or without a short prefix such as sk_), or a
 * 32+ character token with digits and no word separators.
 */
const looksLikeSecretIdentifier = (value: string): boolean => {
  const body = value.replace(/^(?:sk|pk|rk)[_-]/i, "")
  if (/[0-9a-f]{24,}/i.test(body)) return true
  return value.length >= 32 && !/[_-]/.test(value) && /[0-9]/.test(value)
}

const isEnvVarName = (value: string): boolean =>
  ENV_VAR_RE.test(value) && !looksLikeSecretIdentifier(value)
const isConfigKey = (value: string): boolean =>
  CONFIG_KEY_RE.test(value) && !looksLikeSecretIdentifier(value)
const isProviderId = (value: string): boolean =>
  PROVIDER_ID_RE.test(value) && !looksLikeSecretIdentifier(value)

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

/** Query names that carry a secret: `key`, `refresh_token`, `client_secret`, `api-key`. */
const SECRET_QUERY_KEY_RE =
  /(^|[_-])(key|token|secret|pass|password|passwd|auth|sig|signature|credential|credentials|jwt|session|apikey)$|^(key|token|secret|pass|password|passwd|auth|sig|signature|credential|credentials|jwt|session|apikey|pwd)$/i

const RELATIVE_BASE = "https://tfl-notice.invalid"

const credentialPatterns = (): RegExp[] => [
  /\b[0-9a-f]{16,}\b/gi,
  /\b[A-Za-z0-9_-]{28,}\b/g,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+(?::[^\s/@]*)?@/gi,
  /\b(?:bearer|basic)\s+\S+/gi,
  /(?:^|[\s/"'(=])[^\s/:@]+:[^\s/@]+@[^\s/]+/gi,
  /\/\/[^\s/@]*@/g,
  /\b(?:api[_-]?key|app[_-]?key|access[_-]?token|client[_-]?secret|key|token|secret|password|passwd|pwd|auth|sig)\s*[=:]\s*\S+/gi,
]

/** True when text holds anything that looks like a key, token or login. */
export const hasCredential = (value: string): boolean =>
  credentialPatterns().some((pattern) => pattern.test(value))

/** Drops text that looks like a key or token, in case one leaks into a field. */
export const scrubSecrets = (value: string): string => {
  let next = value
  for (const pattern of credentialPatterns()) next = next.replace(pattern, "")
  return next.replace(/\s{2,}/g, " ").trim()
}

const hasSecretQuery = (url: URL): boolean => {
  for (const [key, value] of url.searchParams) {
    if (SECRET_QUERY_KEY_RE.test(key)) return true
    if (hasCredential(`${key}=${value}`)) return true
  }
  return url.search !== "" && hasCredential(decodeURIComponentSafe(url.search))
}

const decodeURIComponentSafe = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * Only http(s) and site-relative links without credentials are rendered.
 * Anything else (`javascript:`, `data:`, protocol-relative, backslashes,
 * control characters, URL logins, secret query parameters) is dropped.
 */
export const safeHref = (
  value: unknown
): { href: string; external: boolean } | null => {
  const input = str(value)
  if (input === undefined) return null
  if (/[\\\u0000-\u001f\u007f]/.test(input)) return null
  if (hasCredential(decodeURIComponentSafe(input))) return null
  const raw = input.trim()
  if (!raw || raw.startsWith("//")) return null
  if (raw.startsWith("/")) {
    try {
      const resolved = new URL(raw, RELATIVE_BASE)
      if (resolved.origin !== RELATIVE_BASE || hasSecretQuery(resolved)) {
        return null
      }
      const href = `${resolved.pathname}${resolved.search}${resolved.hash}`
      // `/.//outside.example` normalizes to the protocol-relative `//outside.example`.
      if (!href.startsWith("/") || href.startsWith("//")) return null
      return { href, external: false }
    } catch {
      return null
    }
  }
  try {
    const url = new URL(raw)
    if (url.protocol !== "https:" && url.protocol !== "http:") return null
    if (url.username !== "" || url.password !== "") return null
    if (hasSecretQuery(url)) return null
    return { href: url.href, external: true }
  } catch {
    return null
  }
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
      const mode = str(input.mode)
      if (mode !== undefined && !isTravelMode(mode)) return null
      return { type, providerId, name, mode: isTravelMode(mode) ? mode : "bus" }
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

const configHint = (
  providerId: string,
  credentials: CredentialSpec
): string => {
  const account = credentials.kind === "username-password"
  const givenEnv = (credentials.envVars ?? []).filter(isEnvVarName)
  const env =
    givenEnv.length > 0
      ? givenEnv
      : (DEFAULT_ENV_VARS.get(providerId) ?? []).filter(isEnvVarName)
  const configKeys = credentials.configKeys.filter(isConfigKey)
  const providerClass = PROVIDER_CLASSES.get(providerId)
  const feed = credentials.kind === "url"
  const thing = account ? "login" : feed ? "feed URL" : "key"
  const config =
    configKeys.length === 0
      ? undefined
      : providerClass
        ? `pass \`providers: [new ${providerClass.className}({ ${configKeys
            .map((key) => {
              const option = providerClass.options.get(key)
              return option && option !== key ? `${option}: ${key}` : key
            })
            .join(", ")} })]\` to tfl-ts`
        : `pass the ${thing} in the \`providers\` array (${codeList(configKeys)}) to tfl-ts`
  if (env.length > 0 && config) return `Set ${codeList(env)}, or ${config}.`
  if (env.length > 0) {
    return `Set ${codeList(env)}, or pass the ${thing} in the provider config.`
  }
  if (config) return `${config[0]!.toUpperCase()}${config.slice(1)}.`
  return `Add the ${thing} to the server config.`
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

/** Display name with secrets removed; falls back when nothing safe is left. */
const displayName = (issue: SourceIssue): string => {
  const raw = issue.name ?? issue.providerId
  const clean = scrubSecrets(raw)
  if (clean && clean === raw.trim()) return clean
  if (clean && !hasCredential(raw)) return clean
  return "This source"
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

const developerLine = (
  issue: SourceIssue,
  now?: number
): SourceNoticeLine | null => {
  const name = displayName(issue)
  const providerId = isProviderId(issue.providerId) ? issue.providerId : ""
  const key =
    issue.type === "no-coverage"
      ? `${providerId || "source"}:${issue.type}:${issue.mode}`
      : `${providerId || "source"}:${issue.type}`
  const arrivalsDetail =
    issue.providerId === "tfl-unified"
      ? undefined
      : "Arrivals still come from TfL."
  switch (issue.type) {
    case "missing-credentials": {
      const summary = scrubSecrets(issue.credentials.summary)
      const account = issue.credentials.kind === "username-password"
      const feed = issue.credentials.kind === "url"
      const needs = isPluralName(name) ? "They need" : "Needs"
      return {
        key,
        type: issue.type,
        headline: summary
          ? `${name} ${be(name)} off. ${needs} ${needsPhrase(summary)}.`
          : `${name} ${be(name)} off.`,
        hint: configHint(providerId, issue.credentials),
        links: [
          ...link(
            account
              ? "Get an account"
              : feed
                ? "Get the feed URL"
                : "Get a key",
            issue.credentials.signupUrl
          ),
          ...link("Docs", issue.credentials.docsUrl),
        ],
      }
    }
    case "invalid-credentials": {
      const account = issue.credentials.kind === "username-password"
      const feed = issue.credentials.kind === "url"
      return {
        key,
        type: issue.type,
        headline: `${name} rejected the ${account ? "login" : feed ? "URL" : "key"}.`,
        links: link(
          feed ? "Check the feed URL" : "Check it",
          issue.credentials.docsUrl || issue.credentials.signupUrl
        ),
      }
    }
    case "unsupported-runtime": {
      const relay = issue.needs === "relay"
      const given = issue.relayHint?.trim() ?? ""
      const hint =
        given && !hasCredential(given)
          ? scrubSecrets(given)
          : relay
            ? ""
            : "Run it on a Node server."
      return {
        key,
        type: issue.type,
        headline: relay
          ? `${name} ${isPluralName(name) ? "need" : "needs"} a relay.`
          : `${name} ${isPluralName(name) ? "need" : "needs"} a Node server.`,
        hint: hint ? endSentence(hint) : undefined,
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
    case "unavailable":
      return {
        key,
        type: issue.type,
        headline: `${name} ${isPluralName(name) ? "aren't" : "isn't"} available right now.`,
        detail: arrivalsDetail,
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
  return normalized
    .map((issue) => developerLine(issue, now))
    .filter((line): line is SourceNoticeLine => line !== null)
}
