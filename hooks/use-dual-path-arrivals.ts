"use client"

import { useCallback, useEffect, useState } from "react"
import { withSharedTrackIdentity, type RealtimePrediction } from "tfl-ts"
import {
  arrivalsBelongToStops,
  dualPathArrivalsUpdate,
  selectArrivalsDataPath,
  shouldPausePollingForVisibility,
  type DualPathArrivalsEvent,
  type DualPathSource,
} from "@/lib/tfl/dual-path-arrivals"
import { mergeArrivalsByTime } from "@/lib/tfl/board-bus-stops"
import { createBrowserTflClient } from "@/lib/tfl/browser-tfl-client"
import type { BoardLiveResult } from "@/lib/tfl/board-api"
import { getBoardApi } from "@/lib/tfl/board-api-client"
import { BOARD_RATE_LIMIT_INLINE } from "@/lib/tfl/board-rate-limit"
import { withTidyTowards } from "@/lib/tfl/display-name"
import { translateTflClientError } from "@/lib/tfl/tfl-error-translation"
import {
  getLineArrivalsAction,
  getStopArrivalsAction,
  type GetLineArrivalsResult,
} from "@/lib/tfl/live-arrivals-action"
import { useUserTflCredentials } from "@/components/user-tfl-credentials-provider"
import { noteBoardAnswer, noteDeploySkew } from "@/hooks/use-deploy-skew-guard"
import { expectRows } from "@/lib/tfl/deploy-skew"

const getBoardStopArrivals = (stopId: string) =>
  getBoardApi<BoardLiveResult<RealtimePrediction[]>>("arrivals", { stop: stopId })

/** Each stop from its own cache entry; one stop failing does not blank the rest. */
const getBoardStopsArrivals = async (stopIds: readonly string[]) => {
  const results = await Promise.all(stopIds.map(getBoardStopArrivals))
  const read = results.flatMap((result) =>
    result.ok ? [expectRows(result.data)] : []
  )
  const failed = results.find((result) => !result.ok)
  if (read.length === 0 && failed) return failed
  return { ok: true as const, data: mergeArrivalsByTime(read) }
}

export const ARRIVALS_POLL_MS = 20_000
const DEFAULT_POLL_MS = ARRIVALS_POLL_MS

const INVALID_KEY_FALLBACK =
  "Your TfL API key was rejected. Replace or clear it in the sidebar."

type UseDualPathArrivalsOptions = {
  stopPointId: string
  /**
   * Extra StopPoint ids to poll with the user key (hub siblings).
   * The site-key path still uses `stopPointId` alone (demo allowlist).
   */
  stopPointIds?: readonly string[]
  pollMs?: number
  /**
   * When set, ignore stored credentials and use this key for the user path.
   * Empty/null stays on the site path. Omit to use the credentials provider.
   */
  appKeyOverride?: string | null
  /**
   * Union of shared-track line ids to poll network-wide.
   * Tagging uses `sharedTrackFamilies` when set, else this list as one family.
   */
  sharedTrackLineIds?: readonly string[]
  /**
   * Separate identity families (Circle/H&C/Met vs Circle/District).
   * Applied in order; exclusive-segment is never downgraded to ambiguous.
   */
  sharedTrackFamilies?: readonly (readonly string[])[]
  /** Changing this tears down the current poller (hash-only board updates). */
  resetKey?: string
  /**
   * `demo` keeps the docs allowlist. `board` serves any Board stop with the
   * project key and reports quota exhaustion separately.
   */
  siteScope?: "demo" | "board"
  /**
   * Site path reads every one of `stopPointIds` (several bus stops) and
   * merges them by time, instead of `stopPointId` alone. Board scope only.
   */
  siteEachStop?: boolean
}

type UseDualPathArrivalsResult = {
  /** Cleared when a fetch fails. */
  data: RealtimePrediction[]
  /** Last successful fetch, kept through failures to hold a board's shape. */
  loadedData: RealtimePrediction[]
  loading: boolean
  fetchError: string | null
  fetchedAt: number | null
  refresh: () => void
  source: DualPathSource
  rateLimited: boolean
}

/**
 * Poll arrivals via site Server Action when no user key is ready,
 * or via browser tfl-ts when a user key is ready.
 * Pauses while the tab is hidden; refreshes immediately on visible.
 * Never falls back to the site key after a user-key failure.
 */
