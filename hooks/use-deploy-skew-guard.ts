"use client"

import { useEffect } from "react"
import { toast } from "sonner"
import {
  DEPLOY_SKEW_LONG_HIDDEN_MS,
  DEPLOY_SKEW_RELOADS_STORAGE_KEY,
  DEPLOY_SKEW_DATA_STOPPED_MS,
  DEPLOY_SKEW_VERSION_CHECK_MS,
  DEPLOY_SKEW_VISIBLE_SPREAD_MS,
  DEPLOY_VERSION_PATH,
  canSpendDeploySkewReload,
  isDeploySkewError,
  parseDeploySkewReloadLog,
  spendDeploySkewReload,
  type DeploySkewReloadLog,
} from "@/lib/tfl/deploy-skew"

/**
 * One guard per page, kept outside React so it survives an error boundary
 * replacing the Board. A stale tab reloads at once while hidden; while visible
 * it waits a random 0–30 s spread and for no open dialog or focused field. A
 * fullscreen, Home Screen or kiosk board whose data still flows waits until it
 * is hidden; one whose data stopped for 2 minutes reloads anyway. After the
 * reload cap, a toast.
 */
const guard = {
  installed: false,
  reloading: false,
  staleSince: null as number | null,
  dead: false,
  probing: false,
  lastAnswerAt: null as number | null,
  watchdog: undefined as ReturnType<typeof setInterval> | undefined,
  reloadAt: 0,
  forId: undefined as string | undefined,
  hiddenAt: null as number | null,
  baselineId: null as string | null,
  toastShown: false,
  timer: undefined as ReturnType<typeof setInterval> | undefined,
}

const readLog = (): DeploySkewReloadLog | null => {
  try {
    return parseDeploySkewReloadLog(
      window.sessionStorage.getItem(DEPLOY_SKEW_RELOADS_STORAGE_KEY)
    )
  } catch {
    return null
  }
}

const writeLog = (log: DeploySkewReloadLog) => {
  try {
    window.sessionStorage.setItem(
      DEPLOY_SKEW_RELOADS_STORAGE_KEY,
      JSON.stringify(log)
    )
  } catch {
    // No sessionStorage: the budget cannot persist, so the toast is the only path.
  }
}

const isFullscreen = () =>
  Boolean(
    document.fullscreenElement ??
      (document as Document & { webkitFullscreenElement?: Element | null })
        .webkitFullscreenElement
  )

/** Home Screen apps and kiosk browsers are walls too, without the Fullscreen API. */
const isWallDisplay = () =>
  isFullscreen() ||
  window.matchMedia("(display-mode: fullscreen), (display-mode: standalone)")
    .matches

const isBusy = () => {
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return true
  const active = document.activeElement
  if (!(active instanceof HTMLElement)) return false
  return (
    active.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)
  )
}

/** A second Toaster inside the Board root: the page one is hidden behind fullscreen. */
export const DEPLOY_SKEW_TOASTER_ID = "board-fullscreen"

const showReloadToast = () => {
  if (guard.toastShown) return
  guard.toastShown = true
  const message = guard.dead
    ? "This board has stopped updating."
    : "A newer version of this page is ready."
  toast.info(message, {
    id: "deploy-skew",
    toasterId: isFullscreen() ? DEPLOY_SKEW_TOASTER_ID : undefined,
    duration: Number.POSITIVE_INFINITY,
    action: { label: "Reload", onClick: () => window.location.reload() },
  })
}

const stopTimer = () => {
  if (guard.timer) clearInterval(guard.timer)
  guard.timer = undefined
}

const reloadNow = () => {
  const now = Date.now()
  const log = readLog()
  if (!canSpendDeploySkewReload(log, now)) {
    stopTimer()
    showReloadToast()
    return
  }
  writeLog(spendDeploySkewReload(log, now, guard.forId))
  stopTimer()
  guard.reloading = true
  window.location.reload()
}

