import type { RealtimePrediction } from "tfl-ts"

export type DualPathSource = "site" | "user"

export type DualPathArrivalsResult =
  | { ok: true; arrivals: RealtimePrediction[]; source: DualPathSource }
  | { ok: false; error: string; source: DualPathSource }

export type CredentialsPathInput = "empty" | "validating" | "ready" | "invalid"

/**
 * Choose which path a demo should use given credential status.
 * `invalid` stays on the user path so we never silently fall back to the site key.
 */
export const selectArrivalsDataPath = (
  status: CredentialsPathInput
): DualPathSource => {
  if (status === "ready" || status === "invalid") return "user"
  return "site"
}

/** Whether a document visibility state should pause polling. */
export const shouldPausePollingForVisibility = (
  visibilityState: DocumentVisibilityState
): boolean => visibilityState === "hidden"

/**
 * True when the payload is empty, or at least one row belongs to `stopIds`.
 * Used to drop a stale/wrong-stop cache hit after the URL stop changes.
 */
export const arrivalsBelongToStops = (
  arrivals: readonly Pick<RealtimePrediction, "naptanId">[],
  stopIds: readonly string[]
): boolean => {
  if (arrivals.length === 0) return true
  const expected = new Set(stopIds.map((id) => id.trim()).filter(Boolean))
  if (expected.size === 0) return false
  return arrivals.some((row) => {
    const id = row.naptanId?.trim()
    return Boolean(id && expected.has(id))
  })
}

/** The fetch state useDualPathArrivals keeps between polls. */
export type DualPathArrivalsFetchState<T> = {
  data: T[]
  /** Last successful fetch, kept through failures to hold a board's shape. */
  loadedData: T[]
  pollError: string | null
  loading: boolean
  fetchedAt: number | null
  rateLimited: boolean
}

export type DualPathArrivalsEvent<T> =
  | { type: "stop-changed"; hasStop: boolean; invalid: boolean }
  | { type: "refresh" }
  | { type: "success"; arrivals: T[]; fetchedAt: number }
  | { type: "failure"; message: string }
  | { type: "rate-limited"; message: string }

/**
 * Fields an event writes, used by useDualPathArrivals and its state table
 * test. A field left out keeps its value: a failure or rate limit clears the
 * current rows but keeps `loadedData`; a stop change clears both.
 */
export const dualPathArrivalsUpdate = <T>(
  event: DualPathArrivalsEvent<T>
): Partial<DualPathArrivalsFetchState<T>> => {
  switch (event.type) {
    case "stop-changed":
      return {
        data: [],
        loadedData: [],
        pollError: null,
        fetchedAt: null,
        rateLimited: false,
        loading: event.hasStop && !event.invalid,
      }
    case "refresh":
      return { loading: true }
    case "success":
      return {
        data: event.arrivals,
        loadedData: event.arrivals,
        pollError: null,
        rateLimited: false,
        fetchedAt: event.fetchedAt,
        loading: false,
      }
    case "failure":
      return {
        data: [],
        pollError: event.message,
        rateLimited: false,
        loading: false,
      }
    case "rate-limited":
      return {
        data: [],
        pollError: event.message,
        rateLimited: true,
        loading: false,
      }
  }
}

export const nextDualPathArrivalsState = <T>(
  state: DualPathArrivalsFetchState<T>,
  event: DualPathArrivalsEvent<T>
): DualPathArrivalsFetchState<T> => ({ ...state, ...dualPathArrivalsUpdate(event) })
