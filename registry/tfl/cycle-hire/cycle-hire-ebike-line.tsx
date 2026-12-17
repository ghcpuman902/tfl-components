"use client"

import { Battery, BatteryFull, BatteryLow } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  eBikeLineLabel,
  formatEBikeRange,
  hiddenEBikesLabel,
  splitEBikeNumber,
  type DockEBikePicks,
  type EBikeBatteryLevel,
  type EBikePick,
} from "@/lib/tfl/cycle-hire-ebike-picks"

const HIGH_TEXT_CLASS = "text-emerald-600 dark:text-emerald-400"
const BATTERY_ICON_STROKE = 2
const LOW_TEXT_CLASS = "text-amber-600 dark:text-amber-400"

const LEVEL_ICON = {
  high: BatteryFull,
  low: BatteryLow,
  unknown: Battery,
} as const

const LEVEL_CLASS = {
  high: HIGH_TEXT_CLASS,
  low: LOW_TEXT_CLASS,
  unknown: "text-muted-foreground/60",
} as const

/**
 * Matches Lucide's BatteryMedium geometry with a muted outer shell and green
 * inner charge bars.
 */
const MidBatteryIcon = ({ className }: { className?: string }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={BATTERY_ICON_STROKE}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={cn("size-4 shrink-0 text-muted-foreground", className)}
  >
    <rect x="2" y="6" width="16" height="12" rx="2" />
    <path d="M22 14v-4" />
    <g className={HIGH_TEXT_CLASS} stroke="currentColor">
      <path d="M6 14v-4" />
      <path d="M10 14v-4" />
    </g>
  </svg>
)

/** Battery icon whose fill and colour come from the bike's range. */
export const EBikeBattery = ({
  level,
  className,
}: {
  level: EBikeBatteryLevel
  className?: string
}) => {
  if (level === "mid") {
    return <MidBatteryIcon className={className} />
  }
  const Icon = LEVEL_ICON[level]
  return (
    <Icon
      aria-hidden
      className={cn("size-4 shrink-0", LEVEL_CLASS[level], className)}
    />
  )
}

const FullNumber = ({
  pick,
  prefixClassName,
}: {
  pick: EBikePick
  prefixClassName?: string
}) => {
  if (pick.id === null) {
    return <span className="text-muted-foreground">E-bike</span>
  }
  const { prefix, suffix } = splitEBikeNumber(pick)
  return (
    <span className="font-semibold tabular-nums">
      {prefix ? (
        <span className={cn("text-muted-foreground", prefixClassName)}>
          {prefix}
        </span>
      ) : null}
      <span className="text-foreground">{suffix}</span>
    </span>
  )
}

const EBikeDetail = ({
  dockName,
  picks,
  prefixClassName,
}: {
  dockName: string
  picks: DockEBikePicks
  prefixClassName?: string
}) => (
  <>
    <PopoverHeader>
      <PopoverTitle className="text-balance">{dockName}</PopoverTitle>
      <PopoverDescription>
        {picks.all.length} {picks.all.length === 1 ? "e-bike" : "e-bikes"}, best
        range first
      </PopoverDescription>
    </PopoverHeader>
    <ul className="flex max-h-[50svh] flex-col overflow-y-auto">
      {picks.all.map((pick, index) => (
        <li
          key={pick.id ?? index}
          className="flex h-8 items-center justify-between gap-3 border-t border-border/60 first:border-t-0"
        >
          <FullNumber pick={pick} prefixClassName={prefixClassName} />
          <span className="flex items-center gap-1.5 tabular-nums">
            <span className={cn(pick.level === "low" && LOW_TEXT_CLASS)}>
              {formatEBikeRange(pick.rangeMiles)}
              {pick.level === "low" ? (
                <span className="sr-only">, low</span>
              ) : null}
            </span>
            <EBikeBattery level={pick.level} />
          </span>
        </li>
      ))}
    </ul>
    <p className="text-xs text-muted-foreground">Ranges are estimates.</p>
  </>
)

/**
 * One line under a dock: as many best-range e-bikes as fit comfortably with a
 * battery icon each, and how many more are hidden. Tap, click, hover or focus
 * opens every bike's full number and range. Without picks it keeps its height
 * while loading and shows nothing.
 */
export const CycleHireEBikeLine = ({
  dockName,
  picks,
  className,
  prefixClassName,
}: {
  dockName: string
  picks?: DockEBikePicks
  className?: string
  /** Classes for the muted leading digits of a full bike number. */
  prefixClassName?: string
}) => {
  if (!picks || picks.picks.length === 0) {
    return <div className={className} aria-hidden="true" />
  }
  const hidden = hiddenEBikesLabel(picks)
  return (
    <div className={className} data-ebike-line>
      <Popover>
        <PopoverTrigger
          openOnHover
          delay={150}
          aria-label={eBikeLineLabel(dockName, picks)}
          className="flex h-5 w-full min-w-0 cursor-pointer items-center justify-start gap-3 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            className="flex min-w-0 items-center gap-3 overflow-hidden"
            aria-hidden="true"
          >
            {picks.picks.map((pick, index) => (
              <span
                key={pick.id ?? index}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap"
              >
                {picks.format === "full" && pick.id !== null ? (
                  <FullNumber pick={pick} prefixClassName={prefixClassName} />
                ) : (
                  <span
                    className={cn(
                      "tabular-nums",
                      pick.id === null
                        ? "font-medium"
                        : "font-semibold text-foreground"
                    )}
                  >
                    {pick.label}
                  </span>
                )}
                <EBikeBattery level={pick.level} />
              </span>
            ))}
          </span>
          {hidden ? (
            <span
              className={cn(
                "shrink-0 whitespace-nowrap tabular-nums",
                picks.hiddenAllLow ? LOW_TEXT_CLASS : "text-muted-foreground"
              )}
              aria-hidden="true"
            >
              {hidden}
            </span>
          ) : null}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64" data-ebike-detail>
          <EBikeDetail
            dockName={dockName}
            picks={picks}
            prefixClassName={prefixClassName}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}