export const useDualPathArrivals = ({
  stopPointId,
  stopPointIds,
  pollMs = DEFAULT_POLL_MS,
  appKeyOverride,
  sharedTrackLineIds,
  sharedTrackFamilies,
  resetKey,
  siteScope = "demo",
  siteEachStop = false,
}: UseDualPathArrivalsOptions): UseDualPathArrivalsResult => {
  const {
    status,
    getAppKey,
    markInvalid,
    error: credentialError,
  } = useUserTflCredentials()
  const usingOverride = appKeyOverride !== undefined
  const overrideKey = usingOverride ? appKeyOverride?.trim() || null : null
  const source = usingOverride
    ? overrideKey
      ? "user"
      : "site"
    : selectArrivalsDataPath(status)
  const isInvalid = !usingOverride && status === "invalid"
  const trimmedStop = stopPointId.trim()
  const pollStopIds = [
    ...new Set(
      (stopPointIds?.length ? stopPointIds : [trimmedStop])
        .map((id) => id.trim())
        .filter(Boolean)
    ),
  ]
  const pollStopKey = pollStopIds.join(",")
  const sharedTrackKey = [
    ...new Set(
      (sharedTrackLineIds ?? []).map((id) => id.trim()).filter(Boolean)
    ),
  ]
    .sort()
    .join(",")
  const familyKeys = (sharedTrackFamilies ?? [])
    .map((family) =>
      [...new Set(family.map((id) => id.trim()).filter(Boolean))]
        .sort()
        .join(",")
    )
    .filter((key) => key.includes(","))
  const familyKey = familyKeys.join("|")

  const [data, setData] = useState<RealtimePrediction[]>([])
  const [loadedData, setLoadedData] = useState<RealtimePrediction[]>([])
  const [pollError, setPollError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [fetchedAt, setFetchedAt] = useState<number | null>(null)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [rateLimited, setRateLimited] = useState(false)
  // Applies only the fields the event writes, so a callback never writes
  // back a stale copy of the fields it leaves alone.
  const applyEvent = (event: DualPathArrivalsEvent<RealtimePrediction>) => {
    const update = dualPathArrivalsUpdate(event)
    if (update.data !== undefined) setData(update.data)
    if (update.loadedData !== undefined) setLoadedData(update.loadedData)
    if (update.pollError !== undefined) setPollError(update.pollError)
    if (update.loading !== undefined) setLoading(update.loading)
    if (update.fetchedAt !== undefined) setFetchedAt(update.fetchedAt)
    if (update.rateLimited !== undefined) setRateLimited(update.rateLimited)
  }
  // Heading can update from the URL before the poller restarts. Drop the
  // previous stop's rows in the same render so we never paint them as the
  // new station (site-cache SWR can take ~15s to catch up).
  const stopIdentity = `${trimmedStop}|${pollStopKey}`
  const [appliedStopIdentity, setAppliedStopIdentity] = useState(stopIdentity)
  if (appliedStopIdentity !== stopIdentity) {
    setAppliedStopIdentity(stopIdentity)
    applyEvent({
      type: "stop-changed",
      hasStop: Boolean(trimmedStop),
      invalid: isInvalid,
    })
  }

  const refresh = useCallback(() => {
    applyEvent({ type: "refresh" })
    setRefreshNonce((n) => n + 1)
  }, [])

  const pathKey = usingOverride
    ? `${source}:override:${pollStopKey}:${sharedTrackKey}:${familyKey}`
    : `${source}:${status}:${pollStopKey}:${sharedTrackKey}:${familyKey}`

  useEffect(() => {
    if (isInvalid) return
    // No stop: the result below is already empty and not loading.
    if (!trimmedStop) return

    const stopForThisPoll = trimmedStop
    const idsForThisPoll = pollStopKey.split(",").filter(Boolean)
    const lineIdsForThisPoll = sharedTrackKey ? sharedTrackKey.split(",") : []
    const familiesForThisPoll = familyKey
      ? familyKey.split("|").map((key) => key.split(","))
      : lineIdsForThisPoll.length >= 2
        ? [lineIdsForThisPoll]
        : []

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopPoll: (() => void) | undefined
    let paused = false

    const clearTimer = () => {
      if (timer) {
        clearTimeout(timer)
        timer = undefined
      }
    }

    const applySuccess = (raw: RealtimePrediction[]) => {
      if (cancelled) return
      noteBoardAnswer()
      // TfL's "Baker Street Or Great Portland Street" reads "or" on every row.
      const arrivals = withTidyTowards(raw)
      applyEvent({
        type: "success",
        arrivals,
        fetchedAt: Date.now(),
      })
    }

    const applyRateLimit = () => {
      if (cancelled) return
      noteBoardAnswer()
      applyEvent({
        type: "rate-limited",
        message: BOARD_RATE_LIMIT_INLINE,
      })
    }

    const tagStopArrivals = async (
      stopArrivals: RealtimePrediction[],
      fetchNetwork: () => Promise<RealtimePrediction[] | null>
    ): Promise<RealtimePrediction[]> => {
      if (familiesForThisPoll.length === 0) return stopArrivals
      try {
        const network = await fetchNetwork()
        if (!network) return stopArrivals
        let tagged = stopArrivals
        for (const family of familiesForThisPoll) {
          tagged = withSharedTrackIdentity(tagged, family, network)
        }
        return tagged
      } catch {
        return stopArrivals
      }
    }

    const applyFailure = (message: string) => {
      if (cancelled) return
      applyEvent({ type: "failure", message })
    }

    const scheduleSitePoll = (delayMs = pollMs) => {
      clearTimer()
      if (cancelled || paused) return
      timer = setTimeout(() => {
        void runSiteLoad()
      }, delayMs)
    }

    const runSiteLoad = async () => {
      if (cancelled || paused) return
      try {
        const result =
          siteScope === "board" && siteEachStop && idsForThisPoll.length > 1
            ? await getBoardStopsArrivals(idsForThisPoll)
            : siteScope === "board"
              ? await getBoardStopArrivals(stopForThisPoll)
              : await getStopArrivalsAction(stopForThisPoll)
        if (cancelled || paused) return
        noteBoardAnswer()
        if (!result.ok) {
          if ("kind" in result && result.kind === "rate-limited") {
            applyRateLimit()
          } else {
            applyFailure(result.error)
          }
        } else if (
          !arrivalsBelongToStops(
            expectRows("arrivals" in result ? result.arrivals : result.data),
            idsForThisPoll
          )
        ) {
          // Wrong-stop cache hit — retry shortly instead of painting it.
          scheduleSitePoll(1_000)
          return
        } else {
          const rows = "arrivals" in result ? result.arrivals : result.data
          const tagged = await tagStopArrivals(rows, async () => {
            const lineResult =
              siteScope === "board"
                ? await getBoardApi<GetLineArrivalsResult>("line-arrivals", {
                    lines: lineIdsForThisPoll.join(","),
                  })
                : await getLineArrivalsAction(lineIdsForThisPoll)
            return lineResult.ok ? lineResult.arrivals : null
          })
          if (cancelled || paused) return
          applySuccess(tagged)
        }
      } catch (caught) {
        noteDeploySkew(caught)
        applyFailure("Failed to load arrivals.")
      }
      if (!cancelled && !paused) scheduleSitePoll()
    }

    const resolveUserKey = (): string | null =>
      usingOverride ? overrideKey : getAppKey()

    const startUserPoll = async () => {
      const appKey = resolveUserKey()
      if (!appKey) {
        applyFailure("Add a TfL API key to load live arrivals with your quota.")
        return
      }

      try {
        const client = await createBrowserTflClient(appKey)
        if (cancelled) return

        stopPoll = client.realtime.pollArrivals(
          {
            stopPointIds: idsForThisPoll,
            sortBy: "timeToStation",
            intervalMs: pollMs,
            immediate: true,
          },
          (arrivals) => {
            if (cancelled || paused) return
            if (!arrivalsBelongToStops(arrivals, idsForThisPoll)) return
            void tagStopArrivals(arrivals, async () =>
              client.line.getArrivals({ lineIds: lineIdsForThisPoll })
            ).then((tagged) => {
              if (cancelled || paused) return
              applySuccess(tagged)
            })
          },
          (caught) => {
            if (cancelled) return
            const translated = translateTflClientError(caught, [appKey])
            if (translated.kind === "rate-limited") {
              applyRateLimit()
              return
            }
            if (!usingOverride && translated.kind === "invalid-key") {
              markInvalid(translated)
            }
            applyFailure(translated.message)
          }
        )
      } catch (caught) {
        if (cancelled) return
        noteDeploySkew(caught)
        const appKeyForRedact = resolveUserKey() ?? ""
        const translated = translateTflClientError(caught, [appKeyForRedact])
        if (translated.kind === "rate-limited") {
          applyRateLimit()
          return
        }
        if (!usingOverride && translated.kind === "invalid-key") {
          markInvalid(translated)
        }
        applyFailure(translated.message)
      }
    }

    const handleVisibility = () => {
      const hidden = shouldPausePollingForVisibility(document.visibilityState)
      if (hidden) {
        paused = true
        clearTimer()
        stopPoll?.()
        stopPoll = undefined
        return
      }

      paused = false
      if (source === "site") {
        void runSiteLoad()
      } else {
        void startUserPoll()
      }
    }

    document.addEventListener("visibilitychange", handleVisibility)

    if (shouldPausePollingForVisibility(document.visibilityState)) {
      paused = true
    } else if (source === "site") {
      void runSiteLoad()
    } else {
      void startUserPoll()
    }

    return () => {
      cancelled = true
      clearTimer()
      stopPoll?.()
      document.removeEventListener("visibilitychange", handleVisibility)
    }
  }, [
    pathKey,
    refreshNonce,
    pollMs,
    source,
    trimmedStop,
    pollStopKey,
    sharedTrackKey,
    familyKey,
    isInvalid,
    usingOverride,
    overrideKey,
    getAppKey,
    markInvalid,
    resetKey,
    siteScope,
    siteEachStop,
  ])

  if (isInvalid) {
    return {
      data: [],
      loadedData,
      loading: false,
      fetchError: credentialError?.message ?? INVALID_KEY_FALLBACK,
      fetchedAt,
      refresh,
      source,
      rateLimited: credentialError?.kind === "rate-limited",
    }
  }

  if (!trimmedStop) {
    return {
      data: [],
      loadedData: [],
      loading: false,
      fetchError: null,
      fetchedAt,
      refresh,
      source,
      rateLimited: false,
    }
  }

  return {
    data,
    loadedData,
    loading,
    fetchError: pollError,
    fetchedAt,
    refresh,
    source,
    rateLimited,
  }
}