const tick = () => {
  if (guard.staleSince === null || guard.reloading) return
  if (document.visibilityState === "hidden") {
    reloadNow()
    return
  }
  if (Date.now() < guard.reloadAt || isBusy()) return
  if (guard.dead || !isWallDisplay()) reloadNow()
}

const markStale = (immediate = false) => {
  if (guard.staleSince !== null) {
    if (immediate) guard.reloadAt = Date.now()
    tick()
    return
  }
  const now = Date.now()
  guard.staleSince = now
  guard.reloadAt = immediate
    ? now
    : now + Math.random() * DEPLOY_SKEW_VISIBLE_SPREAD_MS
  guard.timer = setInterval(tick, 1_000)
  tick()
}

const checkVersion = async () => {
  if (guard.staleSince !== null) return
  try {
    const response = await fetch(DEPLOY_VERSION_PATH, {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    })
    if (!response.ok) return
    const { id } = (await response.json()) as { id?: unknown }
    if (typeof id !== "string" || !id) return
    const mine =
      guard.baselineId ?? document.documentElement.dataset.dplId ?? null
    guard.baselineId = mine ?? id
    if (!mine || id === mine) return
    // Already reloaded for this id and still behind: the ids are not comparable.
    if (readLog()?.forId === id) return
    guard.forId = id
    markStale()
  } catch {
    // Offline or timed out: the next check tries again.
  }
}

const onVisibility = () => {
  if (document.visibilityState === "hidden") {
    guard.hiddenAt = Date.now()
    tick()
    return
  }
  const hiddenFor = guard.hiddenAt === null ? 0 : Date.now() - guard.hiddenAt
  guard.hiddenAt = null
  // Polls pause while hidden: give them a fresh window to answer.
  if (guard.lastAnswerAt !== null) guard.lastAnswerAt = Date.now()
  if (hiddenFor > DEPLOY_SKEW_LONG_HIDDEN_MS) markStale(true)
  else void checkVersion()
}

const onRejection = (event: PromiseRejectionEvent) => {
  noteDeploySkew(event.reason)
}

const install = () => {
  if (guard.installed || typeof window === "undefined") return
  guard.installed = true
  document.addEventListener("visibilitychange", onVisibility)
  window.addEventListener("unhandledrejection", onRejection)
  if (document.visibilityState === "hidden") guard.hiddenAt = Date.now()
}

const watchData = async () => {
  if (
    guard.probing ||
    guard.lastAnswerAt === null ||
    document.visibilityState !== "visible" ||
    Date.now() - guard.lastAnswerAt <= DEPLOY_SKEW_DATA_STOPPED_MS
  ) {
    return
  }
  // Reload only when the site answers; offline, a reload would strand the tab on an error page.
  guard.probing = true
  const reachable = await fetch(DEPLOY_VERSION_PATH, {
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  }).then(
    (response) => response.ok,
    () => false
  )
  guard.probing = false
  if (!reachable) return
  guard.dead = true
  markStale(true)
}

/** Call when a live source answered (data, quota or an upstream error). Board pages only: inert until useDeploySkewGuard runs. */
export const noteBoardAnswer = () => {
  if (!guard.installed) return
  guard.lastAnswerAt = Date.now()
  guard.watchdog ??= setInterval(watchData, 5_000)
}

/** Call from a `catch`: true when the error proves this Board tab is on an older deploy. */
export const noteDeploySkew = (error: unknown): boolean => {
  if (!guard.installed || !isDeploySkewError(error)) return false
  markStale()
  return true
}

/** Board pages: watch for a newer deploy and heal the tab without a click. */
export const useDeploySkewGuard = (enabled = true) => {
  useEffect(() => {
    if (!enabled) return
    install()
    void checkVersion()
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void checkVersion()
    }, DEPLOY_SKEW_VERSION_CHECK_MS)
    return () => clearInterval(id)
  }, [enabled])
}
