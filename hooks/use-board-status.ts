"use client"

import { useCallback, useEffect, useState } from "react"
import { sortLinesBySeverityAndOrder } from "tfl-ts"
import { createBrowserTflClient } from "@/lib/tfl/browser-tfl-client"
import { BOARD_RATE_LIMIT_INLINE } from "@/lib/tfl/board-rate-limit"
import { getBoardApi } from "@/lib/tfl/board-api-client"
import { noteBoardAnswer, noteDeploySkew } from "@/hooks/use-deploy-skew-guard"
import { expectRows } from "@/lib/tfl/deploy-skew"
import { shouldPausePollingForVisibility } from "@/lib/tfl/dual-path-arrivals"
import type { StatusLine } from "@/lib/tfl/status-types"
import { translateTflClientError } from "@/lib/tfl/tfl-error-translation"

export const STATUS_POLL_MS = 60_000
const DEFAULT_POLL_MS = STATUS_POLL_MS

/** Keep in sync with `CACHED_STATUS_MODES` / `DEFAULT_STATUS_MODES`. */
const STATUS_MODES = [
  "tube",
  "elizabeth-line",
  "dlr",
  "tram",
  "overground",
] as const

type UseBoardStatusOptions = {
  /** Hash-fragment key. Empty/null uses the site cache once (no poll). */
  appKey: string | null
  pollMs?: number
  enabled?: boolean
  /** Changing this tears down the current poller (hash-only board updates). */
  resetKey?: string
}

type UseBoardStatusResult = {
  data: StatusLine[]
  /** Clock for tfl-ts current-row helpers. Null until the first successful load. */
  fetchedAt: number | null
  loading: boolean
  error: string | null
  source: "site" | "user"
  refresh: () => void
  rateLimited: boolean
}

/**
 * Tube & rail status for the hosted board.
 * User key → browser poll (paused while hidden).
 * No key → poll the project-key cache so an unattended board recovers after quota.
 */
export const useBoardStatus = ({
  appKey,
  pollMs = DEFAULT_POLL_MS,
  enabled = true,
  resetKey,
}: UseBoardStatusOptions): UseBoardStatusResult => {
  const trimmed = appKey?.trim() ?? ""
  const source = trimmed ? "user" : "site"

  const [data, setData] = useState<StatusLine[]>([])
  const [fetchedAt, setFetchedAt] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [rateLimited, setRateLimited] = useState(false)

  const refresh = useCallback(() => {
    setLoading(true)
    setRefreshNonce((n) => n + 1)
  }, [])

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let paused = false

    const clearTimer = () => {
      if (timer) {
        clearTimeout(timer)
        timer = undefined
      }
    }

    const applySuccess = (rows: StatusLine[], stamp: number) => {
      if (cancelled) return
      noteBoardAnswer()
      setRateLimited(false)
      setError(null)
      setData(rows)
      setFetchedAt(stamp)
      setLoading(false)
    }

    const applyFailure = (message: string) => {
      if (cancelled) return
      setRateLimited(false)
      setError(message)
      setData([])
      setFetchedAt(null)
      setLoading(false)
    }

    const applyRateLimit = () => {
      if (cancelled) return
      noteBoardAnswer()
      setRateLimited(true)
      setError(BOARD_RATE_LIMIT_INLINE)
      setData([])
      setFetchedAt(null)
      setLoading(false)
    }

    const scheduleSitePoll = () => {
      clearTimer()
      if (cancelled || paused) return
      timer = setTimeout(() => {
        void runSiteLoad()
      }, pollMs)
    }

    const runSiteLoad = async () => {
      if (cancelled || paused) return
      try {
        const payload = await getBoardApi<
          | { ok: true; data: StatusLine[]; fetchedAt: number; rateLimited: boolean }
          | { ok: false; error: string }
        >("status")
        if (cancelled || paused) return
        noteBoardAnswer()
        if (!payload.ok) applyFailure(payload.error)
        else if (payload.rateLimited) applyRateLimit()
        else applySuccess(expectRows(payload.data), payload.fetchedAt)
      } catch (caught) {
        noteDeploySkew(caught)
        applyFailure("Failed to load line status.")
      }
      if (!cancelled && !paused) scheduleSitePoll()
    }

    const runUserLoad = async () => {
      if (cancelled || paused) return
      try {
        const client = await createBrowserTflClient(trimmed)
        if (cancelled || paused) return
        const stamp = Date.now()
        const rows = sortLinesBySeverityAndOrder(
          await client.line.getStatus({
            modes: [...STATUS_MODES],
            detail: true,
          }),
          { now: stamp }
        )
        applySuccess(rows, stamp)
      } catch (caught) {
        noteDeploySkew(caught)
        const translated = translateTflClientError(caught, [trimmed])
        if (translated.kind === "rate-limited") applyRateLimit()
        else applyFailure(translated.message)
        return
      }

      clearTimer()
      if (cancelled || paused) return
      timer = setTimeout(() => {
        void runUserLoad()
      }, pollMs)
    }

    const handleVisibility = () => {
      const hidden = shouldPausePollingForVisibility(document.visibilityState)
      if (hidden) {
        paused = true
        clearTimer()
        return
      }
      paused = false
      if (source === "user") {
        void runUserLoad()
      } else {
        void runSiteLoad()
      }
    }

    document.addEventListener("visibilitychange", handleVisibility)

    if (source === "site") {
      void runSiteLoad()
    } else if (shouldPausePollingForVisibility(document.visibilityState)) {
      paused = true
    } else {
      void runUserLoad()
    }

    return () => {
      cancelled = true
      clearTimer()
      document.removeEventListener("visibilitychange", handleVisibility)
    }
  }, [enabled, pollMs, source, trimmed, refreshNonce, resetKey])

  return { data, fetchedAt, loading, error, source, refresh, rateLimited }
}
