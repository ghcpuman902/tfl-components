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
 *
 * The left boundary of every branch rejects only a preceding letter or digit,
 * so punctuation such as _ or - before a prefix still matches. Each right
 * boundary rejects only characters from that prefix's own token alphabet, so
 * trailing punctuation outside that alphabet cannot hide the match.
 */
const SECRET_PREFIX_TOKEN_RE =
  /(?<![A-Za-z0-9])(?:(?:sk|pk|rk|tok|sec|pat|gh[pousr]|xox[abprs])[_-][A-Za-z0-9_-]{8,}|github_pat_[A-Za-z0-9_-]{8,})(?![A-Za-z0-9_-])/gi

const GOOGLE_SECRET_PREFIX_RE =
  /(?<![A-Za-z0-9])AIza[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-])/g

/** AWS access key IDs use only uppercase letters and digits. */
const AWS_ACCESS_KEY_RE = /(?<![A-Za-z0-9])AKIA[0-9A-Z]{8,}(?![0-9A-Z])/g

const API_SECRET_PREFIX_RE =
  /(?<![A-Za-z0-9])(?:api|API)[_-](?:(?:live|test|prod|dev|LIVE|TEST|PROD|DEV)[_-][A-Za-z0-9_-]{4,}|(?=[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-]))(?:(?=[A-Za-z0-9_-]*[a-z])(?=[A-Za-z0-9_-]*[A-Z])|(?=[A-Za-z0-9_-]*[0-9]))[A-Za-z0-9_-]{8,})(?![A-Za-z0-9_-])/g

const SECRET_PREFIX_PATTERNS = [
  SECRET_PREFIX_TOKEN_RE,
  GOOGLE_SECRET_PREFIX_RE,
  AWS_ACCESS_KEY_RE,
  API_SECRET_PREFIX_RE,
]

