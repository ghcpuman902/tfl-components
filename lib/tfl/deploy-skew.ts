/**
 * Pure rules for a tab left on an older deploy: which errors prove it, and the
 * reload budget (at most 2 reloads per 10 minutes per tab).
 */

export const DEPLOY_SKEW_RELOADS_STORAGE_KEY = "tfl-deploy-skew-reloads.v1"
export const DEPLOY_SKEW_RELOAD_LIMIT = 2
export const DEPLOY_SKEW_RELOAD_WINDOW_MS = 10 * 60_000
export const DEPLOY_SKEW_VISIBLE_SPREAD_MS = 30_000
export const DEPLOY_SKEW_DATA_STOPPED_MS = 2 * 60_000
export const DEPLOY_SKEW_LONG_HIDDEN_MS = 24 * 60 * 60_000
export const DEPLOY_SKEW_VERSION_CHECK_MS = 10 * 60_000
export const DEPLOY_VERSION_PATH = "/api/version"

export class DeploySkewError extends Error {
  constructor(message = "This page is older than the site.") {
    super(message)
    this.name = "DeploySkewError"
  }
}

const SKEW_ERROR_NAMES = new Set([
  "DeploySkewError",
  "UnrecognizedActionError",
  "ChunkLoadError",
])

const SKEW_MESSAGE =
  /Failed to load chunk|Loading (CSS )?chunk .+ failed|Server Action ".*" was not found/

export const isDeploySkewError = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null) return false
  const { name, message } = error as { name?: unknown; message?: unknown }
  if (typeof name === "string" && SKEW_ERROR_NAMES.has(name)) return true
  return typeof message === "string" && SKEW_MESSAGE.test(message)
}

/** A server result that is not the list this build expects came from another deploy. */
export const expectRows = <T>(rows: T[]): T[] => {
  if (!Array.isArray(rows)) throw new DeploySkewError()
  return rows
}

export type DeploySkewReloadLog = {
  n: number
  first: number
  /** Latest deploy id a reload was spent on, so a mismatch that survives a reload stops. */
  forId?: string
}

export const parseDeploySkewReloadLog = (
  raw: string | null
): DeploySkewReloadLog | null => {
  if (!raw) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== "object" || value === null) return null
    const { n, first, forId } = value as Record<string, unknown>
    if (typeof n !== "number" || typeof first !== "number") return null
    return typeof forId === "string" ? { n, first, forId } : { n, first }
  } catch {
    return null
  }
}

const windowOpen = (log: DeploySkewReloadLog | null, now: number) =>
  log !== null && now - log.first < DEPLOY_SKEW_RELOAD_WINDOW_MS

export const canSpendDeploySkewReload = (
  log: DeploySkewReloadLog | null,
  now: number
): boolean => !windowOpen(log, now) || (log?.n ?? 0) < DEPLOY_SKEW_RELOAD_LIMIT

export const spendDeploySkewReload = (
  log: DeploySkewReloadLog | null,
  now: number,
  forId?: string
): DeploySkewReloadLog => {
  const next =
    log && windowOpen(log, now)
      ? { n: log.n + 1, first: log.first }
      : { n: 1, first: now }
  return forId ? { ...next, forId } : next
}
