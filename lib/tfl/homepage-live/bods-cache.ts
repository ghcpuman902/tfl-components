import {
  fetchBodsVehicleActivities,
  isBodsConfigured,
  type BodsVehicleActivity,
} from "@/lib/tfl/bods-siri-vm"

export { isBodsConfigured }

const round5 = (n: number) => Math.round(n * 1e5) / 1e5

/** A read newer than this is shared as is. */
export const BODS_FRESH_MS = 15_000
/** After a failed refresh, the last read is served until it is this old. */
export const BODS_KEEP_MS = 60_000

/**
 * One shared read per function instance: callers inside the fresh window share
 * it, callers during a refresh share that refresh, and a failed refresh serves
 * the last read while it is under `keepMs` old, else throws. A failure is
 * never kept.
 */
export const createFeedMemo = <T>(
  read: () => Promise<T>,
  now: () => number = Date.now,
  freshMs = BODS_FRESH_MS,
  keepMs = BODS_KEEP_MS
): (() => Promise<T>) => {
  let last: { at: number; value: T } | undefined
  let refresh: Promise<T> | undefined
  return () => {
    if (last && now() - last.at < freshMs) return Promise.resolve(last.value)
    refresh ??= read()
      .then(
        (value) => {
          last = { at: now(), value }
          return value
        },
        (error: unknown) => {
          if (last && now() - last.at < keepMs) return last.value
          throw error
        }
      )
      .finally(() => {
        refresh = undefined
      })
    return refresh
  }
}

/**
 * Every TfL bus fix, read once per function instance and shared by every caller
 * on it. BODS has its own limits, so 15 s fresh means about 4 reads a minute per
 * instance however many people have a bus stop open. The whole-London feed is
 * over a megabyte, so it is held in memory, not in the Runtime Cache, where a
 * write every 15 s is billed by size.
 */
export const getCachedBodsActivities: () => Promise<BodsVehicleActivity[]> =
  createFeedMemo(async () =>
    (await fetchBodsVehicleActivities({})).map((a) => ({
      ...a,
      latitude: round5(a.latitude),
      longitude: round5(a.longitude),
    }))
  )