const hasSecretPrefix = (value: string): boolean => {
  for (const pattern of SECRET_PREFIX_PATTERNS) {
    pattern.lastIndex = 0
    if (pattern.test(value)) return true
  }
  return false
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
 * Link query and fragment parameters are restricted to a small allowlist of
 * documentation navigation parameters. A denylist of credential names can
 * never be complete (passcode, otp, password1, oauth_verifier, ...), so any
 * parameter outside this list drops the link.
 */
const SAFE_LINK_PARAMS = new Set([
  "section",
  "page",
  "tab",
  "view",
  "mode",
  "line",
  "stop",
  "lang",
  "topic",
  "anchor",
  "design",
])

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

/** Lowercases and drops everything except letters and digits. */
const normalizeParamName = (key: string): string =>
  key.toLowerCase().replace(/[^a-z0-9]/g, "")

/**
 * Words that turn a following credential noun into a credential:
 * "API key", "private key", "BODS API key". Ordinary prose such as
 * "the key" or "primary key" is not listed, and "public" is left out
 * because a public key is not a secret.
 */
const CREDENTIAL_QUALIFIERS = new Set([
  "api",
  "app",
  "access",
  "auth",
  "secret",
  "private",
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

/** Whole normalized names that are credentials. */
const SENSITIVE_NAMES = new Set([
  "password",
  "passwd",
  "pwd",
  "pass",
  "passphrase",
  "passcode",
  "secret",
  "token",
  "otp",
  "totp",
  "hotp",
  "pin",
  "pincode",
  "auth",
  "authorization",
  "proxyauthorization",
  "bearer",
  "cookie",
  "setcookie",
  "session",
  "sessionid",
  "sessionkey",
  "phpsessid",
  "jsessionid",
  "sessid",
  "cfid",
  "cftoken",
  "connectsid",
  "sig",
  "signature",
  "credential",
  "credentials",
  "creds",
  "jwt",
  "oauthverifier",
  "verifier",
  "clientsecret",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "authtoken",
  "sessiontoken",
  "bearertoken",
  "apikey",
  "appkey",
  "xapikey",
  "privatekey",
  "secretkey",
  "accesskey",
  "authkey",
  "signingkey",
  "encryptionkey",
  "masterkey",
])

/** Endings that make a longer name a credential, such as nrodpassword. */
const SENSITIVE_ENDINGS = [
  "password",
  "passwd",
  "passphrase",
  "passcode",
  "secret",
  "token",
  "credential",
  "credentials",
  "authorization",
  "apikey",
  "appkey",
]

/** Endings that are credentials only after a qualifier, such as privatekey. */
const QUALIFIED_ENDINGS = ["key", "pwd", "pass", "pin", "auth", "cookie", "creds"]

/** Qualifiers around password fields: passwordConfirmation, oldPassword. */
const NAME_PREFIX_QUALIFIERS = ["confirm", "old", "new", "current", "repeat"]
const NAME_SUFFIX_QUALIFIERS = ["confirmation", "confirm", "hash", "digest"]

const endsWithQualified = (name: string): boolean => {
  for (const ending of QUALIFIED_ENDINGS) {
    if (!name.endsWith(ending) || name.length === ending.length) continue
    const prefix = name.slice(0, -ending.length)
    for (const qualifier of CREDENTIAL_QUALIFIERS) {
      if (prefix === qualifier || prefix.endsWith(qualifier)) return true
    }
  }
  return false
}

/**
 * Classic ASP session cookies are named ASPSESSIONID followed by eight
 * random letters, so the prefix itself identifies the cookie.
 */
const isAspSessionCookie = (name: string): boolean =>
  /^aspsessionid[a-z]*$/.test(name)

const isSensitiveNormalized = (name: string): boolean => {
  if (name === "") return false
  if (SENSITIVE_NAMES.has(name) || isAspSessionCookie(name)) return true
  if (SENSITIVE_ENDINGS.some((ending) => name.endsWith(ending))) return true
  return endsWithQualified(name)
}

/**
 * One canonical check for credential names, shared by assignment labels and
 * bracket keys. Formatting, quotes, brackets, separators, trailing digits and
 * password qualifiers are normalized away first, so clientsecret,
 * sessionId, password1, passwordConfirmation, auth["password"] and
 * credentials['secret'] are all recognized. Bare "key" is not sensitive here;
 * callers decide from the separator and the preceding word.
 */
/**
 * Splits a label into words at separators (_, -, ., brackets, spaces) and at
 * camelCase boundaries, so DB_PASS gives [db, pass], dbPass gives [db, pass]
 * and compass stays [compass].
 */
const labelWords = (label: string): string[] => {
  const words: string[] = []
  let current = ""
  for (let i = 0; i < label.length; i++) {
    const ch = label[i]!
    const alnum =
      (ch >= "a" && ch <= "z") ||
      (ch >= "A" && ch <= "Z") ||
      (ch >= "0" && ch <= "9")
    if (!alnum) {
      if (current) words.push(current)
      current = ""
      continue
    }
    const prev = label[i - 1] ?? ""
    const next = label[i + 1] ?? ""
    const upper = ch >= "A" && ch <= "Z"
    const camel =
      upper &&
      ((prev >= "a" && prev <= "z") || (prev >= "0" && prev <= "9"))
    const acronym =
      upper &&
      prev >= "A" &&
      prev <= "Z" &&
      next >= "a" &&
      next <= "z"
    if ((camel || acronym) && current) {
      words.push(current)
      current = ""
    }
    current += ch
  }
  if (current) words.push(current)
  return words
}

/**
 * True when a word of the label, or two neighbouring words joined (session +
 * id), is a sensitive name such as pass, pwd, auth or sessionid. Words inside
 * ordinary English words such as compass, bypass, trespass or author do not
 * count because they are not separate words.
 */
const stripTrailingDigits = (value: string): string => {
  let end = value.length
  while (end > 0) {
    const code = value.charCodeAt(end - 1)
    if (code < 48 || code > 57) break
    end--
  }
  return end === value.length ? value : value.slice(0, end)
}

const isBaseSensitive = (base: string): boolean => {
  if (base === "") return false
  if (isSensitiveNormalized(base)) return true
  for (const qualifier of NAME_PREFIX_QUALIFIERS) {
    if (base.startsWith(qualifier) && base.length > qualifier.length) {
      if (isSensitiveNormalized(base.slice(qualifier.length))) return true
    }
  }
  for (const qualifier of NAME_SUFFIX_QUALIFIERS) {
    if (base.endsWith(qualifier) && base.length > qualifier.length) {
      if (isSensitiveNormalized(base.slice(0, -qualifier.length))) return true
    }
  }
  return false
}

const hasSensitiveWord = (label: string): boolean => {
  const words = labelWords(label).map((word) =>
    stripTrailingDigits(word.toLowerCase())
  )
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!
    if (word !== "" && (SENSITIVE_NAMES.has(word) || isAspSessionCookie(word)))
      return true
    const next = words[i + 1]
    if (next !== undefined && SENSITIVE_NAMES.has(word + next)) return true
  }
  return false
}

const MAX_SUMMARY_NORM = 64

type TextSummary = {
  sensitive: boolean
  hasContent: boolean
  norm: string
  normOverflow: boolean
  normSuffix: string
  nonDigitSuffix: string
  firstWord: string
  lastWord: string
  wordCount: number
  lastNonNumWord: string
}

const EMPTY_TEXT_SUMMARY: TextSummary = {
  sensitive: false,
  hasContent: false,
  norm: "",
  normOverflow: false,
  normSuffix: "",
  nonDigitSuffix: "",
  firstWord: "",
  lastWord: "",
  wordCount: 0,
  lastNonNumWord: "",
}

const hasIdentContent = (value: string): boolean => {
  for (let i = 0; i < value.length; i++) {
    const cp = value.codePointAt(i)!
    if (cp > 0xffff) i++
    if (cp !== 46 && cp !== 45 && isLabelCodePoint(cp)) return true
  }
  return false
}

const isAllDigits = (word: string): boolean => {
  if (word === "") return false
  for (let i = 0; i < word.length; i++) {
    const code = word.charCodeAt(i)
    if (code < 48 || code > 57) return false
  }
  return true
}

const summarizeText = (raw: string): TextSummary => {
  if (raw === "") return EMPTY_TEXT_SUMMARY
  const forms = decodeRepeated(raw)
  let sensitive = false
  for (const form of forms) {
    const base = stripTrailingDigits(normalizeParamName(form))
    if (isBaseSensitive(base) || hasSensitiveWord(form)) {
      sensitive = true
      break
    }
  }
  const decoded = forms[forms.length - 1]!
  const fullNorm = normalizeParamName(decoded)
  const normOverflow = fullNorm.length > MAX_SUMMARY_NORM
  const norm = normOverflow ? "" : fullNorm
  const normSuffix = normOverflow ? fullNorm.slice(-MAX_SUMMARY_NORM) : fullNorm
  const noDigits = stripTrailingDigits(fullNorm)
  const nonDigitSuffix =
    noDigits.length > MAX_SUMMARY_NORM
      ? noDigits.slice(-MAX_SUMMARY_NORM)
      : noDigits
  const words = labelWords(decoded)
  const firstWord =
    words.length > 0 ? stripTrailingDigits(words[0]!.toLowerCase()) : ""
  const lastWord =
    words.length > 0
      ? stripTrailingDigits(words[words.length - 1]!.toLowerCase())
      : ""
  let lastNonNumWord = ""
  for (let i = words.length - 1; i >= 0; i--) {
    if (!isAllDigits(words[i]!)) {
      lastNonNumWord = stripTrailingDigits(words[i]!.toLowerCase())
      break
    }
  }
  return {
    sensitive,
    hasContent: words.length > 0 || fullNorm !== "" || hasIdentContent(decoded),
    norm,
    normOverflow,
    normSuffix,
    nonDigitSuffix,
    firstWord,
    lastWord,
    wordCount: Math.min(2, words.length),
    lastNonNumWord,
  }
}

const combineText = (a: TextSummary, b: TextSummary): TextSummary => {
  if (a === EMPTY_TEXT_SUMMARY) return b
  if (b === EMPTY_TEXT_SUMMARY) return a
  const normOverflow =
    a.normOverflow ||
    b.normOverflow ||
    a.norm.length + b.norm.length > MAX_SUMMARY_NORM
  const norm = normOverflow ? "" : a.norm + b.norm
  const mergedSuffix = a.normSuffix + b.normSuffix
  const normSuffix =
    mergedSuffix.length > MAX_SUMMARY_NORM
      ? mergedSuffix.slice(-MAX_SUMMARY_NORM)
      : mergedSuffix
  let nonDigitSuffix: string
  if (b.nonDigitSuffix === "") {
    nonDigitSuffix = a.nonDigitSuffix
  } else if (!b.normOverflow) {
    const merged = a.normSuffix + stripTrailingDigits(b.norm)
    nonDigitSuffix =
      merged.length > MAX_SUMMARY_NORM
        ? merged.slice(-MAX_SUMMARY_NORM)
        : merged
  } else {
    const merged =
      b.nonDigitSuffix.length >= MAX_SUMMARY_NORM
        ? b.nonDigitSuffix
        : a.normSuffix + b.nonDigitSuffix
    nonDigitSuffix =
      merged.length > MAX_SUMMARY_NORM
        ? merged.slice(-MAX_SUMMARY_NORM)
        : merged
  }
  const sensitive =
    a.sensitive ||
    b.sensitive ||
    (a.lastWord !== "" &&
      b.firstWord !== "" &&
      SENSITIVE_NAMES.has(a.lastWord + b.firstWord)) ||
    (!normOverflow
      ? isBaseSensitive(stripTrailingDigits(norm))
      : isBaseSensitive(nonDigitSuffix))
  return {
    sensitive,
    hasContent: a.hasContent || b.hasContent,
    norm,
    normOverflow,
    normSuffix,
    nonDigitSuffix,
    firstWord: a.firstWord !== "" ? a.firstWord : b.firstWord,
    lastWord: b.lastWord !== "" ? b.lastWord : a.lastWord,
    wordCount: Math.min(2, a.wordCount + b.wordCount),
    lastNonNumWord: b.lastNonNumWord !== "" ? b.lastNonNumWord : a.lastNonNumWord,
  }
}

type ChainSummary = {
  text: TextSummary
  hasQualifiedKey: boolean
  propCount: number
}

const EMPTY_CHAIN_SUMMARY: ChainSummary = {
  text: EMPTY_TEXT_SUMMARY,
  hasQualifiedKey: false,
  propCount: 0,
}

const propertyToChain = (prop: TextSummary): ChainSummary => ({
  text: prop,
  hasQualifiedKey: prop.wordCount >= 2 && prop.lastNonNumWord === "key",
  propCount: prop.hasContent ? 1 : 0,
})

const combineChains = (left: ChainSummary, right: ChainSummary): ChainSummary => {
  if (left === EMPTY_CHAIN_SUMMARY) return right
  if (right === EMPTY_CHAIN_SUMMARY) return left
  const rightBareKey =
    right.propCount === 1 &&
    !right.text.normOverflow &&
    stripTrailingDigits(right.text.norm) === "key"
  return {
    text: combineText(left.text, right.text),
    hasQualifiedKey:
      left.hasQualifiedKey ||
      right.hasQualifiedKey ||
      (left.propCount > 0 && rightBareKey),
    propCount: Math.min(2, left.propCount + right.propCount),
  }
}

/**
 * Exact match after percent-decoding and lowercasing. Punctuation, "+" and
 * whitespace around the name are not stripped, so "!page", "/page" and
 * "+page+" are not "page".
 */
const isSafeLinkParamName = (key: string): boolean => {
  const forms = decodeRepeated(key)
  const name = forms[forms.length - 1]!
  return /^[A-Za-z]+$/.test(name) && SAFE_LINK_PARAMS.has(name.toLowerCase())
}

/**
 * Results of parameter checks made during the current top-level scan. The
 * same decoded query is reached through several overlapping paths (each
 * decoded form of the text, the parsed URL and its raw query), and repeated
 * parameters such as "page=1" recur, so each distinct check runs once.
 */
type ParamScanCache = {
  checks: Map<string, boolean>
  params: Map<string, boolean>
  parts: Map<string, boolean>
}

let paramScanCache: ParamScanCache | null = null

const withParamScanCache = <T>(scan: () => T): T => {
  if (paramScanCache) return scan()
  paramScanCache = { checks: new Map(), params: new Map(), parts: new Map() }
  try {
    return scan()
  } finally {
    paramScanCache = null
  }
}

const cached = (
  cache: Map<string, boolean> | undefined,
  key: string,
  compute: () => boolean
): boolean => {
  if (!cache) return compute()
  const hit = cache.get(key)
  if (hit !== undefined) return hit
  const result = compute()
  cache.set(key, result)
  return result
}

/** True when a parameter value itself looks like a leaked secret. */
const linkValueHasSecret = (value: string): boolean =>
  cached(paramScanCache?.checks, "v:" + value, () =>
    computeLinkValueHasSecret(value)
  )

const computeLinkValueHasSecret = (value: string): boolean => {
  // Check the percent-decoded value and the form-decoded value, where "+"
  // stands for a space, so "Bearer+demo123" is read as "Bearer demo123".
  const forms = new Set([
    ...decodeRepeated(value),
    ...decodeRepeated(value.replace(/\+/g, " ")),
  ])
  for (const form of forms) {
    // Only the text checks: URL parameters inside the value are checked by
    // paramsNotAllowlisted, so this never re-enters the URL scan.
    if (hasCredentialText(form)) return true
    if (hasSecretPrefix(form)) return true
    if (/[0-9a-f]{16,}/i.test(form)) return true
    if (
      form.length >= 32 &&
      !/[\s]/.test(form) &&
      /[0-9]/.test(form) &&
      /[A-Za-z]/.test(form)
    )
      return true
  }
  return false
}

const safeLinkParamName = (key: string): boolean =>
  cached(paramScanCache?.checks, "k:" + key, () => isSafeLinkParamName(key))

/**
 * Checks the k=v pairs of a query or of a fragment that contains "=".
 * Every name must be on the safe allowlist and no value may carry a secret.
 * Nested "?..." and encoded pairs inside values are checked too.
 */
const paramsNotAllowlisted = (text: string, depth = 0): boolean =>
  cached(
    paramScanCache?.params,
    depth + ":" + text,
    () => computeParamsNotAllowlisted(text, depth)
  )

const computeParamsNotAllowlisted = (text: string, depth: number): boolean => {
  for (const form of decodeRepeated(text)) {
    // Drop one leading "#" from a fragment, or one leading "?" from a nested
    // part. A query keeps its leading "?", which URLSearchParams drops itself,
    // so a second "?" stays part of the name ("??page" is named "?page").
    const body = form.startsWith("#")
      ? form.slice(1)
      : depth > 0
        ? form.replace(/^\?/, "")
        : form
    const parts = [body]
    const nested = body.indexOf("?", body.startsWith("?") ? 1 : 0)
    if (nested >= 0) parts.push(body.slice(nested + 1))
    for (const part of parts) {
      // Decoded forms of overlapping queries share identical parts.
      if (
        cached(paramScanCache?.parts, depth + ":" + part, () =>
          partNotAllowlisted(part, depth)
        )
      )
        return true
    }
  }
  return false
}

const partNotAllowlisted = (part: string, depth: number): boolean => {
  for (const [key, value] of new URLSearchParams(part)) {
    if (!safeLinkParamName(key)) return true
    if (linkValueHasSecret(key) || linkValueHasSecret(value)) return true
    if (
      depth < 2 &&
      /[?=]/.test(value) &&
      paramsNotAllowlisted(value, depth + 1)
    )
      return true
  }
  return false
}

/** True when a URL's query or fragment is not safe to render. */
const hasSecretParams = (url: URL): boolean => {
  if (url.search !== "" && paramsNotAllowlisted(url.search)) return true
  if (url.hash !== "") {
    const forms = decodeRepeated(url.hash)
    if (forms.some((form) => hasSecretPrefix(form))) return true
    if (forms.some((form) => form.includes("="))) {
      if (paramsNotAllowlisted(url.hash)) return true
    } else if (forms.some((form) => linkValueHasSecret(form))) {
      return true
    }
  }
  return false
}

const credentialPatterns = (value: string): RegExp[] => [
  new RegExp(SECRET_PREFIX_TOKEN_RE.source, "gi"),
  new RegExp(GOOGLE_SECRET_PREFIX_RE.source, "g"),
  new RegExp(AWS_ACCESS_KEY_RE.source, "g"),
  new RegExp(API_SECRET_PREFIX_RE.source, "g"),
  /\b[0-9a-f]{16,}\b/gi,
  /\b[A-Za-z0-9_-]{28,}\b/g,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+(?::[^\s/@]*)?@/gi,
  /\b(?:bearer|basic)\s+\S+/gi,
  // Both login patterns need "@", so text without one skips them.
  ...(value.includes("@")
    ? [
        /(?:^|[\s/"'(=])[^\s/:@]+:[^\s/@]+@[^\s/]+/gi,
        /\/\/[^\s/@]*@/g,
      ]
    : []),
]

const isFormatChar = (ch: string): boolean =>
  ch === "`" || ch === "*" || ch === "'" || ch === '"'

/** Any Unicode whitespace, as \s matches, including non-breaking and thin spaces. */
const isSpaceChar = (ch: string): boolean =>
  ch === " " ||
  (ch >= "\t" && ch <= "\r") ||
  (ch > "\u007f" && /\s/.test(ch))

const UNICODE_IDENT_RE = /[\p{ID_Continue}]/u

const isAsciiLabelCode = (code: number): boolean =>
  (code >= 97 && code <= 122) ||
  (code >= 65 && code <= 90) ||
  (code >= 48 && code <= 57) ||
  code === 95 ||
  code === 36 ||
  code === 46 ||
  code === 45

const isLabelCodePoint = (cp: number): boolean =>
  cp <= 0x7f
    ? isAsciiLabelCode(cp)
    : UNICODE_IDENT_RE.test(String.fromCodePoint(cp))

const codePointEndingAt = (
  value: string,
  index: number,
  limit: number
): { cp: number; start: number } => {
  const low = value.charCodeAt(index)
  if (low >= 0xdc00 && low <= 0xdfff && index > limit) {
    const high = value.charCodeAt(index - 1)
    if (high >= 0xd800 && high <= 0xdbff) {
      return {
        cp: ((high - 0xd800) << 10) + (low - 0xdc00) + 0x10000,
        start: index - 1,
      }
    }
  }
  return { cp: low, start: index }
}

type Assignment = {
  /** Start of the label, including any opening formatting. */
  start: number
  summary: ChainSummary
  separator: string
  /** Index of the first character after the separator. */
  valueStart: number
}

type BracketTable = {
  matchOpen: Int32Array
  matchClose: Int32Array
  enclosingOpen: Int32Array
  prevQuote: Int32Array
}

type ScanState = {
  brackets: BracketTable
  textMemo: Map<string, TextSummary>
  bracketMemo: Map<number, TextSummary>
  chainMemo: Map<number, { start: number; summary: ChainSummary } | null>
  formatStartMemo: Map<number, number>
  qualifierMemo: Map<number, boolean>
}

const summarizeTextCached = (raw: string, state: ScanState): TextSummary => {
  if (raw === "") return EMPTY_TEXT_SUMMARY
  const hit = state.textMemo.get(raw)
  if (hit !== undefined) return hit
  const summary = summarizeText(raw)
  state.textMemo.set(raw, summary)
  return summary
}

const buildPrevQuotes = (
  value: string
): { prevQuote: Int32Array; hasPairedQuote: boolean } => {
  const n = value.length
  const prevQuote = new Int32Array(n).fill(-1)
  let hasPairedQuote = false
  let lastSingle = -1
  let lastDouble = -1
  let lastBacktick = -1
  let slashes = 0
  for (let i = 0; i < n; i++) {
    const ch = value[i]!
    if (ch === "\\") {
      slashes++
      continue
    }
    const escaped = (slashes & 1) === 1
    slashes = 0
    if (escaped) continue
    if (ch === "'") {
      if (lastSingle !== -1) {
        prevQuote[i] = lastSingle
        hasPairedQuote = true
      }
      lastSingle = i
    } else if (ch === '"') {
      if (lastDouble !== -1) {
        prevQuote[i] = lastDouble
        hasPairedQuote = true
      }
      lastDouble = i
    } else if (ch === "`") {
      if (lastBacktick !== -1) {
        prevQuote[i] = lastBacktick
        hasPairedQuote = true
      }
      lastBacktick = i
    }
  }
  return { prevQuote, hasPairedQuote }
}

/**
 * Pure structural "[" / "]" matching without quote skipping, so unmatched
 * prose apostrophes such as "['tis]" or "[don't]" never corrupt later brackets.
 */
const buildStructuralBrackets = (
  value: string,
  prevQuote: Int32Array
): BracketTable => {
  const n = value.length
  const matchOpen = new Int32Array(n).fill(-1)
  const matchClose = new Int32Array(n).fill(-1)
  const enclosingOpen = new Int32Array(n).fill(-1)
  if (!value.includes("[") && !value.includes("]")) {
    return { matchOpen, matchClose, enclosingOpen, prevQuote }
  }
  const openStack: number[] = []
  for (let i = 0; i < n; i++) {
    const ch = value[i]!
    if (ch === "]") {
      if (openStack.length > 0) {
        const open = openStack.pop()!
        matchOpen[i] = open
        matchClose[open] = i
      }
      enclosingOpen[i] =
        openStack.length > 0 ? openStack[openStack.length - 1]! : -1
      continue
    }
    enclosingOpen[i] =
      openStack.length > 0 ? openStack[openStack.length - 1]! : -1
    if (ch === "[") {
      openStack.push(i)
    }
  }
  return { matchOpen, matchClose, enclosingOpen, prevQuote }
}

/**
 * Right-to-left quote-aware "[" / "]" matching. Scanning backward from each
 * closing "]" keeps quoted expressions containing brackets (such as
 * `[foo("]")]` or `["a']/[b"]`) self-contained so earlier prose apostrophes
 * cannot swallow them.
 */
const buildQuoteAwareBrackets = (
  value: string,
  prevQuote: Int32Array
): BracketTable => {
  const n = value.length
  const matchOpen = new Int32Array(n).fill(-1)
  const matchClose = new Int32Array(n).fill(-1)
  const closeStack: number[] = []
  for (let i = n - 1; i >= 0; i--) {
    const ch = value[i]!
    if (ch === "]") {
      closeStack.push(i)
      continue
    }
    if (
      closeStack.length > 0 &&
      (ch === "'" || ch === '"' || ch === "`")
    ) {
      const openQ = prevQuote[i]!
      if (openQ !== -1) {
        i = openQ
        continue
      }
    }
    if (ch === "[" && closeStack.length > 0) {
      const close = closeStack.pop()!
      matchOpen[close] = i
      matchClose[i] = close
    }
  }
  const enclosingOpen = new Int32Array(n).fill(-1)
  const openStack: number[] = []
  for (let i = 0; i < n; i++) {
    const ch = value[i]!
    if (ch === "]") {
      const open = matchOpen[i]!
      if (open !== -1) {
        while (openStack.length > 0 && openStack[openStack.length - 1]! > open) {
          openStack.pop()
        }
        if (openStack.length > 0 && openStack[openStack.length - 1] === open) {
          openStack.pop()
        }
      }
      enclosingOpen[i] =
        openStack.length > 0 ? openStack[openStack.length - 1]! : -1
      continue
    }
    enclosingOpen[i] =
      openStack.length > 0 ? openStack[openStack.length - 1]! : -1
    if (ch === "[") {
      openStack.push(i)
    }
  }
  return { matchOpen, matchClose, enclosingOpen, prevQuote }
}

const createScanStates = (value: string): ScanState[] => {
  const { prevQuote, hasPairedQuote } = buildPrevQuotes(value)
  const textMemo = new Map<string, TextSummary>()
  const formatStartMemo = new Map<number, number>()
  const qualifierMemo = new Map<number, boolean>()
  const structural: ScanState = {
    brackets: buildStructuralBrackets(value, prevQuote),
    textMemo,
    bracketMemo: new Map(),
    chainMemo: new Map(),
    formatStartMemo,
    qualifierMemo,
  }
  if (!hasPairedQuote || (!value.includes("[") && !value.includes("]"))) {
    return [structural]
  }
  const quoteAware: ScanState = {
    brackets: buildQuoteAwareBrackets(value, prevQuote),
    textMemo,
    bracketMemo: new Map(),
    chainMemo: new Map(),
    formatStartMemo,
    qualifierMemo,
  }
  return [structural, quoteAware]
}

const summarizeBracket = (
  open: number,
  value: string,
  state: ScanState
): TextSummary => {
  const hit = state.bracketMemo.get(open)
  if (hit !== undefined) return hit
  const close = state.brackets.matchClose[open]!
  let acc = EMPTY_TEXT_SUMMARY
  let textStart = open + 1
  for (let p = open + 1; p < close; p++) {
    if (value[p] === "[") {
      const childClose = state.brackets.matchClose[p]!
      if (childClose !== -1 && childClose < close) {
        if (p > textStart) {
          acc = combineText(acc, summarizeTextCached(value.slice(textStart, p), state))
        }
        acc = combineText(acc, summarizeBracket(p, value, state))
        p = childClose
        textStart = p + 1
      }
    }
  }
  if (close > textStart) {
    acc = combineText(acc, summarizeTextCached(value.slice(textStart, close), state))
  }
  state.bracketMemo.set(open, acc)
  return acc
}

const hasAssignmentValueAfter = (value: string, sep: number): boolean => {
  let v = sep + 1
  while (v < value.length && isSpaceChar(value[v]!)) v++
  while (v < value.length && isFormatChar(value[v]!)) v++
  while (v < value.length && isSpaceChar(value[v]!)) v++
  return v < value.length && !isSpaceChar(value[v]!)
}

const canCrossBalancedOpen = (
  value: string,
  open: number,
  limit: number
): boolean => {
  if (open <= limit) return false
  if (!isSpaceChar(value[open - 1]!)) return true
  let prev = open - 1
  while (prev >= limit && isSpaceChar(value[prev]!)) prev--
  return prev >= limit && value[prev] === "]"
}

type ChainStep = {
  keys: number[]
  start: number
  prop: ChainSummary
}

const scanChainPrefix = (
  value: string,
  startIndex: number,
  initialJoined: boolean,
  limit: number,
  state: ScanState
): { start: number; summary: ChainSummary } | null => {
  const canMemo = limit === 0
  let i = startIndex
  let joined = initialJoined
  const steps: ChainStep[] = []
  let pendingKeys: number[] = []
  let tail: { start: number; summary: ChainSummary } | null = null
  const { brackets } = state
  for (;;) {
    if (canMemo && i >= 0) {
      const key = i * 2 + (joined ? 1 : 0)
      const hit = state.chainMemo.get(key)
      if (hit !== undefined) {
        tail = hit
        break
      }
      pendingKeys.push(key)
    }
    let j = i
    while (j >= limit && isSpaceChar(value[j]!)) j--
    const spaced = j !== i
    if (j < limit) break
    const ch = value[j]!
    if (ch === "]") {
      const open = brackets.matchOpen[j]!
      if (open >= limit) {
        const prop = propertyToChain(summarizeBracket(open, value, state))
        steps.push({ keys: pendingKeys, start: open, prop })
        pendingKeys = []
        i = open - 1
        joined = true
        continue
      }
      if (open === -1) {
        let k = j
        while (k >= limit && value[k] === "]" && brackets.matchOpen[k] === -1) {
          k--
        }
        i = k
        joined = true
        continue
      }
      break
    }
    if (ch === "[") {
      if (brackets.matchClose[j] !== -1) {
        if (!canCrossBalancedOpen(value, j, limit)) break
        i = j - 1
        joined = true
        continue
      }
      let k = j
      while (k >= limit && value[k] === "[" && brackets.matchClose[k] === -1) {
        k--
      }
      i = k
      joined = true
      continue
    }
    if (ch === ".") {
      i = j - 1
      joined = true
      continue
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const openQ = brackets.prevQuote[j]!
      if (openQ >= limit) {
        let before = openQ - 1
        while (before >= limit && isSpaceChar(value[before]!)) before--
        if (before >= limit && (value[before] === "[" || value[before] === ".")) {
          const prop = propertyToChain(
            summarizeTextCached(value.slice(openQ, j + 1), state)
          )
          steps.push({ keys: pendingKeys, start: openQ, prop })
          pendingKeys = []
          i = openQ - 1
          joined = true
          continue
        }
      }
      if (joined) {
        i = j - 1
        continue
      }
    } else if (ch !== "." && (!spaced || joined)) {
      const first = codePointEndingAt(value, j, limit)
      if (isLabelCodePoint(first.cp)) {
        const end = j + 1
        let k = first.start - 1
        while (k >= limit && value[k] !== ".") {
          const cur = codePointEndingAt(value, k, limit)
          if (!isLabelCodePoint(cur.cp)) break
          k = cur.start - 1
        }
        const prop = propertyToChain(summarizeTextCached(value.slice(k + 1, end), state))
        steps.push({ keys: pendingKeys, start: k + 1, prop })
        pendingKeys = []
        i = k
        joined = false
        continue
      }
    }
    const enc = brackets.enclosingOpen[j]!
    if (
      enc >= limit &&
      enc < j &&
      (brackets.matchClose[enc] === -1 || canCrossBalancedOpen(value, enc, limit))
    ) {
      i = enc
      joined = true
      continue
    }
    break
  }
  if (canMemo) {
    for (const key of pendingKeys) state.chainMemo.set(key, tail)
  }
  let acc = tail
  for (let s = steps.length - 1; s >= 0; s--) {
    const step = steps[s]!
    acc =
      acc === null
        ? { start: step.start, summary: step.prop }
        : { start: acc.start, summary: combineChains(acc.summary, step.prop) }
    if (canMemo) {
      for (const key of step.keys) state.chainMemo.set(key, acc)
    }
  }
  return acc
}

/**
 * Reads the label summary to the left of ":" or "=" using precomputed bracket
 * and quote tables plus memoized bracket/chain summaries so overlapping nested
 * and repeated chains stay linear.
 */
const walkFormatStart = (
  value: string,
  segStart: number,
  state: ScanState
): number => {
  const hit = state.formatStartMemo.get(segStart)
  if (hit !== undefined) return hit
  let start = segStart
  while (start > 0 && isFormatChar(value[start - 1]!)) start--
  if (start < segStart) {
    while (
      start > 0 &&
      (value[start - 1] === "_" || isFormatChar(value[start - 1]!))
    ) {
      start--
    }
  }
  state.formatStartMemo.set(segStart, start)
  return start
}

const labelBefore = (
  value: string,
  sep: number,
  state: ScanState
): Assignment | null => {
  let i = sep - 1
  for (;;) {
    while (i >= 0 && (isSpaceChar(value[i]!) || value[i] === "*")) i--
    if (i >= 0 && value[i] === "_") {
      let k = i
      while (k >= 0 && value[k] === "_") k--
      if (k >= 0 && (isSpaceChar(value[k]!) || isFormatChar(value[k]!))) {
        i = k
        continue
      }
    }
    break
  }
  if (i < 0) return null
  const limit = Math.max(0, sep - MAX_SCANNED_TEXT)
  const { brackets } = state
  let acc = EMPTY_CHAIN_SUMMARY
  let segStart = -1
  let joined = false
  let read = false
  while (!read) {
    let j = i
    while (j >= limit && isSpaceChar(value[j]!)) j--
    if (j < limit) return null
    const ch = value[j]!
    if (ch === "]") {
      const open = brackets.matchOpen[j]!
      if (open >= limit) {
        acc = propertyToChain(summarizeBracket(open, value, state))
        segStart = open
        i = open - 1
        joined = true
        read = true
        break
      }
      if (open === -1) {
        let k = j
        while (k >= limit && value[k] === "]" && brackets.matchOpen[k] === -1) {
          k--
        }
        i = k
        joined = true
        continue
      }
      return null
    }
    if (ch === "[") {
      if (brackets.matchClose[j] !== -1) {
        if (!canCrossBalancedOpen(value, j, limit)) return null
        i = j - 1
        joined = true
        continue
      }
      let k = j
      while (k >= limit && value[k] === "[" && brackets.matchClose[k] === -1) {
        k--
      }
      i = k
      joined = true
      continue
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const openQ = brackets.prevQuote[j]!
      if (openQ >= limit) {
        let before = openQ - 1
        while (before >= limit && isSpaceChar(value[before]!)) before--
        if (before >= limit && (value[before] === "[" || value[before] === ".")) {
          acc = propertyToChain(summarizeTextCached(value.slice(openQ, j + 1), state))
          segStart = openQ
          i = openQ - 1
          joined = true
          read = true
          break
        }
      }
      i = j - 1
      continue
    }
    if (ch !== ".") {
      const first = codePointEndingAt(value, j, limit)
      if (isLabelCodePoint(first.cp)) {
        const end = j + 1
        let k = first.start - 1
        while (k >= limit && value[k] !== ".") {
          const cur = codePointEndingAt(value, k, limit)
          if (!isLabelCodePoint(cur.cp)) break
          k = cur.start - 1
        }
        acc = propertyToChain(summarizeTextCached(value.slice(k + 1, end), state))
        segStart = k + 1
        i = k
        joined = false
        read = true
        break
      }
    }
    return null
  }
  if (!read) return null
  if (i >= limit) {
    const prefix = scanChainPrefix(value, i, joined, limit, state)
    if (prefix) {
      acc = combineChains(prefix.summary, acc)
      segStart = prefix.start
    }
  }
  return {
    start: walkFormatStart(value, segStart, state),
    summary: acc,
    separator: value[sep]!,
    valueStart: sep + 1,
  }
}

const MAX_QUALIFIER_LEN = 12
const MAX_PARTIAL_ACRONYM_LEN = 4

const isAsciiLetters = (value: string): boolean => {
  if (value === "") return false
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 97 || code > 122) return false
  }
  return true
}

/** True when the word before a bare "key" label is a credential qualifier. */
const hasKeyQualifierBefore = (
  value: string,
  index: number,
  state: ScanState
): boolean => {
  const hit = state.qualifierMemo.get(index)
  if (hit !== undefined) return hit
  let i = index - 1
  for (;;) {
    while (i >= 0 && (isSpaceChar(value[i]!) || isFormatChar(value[i]!))) i--
    if (i >= 0 && value[i] === "_") {
      let k = i
      while (k >= 0 && value[k] === "_") k--
      if (k < 0 || isSpaceChar(value[k]!) || isFormatChar(value[k]!)) {
        i = k
        continue
      }
    }
    break
  }
  const end = i + 1
  while (i >= 0) {
    const cur = codePointEndingAt(value, i, 0)
    if (!isLabelCodePoint(cur.cp)) break
    i = cur.start - 1
  }
  // The qualifier may be spelled with internal separators ("A.P.I key",
  // "AP-I key", "Tf.L key", "BOD-S key"), carry a prefix ("X-API key",
  // "X-TfL key", "BODS-ApI key"), or combine both ("BODS-A.P.I key",
  // "X-A-P-I key"). Bounded trailing joins handle short acronyms and
  // single-letter spellings without collapsing hyphenated prose such as
  // "Re-fresh" or doing quadratic work on long dotted prefixes.
  let result = false
  const qualifier = value.slice(i + 1, end)
  if (qualifier !== "") {
    const parts = qualifier.split(/[^a-zA-Z0-9]+/).filter(Boolean)
    let lastPart = parts.length - 1
    while (lastPart >= 0 && isAllDigits(parts[lastPart]!)) lastPart--
    if (lastPart >= 0) {
      const tail = stripTrailingDigits(parts[lastPart]!.toLowerCase())
      if (CREDENTIAL_QUALIFIERS.has(tail)) {
        result = true
      } else if (isAsciiLetters(tail)) {
        if (tail.length < MAX_PARTIAL_ACRONYM_LEN) {
          let joined = tail
          for (let p = lastPart - 1; p >= 0; p--) {
            const piece = parts[p]!.toLowerCase()
            if (
              !isAsciiLetters(piece) ||
              joined.length + piece.length > MAX_PARTIAL_ACRONYM_LEN
            )
              break
            joined = piece + joined
            if (CREDENTIAL_QUALIFIERS.has(joined)) {
              result = true
              break
            }
          }
        }
        if (!result && tail.length === 1) {
          let joined = tail
          for (let p = lastPart - 1; p >= 0; p--) {
            const piece = parts[p]!.toLowerCase()
            if (
              piece.length !== 1 ||
              piece < "a" ||
              piece > "z" ||
              joined.length >= MAX_QUALIFIER_LEN
            )
              break
            joined = piece + joined
            if (CREDENTIAL_QUALIFIERS.has(joined)) {
              result = true
              break
            }
          }
        }
      }
    }
    if (!result && parts.length > 0) {
      const words = labelWords(parts[parts.length - 1]!)
      const word = stripTrailingDigits((words[words.length - 1] ?? "").toLowerCase())
      if (word !== "" && CREDENTIAL_QUALIFIERS.has(word)) result = true
    }
  }
  state.qualifierMemo.set(index, result)
  return result
}

const isCredentialLabel = (
  assignment: Assignment,
  value: string,
  state: ScanState
): boolean => {
  if (assignment.summary.text.sensitive) return true
  if (assignment.summary.hasQualifiedKey) return true
  const bare = !assignment.summary.text.normOverflow
    ? stripTrailingDigits(assignment.summary.text.norm)
    : ""
  if (bare !== "key") return false
  if (assignment.separator === "=") return true
  return hasKeyQualifierBefore(value, assignment.start, state)
}

const hasCredentialAssignment = (value: string): boolean => {
  let states: ScanState[] | null = null
  for (let sep = 0; sep < value.length; sep++) {
    const ch = value[sep]!
    if (ch !== ":" && ch !== "=") continue
    if (!hasAssignmentValueAfter(value, sep)) continue
    states ??= createScanStates(value)
    for (const state of states) {
      const assignment = labelBefore(value, sep, state)
      if (assignment && isCredentialLabel(assignment, value, state)) return true
    }
  }
  return false
}

const findCredentialAssignments = (value: string): Assignment[] => {
  const found: Assignment[] = []
  let states: ScanState[] | null = null
  for (let sep = 0; sep < value.length; sep++) {
    const ch = value[sep]!
    if (ch !== ":" && ch !== "=") continue
    if (!hasAssignmentValueAfter(value, sep)) continue
    states ??= createScanStates(value)
    for (const state of states) {
      const assignment = labelBefore(value, sep, state)
      if (assignment && isCredentialLabel(assignment, value, state)) {
        found.push(assignment)
        break
      }
    }
  }
  return found
}

const scrubCredentialAssignments = (value: string): string => {
  let out = ""
  let cursor = 0
  for (const assignment of findCredentialAssignments(value)) {
    if (assignment.start < cursor) continue
    out += value.slice(cursor, assignment.start)
    let end = assignment.valueStart
    while (end < value.length && isSpaceChar(value[end]!)) end++
    const quote = value[end]
    if (quote === "'" || quote === '"' || quote === "`") {
      // A quoted value runs to its closing quote, even across spaces.
      // A backslash-escaped quote does not close it.
      end++
      while (end < value.length) {
        if (value[end] === "\\") {
          end += 2
          continue
        }
        if (value[end] === quote) break
        end++
      }
      if (end < value.length) end++
    } else {
      while (end < value.length && !isSpaceChar(value[end]!)) end++
    }
    cursor = end
  }
  return out + value.slice(cursor)
}

const isTokenBreak = (ch: string): boolean =>
  ch === '"' ||
  ch === "'" ||
  ch === "<" ||
  ch === ">" ||
  ch === " " ||
  ch === "\t" ||
  ch === "\n" ||
  ch === "\r" ||
  ch === "\f" ||
  ch === "\v"

/**
 * Splits text into whitespace- and quote-delimited tokens in one pass. Only
 * tokens containing "?" or "#" can carry query or fragment parameters, and
 * scanning tokens instead of matching a regular expression keeps this linear.
 */
const urlTokensInText = (value: string): string[] => {
  const tokens: string[] = []
  let start = -1
  let hasQuery = false
  for (let i = 0; i <= value.length; i++) {
    const ch = i < value.length ? value[i]! : " "
    if (isTokenBreak(ch)) {
      if (start >= 0 && hasQuery) tokens.push(value.slice(start, i))
      start = -1
      hasQuery = false
      continue
    }
    if (start < 0) start = i
    if (ch === "?" || ch === "#") hasQuery = true
  }
  return tokens
}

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
      try {
        const rest = new URL("/" + form.slice(cut), RELATIVE_BASE)
        if (hasSecretParams(rest)) return true
      } catch {
        return true
      }
    }
  }
  return false
}

