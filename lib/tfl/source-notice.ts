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

/**
 * Well-known secret prefixes (Stripe, GitHub, Slack, Google, AWS) followed by
 * 8+ token characters. Applied uniformly to identifiers, ordinary text and URLs.
 * Short prefixes require a _ or - separator so ordinary prose words stay
 * intact; api_ / api- requires an environment segment, mixed case or a digit
 * so legitimate names like API_REFERENCE_KEY and apiReferenceKey survive.
 */
const SECRET_PREFIX_TOKEN_RE =
  /(?<![A-Za-z0-9])(?:(?:sk|pk|rk|tok|sec|pat|gh[pousr]|xox[abprs])[_-][A-Za-z0-9_-]{8,}|github_pat_[A-Za-z0-9_-]{8,})(?![A-Za-z0-9_-])/gi

const CASE_SENSITIVE_SECRET_PREFIX_RE =
  /(?<![A-Za-z0-9])(?:AIza[A-Za-z0-9_-]{8,}|AKIA[0-9A-Z]{8,}|(?:api|API)[_-](?:(?:live|test|prod|dev|LIVE|TEST|PROD|DEV)[_-][A-Za-z0-9_-]{4,}|(?=[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-]))(?:(?=[A-Za-z0-9_-]*[a-z])(?=[A-Za-z0-9_-]*[A-Z])|(?=[A-Za-z0-9_-]*[0-9]))[A-Za-z0-9_-]{8,}))(?![A-Za-z0-9_-])/g

const hasSecretPrefix = (value: string): boolean => {
  SECRET_PREFIX_TOKEN_RE.lastIndex = 0
  if (SECRET_PREFIX_TOKEN_RE.test(value)) return true
  CASE_SENSITIVE_SECRET_PREFIX_RE.lastIndex = 0
  return CASE_SENSITIVE_SECRET_PREFIX_RE.test(value)
}

/**
 * True for identifier-shaped values that look like a leaked secret: a
 * well-known secret prefix, a run of 24+ hex characters (with or without a
 * short prefix such as sk_), or a 32+ character token with digits and no
 * word separators.
 */
const looksLikeSecretIdentifier = (value: string): boolean => {
  if (hasSecretPrefix(value)) return true
  const body = value.replace(/^(?:sk|pk|rk)[_-]/i, "")
  if (/[0-9a-f]{24,}/i.test(body)) return true
  return value.length >= 32 && !/[_-]/.test(value) && /[0-9]/.test(value)
}

const isEnvVarName = (value: string): boolean =>
  ENV_VAR_RE.test(value) && !looksLikeSecretIdentifier(value)
const isConfigKey = (value: string): boolean =>
  CONFIG_KEY_RE.test(value) && !looksLikeSecretIdentifier(value)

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

const RELATIVE_BASE = "https://tfl-notice.invalid"

/**
 * Parameter names that carry a secret, after lowercasing and dropping _ and -.
 * Short words match only as the whole name or a _/- segment, so "monkey" and
 * "design" stay; longer words also match camelCase such as refreshToken.
 */
const SECRET_PARAM_WORDS = new Set([
  "key",
  "token",
  "secret",
  "pass",
  "password",
  "passwd",
  "pwd",
  "auth",
  "authorization",
  "proxyauthorization",
  "bearer",
  "cookie",
  "setcookie",
  "sig",
  "signature",
  "credential",
  "credentials",
  "jwt",
  "session",
  "sessionid",
  "apikey",
  "appkey",
  "clientsecret",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "authtoken",
  "sessiontoken",
  "bearertoken",
  "xapikey",
  "passphrase",
])
const SECRET_PARAM_SUFFIXES = [
  "token",
  "secret",
  "password",
  "passwd",
  "credential",
  "credentials",
  "signature",
  "apikey",
  "appkey",
  "sessionid",
  "authorization",
  "cookie",
]

const decodeURIComponentSafe = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Decodes percent-encoding up to five times so nested encodings are seen. */
const decodeRepeated = (value: string): string[] => {
  const forms = [value]
  let current = value
  for (let i = 0; i < 5; i++) {
    const next = decodeURIComponentSafe(current)
    if (next === current) break
    forms.push(next)
    current = next
  }
  return forms
}

