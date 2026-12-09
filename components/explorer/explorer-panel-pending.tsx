"use client"

import { useEffect, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"

/** How long the panel may stay in its loading state before it offers a retry. */
export const EXPLORER_PANEL_TIMEOUT_MS = 8_000

type ExplorerPanelPendingProps = {
  /** Called by "Try again". Defaults to refreshing the current route. */
  onRetry?: () => void
}

/**
 * Loading state for the Explore panel under the tabs. Same three blocks as the
 * route's skeleton, so nothing moves when the panel arrives. After the timeout
 * the first block says so and offers a retry, in the same space.
 */
export const ExplorerPanelPending = ({ onRetry }: ExplorerPanelPendingProps) => {
  const router = useRouter()
  const [timedOut, setTimedOut] = useState(false)
  const [refreshing, startRefresh] = useTransition()

  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), EXPLORER_PANEL_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [])

  const retry = () => {
    setTimedOut(false)
    if (onRetry) onRetry()
    else startRefresh(() => router.refresh())
  }

  return (
    <div className="space-y-6" aria-busy aria-label="Loading modes">
      {timedOut && !refreshing ? (
        <div
          role="alert"
          className="flex h-40 w-full flex-col items-center justify-center gap-3 rounded-md bg-muted p-4 text-center text-sm"
        >
          <p>This is taking longer than usual.</p>
          <Button type="button" variant="outline" size="sm" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : (
        <Skeleton className="h-40 w-full" />
      )}
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  )
}