const hasSecretParamsInText = (value: string): boolean => {
  for (const form of decodeRepeated(value)) {
    for (const candidate of urlTokensInText(form)) {
      if (textUrlHasSecret(candidate)) return true
    }
  }
  return false
}

/** Keys, tokens and logins in free text, without looking at URL parameters. */
function hasCredentialText(value: string): boolean {
  return (
    credentialPatterns(value).some((pattern) => pattern.test(value)) ||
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
  withParamScanCache(
    () =>
      value.length > MAX_SCANNED_TEXT ||
      decodeRepeated(value).some(
        (form) => hasCredentialText(form) || hasSecretParamsInText(form)
      )
  )

/** Drops text that looks like a key or token, in case one leaks into a field. */
export const scrubSecrets = (value: string): string =>
  withParamScanCache(() => scrubSecretText(value))

const scrubSecretText = (value: string): string => {
  if (value.length > MAX_SCANNED_TEXT) return ""
  let next = value
  for (const pattern of credentialPatterns(value)) next = next.replace(pattern, "")
  next = scrubCredentialAssignments(next)
  next = urlTokensInText(next)
    .filter(textUrlHasSecret)
    .reduce((text, candidate) => text.replace(candidate, ""), next)
  return next.replace(/\s{2,}/g, " ").trim()
}

/**
 * Only http(s) and site-relative links without credentials are rendered.
 * Anything else (`javascript:`, `data:`, protocol-relative, backslashes,
 * control characters, URL logins, secret query or fragment parameters) is dropped.
 */
export const safeHref = (
  value: unknown
): { href: string; external: boolean } | null =>
  withParamScanCache(() => checkHref(value))

const checkHref = (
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