const normalizeParamName = (key: string): string =>
  key.toLowerCase().replace(/[^a-z0-9]/g, "")

/**
 * Words that turn a following "key" into a credential: "API key", "private
 * key", "BODS API key". Ordinary prose such as "the key" or "primary key"
 * is not listed.
 */
const KEY_QUALIFIERS = new Set([
  "api",
  "app",
  "access",
  "auth",
  "secret",
  "private",
  "public",
  "signing",
  "encryption",
  "session",
  "master",
  "client",
  "bearer",
  "bods",
  "tfl",
  "nrod",
  "ssh",
  "license",
  "licence",
  "subscription",
  "consumer",
  "service",
  "account",
  "refresh",
  "token",
  "crypto",
])

/**
 * True for a normalized name that ends in a qualified "key", such as
 * accesskey, privatekey or bodsapikey, in any capitalization. "monkey" and
 * "hotkey" do not qualify.
 */
const isQualifiedKeyName = (normalized: string): boolean => {
  if (!normalized.endsWith("key") || normalized.length <= 3) return false
  const prefix = normalized.slice(0, -3)
  for (const qualifier of KEY_QUALIFIERS) {
    if (prefix === qualifier || prefix.endsWith(qualifier)) return true
  }
  return false
}

const isSecretParamName = (key: string): boolean => {
  for (const form of decodeRepeated(key)) {
    const normalized = normalizeParamName(form)
    if (SECRET_PARAM_WORDS.has(normalized)) return true
    if (isQualifiedKeyName(normalized)) return true
    if (normalized.endsWith("passphrase")) return true
    if (SECRET_PARAM_SUFFIXES.some((suffix) => normalized.endsWith(suffix)))
      return true
    const parts = form.split(/[^A-Za-z0-9]+/).filter(Boolean)
    for (const part of parts) {
      const lower = part.toLowerCase()
      if (SECRET_PARAM_WORDS.has(lower)) return true
      if (isQualifiedKeyName(lower)) return true
      if (SECRET_PARAM_SUFFIXES.some((suffix) => lower.endsWith(suffix)))
        return true
    }
  }
  return false
}

const paramsHaveSecret = (params: URLSearchParams): boolean => {
  for (const [key, value] of params) {
    if (isSecretParamName(key)) return true
    if (hasCredentialText(value) || hasCredentialText(key + "=" + value))
      return true
  }
  return false
}

