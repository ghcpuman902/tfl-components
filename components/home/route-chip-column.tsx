"use client"

import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { BusNumberChip } from "@/components/tfl/arrivals/bus-number-chip"
import { cn } from "@/lib/utils"

/** Chips on the last row when `count` chips go `perRow` across. */
const tail = (count: number, perRow: number) =>
  count - perRow * (Math.ceil(count / perRow) - 1)

/**
 * Chips per row for `count` chips that wrap `fit` across: the fewest rows that fit, filled
 * evenly (9 that fit 4 across go 3 + 3 + 3, never 4 + 4 + 1). If that still leaves one chip
 * alone on the last row, one more per row is tried while it fits `limit` across.
 */
export const balancedPerRow = (count: number, fit: number, limit = fit) => {
  if (count < 1 || fit < 1) return Math.max(count, 1)
  const even = Math.ceil(count / Math.ceil(count / fit))
  if (count <= even || tail(count, even) > 1) return even
  for (let across = even + 1; across <= limit; across += 1)
    if (count <= across || tail(count, across) > 1) return across
  return even
}

/** The most of its row the chip column may take, to keep a lone chip off its own line. */
const MAX_COLUMN_SHARE = 0.65

/** Rows a wrapped run of chips fell onto: how many chips share each distinct top edge. */
const rowCounts = (chips: readonly HTMLElement[]) => {
  const rows = new Map<number, number>()
  for (const chip of chips) {
    const top = Math.round(chip.getBoundingClientRect().top)
    rows.set(top, (rows.get(top) ?? 0) + 1)
  }
  return [...rows.values()]
}

/**
 * The right-hand column of bus route chips (search results, the Board's stop editor).
 * It wraps like any flex row, then narrows itself to the balanced count per row, so a
 * lone chip never sits on its own line under a full one.
 */
export const RouteChipColumn = ({
  routes,
  className,
  widen = false,
  renderChip,
  collapse = false,
}: {
  routes: readonly string[]
  className?: string
  /**
   * Let the column take up to this much more of its row to avoid a lone chip. Only for rows
   * whose name wraps; a row that truncates its name (the Board's stop editor) keeps its room.
   */
  widen?: boolean
  /** Defaults to the bus number chip. The River editor passes the Board's river chip. */
  renderChip?: (route: string) => ReactNode
  collapse?: boolean
}) => {
  const ref = useRef<HTMLSpanElement>(null)
  const measureRef = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(0)
  // The list, not the array: parents rebuild the array on every render.
  const list = routes.join(",")
  useLayoutEffect(() => {
    const column = ref.current
    const row = column?.parentElement
    if (!column || !row) return
    const balance = () => {
      if (collapse) {
        const measures = measureRef.current
        if (!measures) return
        const chips = [...measures.children]
        const gap = parseFloat(getComputedStyle(column).columnGap) || 0
        const available = column.clientWidth
        let count = Math.min(routes.length, 6)
        while (count > 0) {
          const widths = chips.slice(0, count).reduce((sum, chip) => sum + chip.getBoundingClientRect().width, 0)
          const hidden = routes.length - count
          const more = hidden ? chips[routes.length + hidden - 1]?.getBoundingClientRect().width ?? 0 : 0
          if (widths + more + gap * (count - 1 + (hidden ? 1 : 0)) <= available) break
          count -= 1
        }
        setVisible(count)
        return
      }
      column.style.maxWidth = ""
      const chips = [...column.children] as HTMLElement[]
      if (chips.length < 3) return
      const counts = rowCounts(chips)
      if (counts.length < 2) return
      const fit = Math.max(...counts)
      const gap = parseFloat(getComputedStyle(column).columnGap) || 0
      const chipWidth = chips[0]!.getBoundingClientRect().width
      // A widening column may take up to this much of the row.
      const limit = widen
        ? Math.floor(
            (row.clientWidth * MAX_COLUMN_SHARE + gap) / (chipWidth + gap)
          )
        : fit
      const across = balancedPerRow(chips.length, fit, limit)
      if (across === fit) return
      column.style.maxWidth = `${Math.ceil(across * chipWidth + (across - 1) * gap)}px`
    }
    balance()
    const observer = new ResizeObserver(balance)
    observer.observe(row)
    if (collapse) observer.observe(column)
    return () => observer.disconnect()
  }, [list, widen, collapse, routes.length])
  return (
    <span ref={ref} data-route-chip-area className={cn("relative flex shrink-0 flex-wrap justify-end gap-1", collapse && "w-full min-w-0 flex-nowrap", className)}>
      {collapse ? <span ref={measureRef} aria-hidden className="pointer-events-none invisible fixed flex w-max gap-1">
        {routes.map((route) => <Fragment key={route}>{renderChip ? renderChip(route) : <BusNumberChip label={route} />}</Fragment>)}
        {routes.map((_, index) => <span key={index} className="shrink-0 text-sm">+{index + 1}</span>)}
      </span> : null}
      {(collapse ? routes.slice(0, visible) : (list ? list.split(",") : [])).map((route) =>
        renderChip ? (
          <Fragment key={route}>{renderChip(route)}</Fragment>
        ) : (
          <BusNumberChip key={route} label={route} />
        )
      )}
      {collapse && visible < routes.length ? <span data-more-routes className="shrink-0 text-sm">+{routes.length - visible}</span> : null}
    </span>
  )
}