/** Checks k=v pairs in a query or fragment, including nested ?... parts. */
const queryTextHasSecret = (text: string, depth = 0): boolean => {
  for (const form of decodeRepeated(text)) {
    const body = form.replace(/^[#?!/]+/, "")
    if (paramsHaveSecret(new URLSearchParams(body))) return true
    const nested = body.indexOf("?")
    if (
      nested >= 0 &&
      paramsHaveSecret(new URLSearchParams(body.slice(nested + 1)))
    )
      return true
    if (depth < 2) {
      for (const [, value] of new URLSearchParams(body)) {
        if (/[?=]/.test(value) && queryTextHasSecret(value, depth + 1))
          return true
      }
    }
  }
  return false
}

/** True when a URL's query or fragment carries a secret parameter. */
const hasSecretParams = (url: URL): boolean => {
  if (url.search !== "" && queryTextHasSecret(url.search)) return true
  if (url.hash !== "" && queryTextHasSecret(url.hash)) return true
  return false
}

const credentialPatterns = (): RegExp[] => [
  new RegExp(SECRET_PREFIX_TOKEN_RE.source, "gi"),
  new RegExp(CASE_SENSITIVE_SECRET_PREFIX_RE.source, "g"),
  /\b[0-9a-f]{16,}\b/gi,
  /\b[A-Za-z0-9_-]{28,}\b/g,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+(?::[^\s/@]*)?@/gi,
  /\b(?:bearer|basic)\s+\S+/gi,
  /(?:^|[\s/"'(=])[^\s/:@]+:[^\s/@]+@[^\s/]+/gi,
  /\/\/[^\s/@]*@/g,
]

/**
 * Matches the label and separator of an assignment without consuming the value,
 * so a leading prose label such as "Relay: NROD_PASSWORD=hunter2" cannot hide
 * an assignment that follows it.
 */
const ASSIGNMENT_START_RE =
  /([A-Za-z0-9_.\[\]-]{1,80})(?:[`*_]+)?["']?(?:[`*_]+)?\s*([:=])\s*(?=[`*_'"]*\S)/g

const CREDENTIAL_LABEL_SUFFIXES = [
  "password",
  "passwd",
  "pwd",
  "secret",
  "token",
  "apikey",
  "appkey",
  "authorization",
  "auth",
  "bearer",
  "cookie",
  "signature",
  "sig",
  "credential",
  "credentials",
  "jwt",
  "session",
  "pass",
  "key",
]

const isCredentialSegment = (
  segment: string,
  separator: string,
  isSingle: boolean
): boolean => {
  const lower = segment.toLowerCase()
  for (const suffix of CREDENTIAL_LABEL_SUFFIXES) {
    if (!lower.endsWith(suffix)) continue
    const start = segment.length - suffix.length
    if (suffix === "key" && separator === ":" && isSingle && start === 0)
      continue
    if (start === 0) return true
    const before = segment[start - 1]!
    if (/[a-z0-9]/.test(before) && /[A-Z]/.test(segment[start]!)) return true
  }
  return false
}

/**
 * True for labels such as password, NROD_PASSWORD, refresh_token, apiKey or
 * credentials[password]. The credential word must start a segment or follow a
 * camelCase boundary, so "compass=1" is not a credential. A bare "key:" is
 * prose ("key: value"); "key=" is an assignment.
 */
const isCredentialLabel = (
  label: string,
  separator: string,
  value = "",
  index = 0
): boolean => {
  const segments = label.split(/[^A-Za-z0-9]+/).filter(Boolean)
  if (segments.length === 0) return false
  const normalized = normalizeParamName(label)
  if (normalized.endsWith("passphrase") || isQualifiedKeyName(normalized))
    return true
  if (
    separator === ":" &&
    normalized === "key" &&
    hasKeyQualifierBefore(value, index)
  )
    return true
  if (separator === "=") {
    return segments.some((segment) =>
      isCredentialSegment(segment, separator, segments.length === 1)
    )
  }
  return isCredentialSegment(
    segments[segments.length - 1]!,
    separator,
    segments.length === 1
  )
}

/** True when the word before a bare "key" label is a credential qualifier. */
const hasKeyQualifierBefore = (value: string, index: number): boolean => {
  const before = value.slice(0, index).replace(/[`*_'"\s]+$/, "")
  const word = before.match(/([A-Za-z][A-Za-z0-9]*)$/)?.[1]?.toLowerCase()
  return word !== undefined && KEY_QUALIFIERS.has(word)
}

const hasCredentialAssignment = (value: string): boolean => {
  for (const match of value.matchAll(ASSIGNMENT_START_RE)) {
    if (isCredentialLabel(match[1]!, match[2]!, value, match.index)) return true
  }
  return false
}

const scrubCredentialAssignments = (value: string): string => {
  let out = ""
  let cursor = 0
  const re = new RegExp(ASSIGNMENT_START_RE.source, "g")
  let match: RegExpExecArray | null
  while ((match = re.exec(value)) !== null) {
    if (!isCredentialLabel(match[1]!, match[2]!, value, match.index)) continue
    out += value.slice(cursor, match.index)
    let end = re.lastIndex
    while (end < value.length && !/\s/.test(value[end]!)) end++
    cursor = end
    re.lastIndex = end
  }
  return out + value.slice(cursor)
}

/** URL-like pieces of text, plus bare ?query and #fragment pieces. */
const URL_IN_TEXT_RE =
  /(?:[a-z][a-z0-9+.-]*:)?\/\/[^\s"'<>]+|\/?[^\s"'<>/?#]*[?#][^\s"'<>]*/gi

const textUrlHasSecret = (candidate: string): boolean => {
  const trimmed = candidate.replace(/[),.;:]+$/, "")
  for (const form of decodeRepeated(trimmed)) {
    if (/[?#]/.test(form)) {
      try {
        const url = new URL(form, RELATIVE_BASE)
        if (hasSecretParams(url)) return true
      } catch {
        // Fall through to scanning the raw query and fragment.
      }
      const cut = form.search(/[?#]/)
      if (queryTextHasSecret(form.slice(cut))) return true
    }
  }
  return false
}

const hasSecretParamsInText = (value: string): boolean => {
  for (const form of decodeRepeated(value)) {
    for (const candidate of form.match(URL_IN_TEXT_RE) ?? []) {
      if (textUrlHasSecret(candidate)) return true
    }
  }
  return false
}

/** Keys, tokens and logins in free text, without looking at URL parameters. */
function hasCredentialText(value: string): boolean {
  return (
    credentialPatterns().some((pattern) => pattern.test(value)) ||
    hasCredentialAssignment(value)
  )
}

/**
 * Longest metadata string that is scanned. Longer text is treated as unsafe,
 * which keeps the overlapping scans linear in practice.
 */
const MAX_SCANNED_TEXT = 1024

/** True when text holds anything that looks like a key, token or login. */
export const hasCredential = (value: string): boolean =>
  value.length > MAX_SCANNED_TEXT ||
  decodeRepeated(value).some(
    (form) => hasCredentialText(form) || hasSecretParamsInText(form)
  )

/** Drops text that looks like a key or token, in case one leaks into a field. */
export const scrubSecrets = (value: string): string => {
  if (value.length > MAX_SCANNED_TEXT) return ""
  let next = value
  for (const pattern of credentialPatterns()) next = next.replace(pattern, "")
  next = scrubCredentialAssignments(next)
  next = next.replace(URL_IN_TEXT_RE, (candidate) =>
    textUrlHasSecret(candidate) ? "" : candidate
  )
  return next.replace(/\s{2,}/g, " ").trim()
}

/**
 * Only http(s) and site-relative links without credentials are rendered.
 * Anything else (`javascript:`, `data:`, protocol-relative, backslashes,
 * control characters, URL logins, secret query or fragment parameters) is dropped.
 */
export const safeHref = (
  value: unknown
): { href: string; external: boolean } | null => {
  const input = str(value)
  if (input === undefined) return null
  if (input.length > MAX_SCANNED_TEXT) return null
  if (/[\\\u0000-\u001f\u007f]/.test(input)) return null
  if (hasCredential(input)) return null
  const raw = input.trim()
  if (!raw || raw.startsWith("//")) return null
  if (raw.startsWith("/")) {
    try {
      const resolved = new URL(raw, RELATIVE_BASE)
      if (resolved.origin !== RELATIVE_BASE || hasSecretParams(resolved)) {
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
    if (hasSecretParams(url)) return null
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
  // tfl-ts 2.18.0 reads appKey from the TflClient config itself
  // (TflClientConfig.appKey or TFL_APP_KEY), not from the providers array.
  const config =
    configKeys.length === 0
      ? undefined
      : providerId === "tfl-unified"
        ? `pass \`{ ${configKeys.join(", ")} }\` to TflClient`
        : providerClass
          ? `pass \`providers: [new ${providerClass.className}({ ${configKeys
              .map((key) => {
                const option = providerClass.options.get(key)
                return option && option !== key ? `${option}: ${key}` : key
              })
              .join(", ")} })]\` to tfl-ts`
          : `configure the provider instance (${codeList(configKeys)}) and register it in \`providers\``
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
  if (hasCredential(raw) || looksLikeSecretIdentifier(raw)) return "This source"
  const clean = scrubSecrets(raw)
  return clean || "This source"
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
): SourceNoticeLine | null => {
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
      const summary = hasCredential(issue.credentials.summary)
        ? ""
        : scrubSecrets(issue.credentials.summary)
      const account = issue.credentials.kind === "username-password"
      const feed = issue.credentials.kind === "url"
      const needs = isPluralName(name) ? "They need" : "Needs"
      return {
        key,
        type: issue.type,
        headline: summary
          ? `${name} ${be(name)} off. ${needs} ${needsPhrase(summary)}.`
          : `${name} ${be(name)} off.`,
        hint: configHint(issue.providerId, issue.credentials),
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
  return normalized
    .map((issue, index) => developerLine(issue, now, arrivalsFromTfl, index))
    .filter((line): line is SourceNoticeLine => line !== null)
}
