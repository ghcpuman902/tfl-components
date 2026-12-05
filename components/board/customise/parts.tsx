"use client"

import { type ReactNode } from "react"
import {
  EllipsisIcon,
  EyeIcon,
  EyeOffIcon,
  LoaderCircleIcon,
  MinusIcon,
  PlusIcon,
} from "lucide-react"
import { LINE_ORDER } from "tfl-ts"
import { MoveItems } from "@/components/board/customise/move-items"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { BoardModeRoundel } from "@/components/board/board-mode-roundel"
import type { CustomiseController } from "@/components/board/customise/types"
import {
  ARRIVALS_RHYTHM_VARS,
  ARRIVALS_TILE_CLASS,
} from "@/components/tfl/arrivals/arrivals-board-view"
import { TfLRoundel } from "@/components/tfl/brand/tfl-roundel"
import { StationNameTitle } from "@/components/tfl/station-name"
import {
  CUSTOMISE_PANEL_LABEL,
  canHidePanel,
  canStepHeight,
  heightLabel,
  panelHeight,
  panelShown,
  panelSummaryText,
  stepHeight,
} from "@/lib/tfl/board-customise"
import type { BoardPanelKind } from "@/lib/tfl/board-panels"
import { getLineNameTiers } from "@/lib/tfl/line-names"
import type { RoundelPreset } from "@/lib/tfl/roundel-presets"
import { cn } from "@/lib/utils"

/** Square icon button, 44 px target. */
export const ICON_BUTTON =
  "inline-flex size-11 shrink-0 items-center justify-center text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:text-muted-foreground disabled:opacity-60"

export const SQUARE_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-1.5 border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:border-foreground aria-pressed:font-medium aria-pressed:shadow-[inset_0_0_0_1px_var(--foreground)] disabled:opacity-50"

export const TEXT_LINK =
  "inline-flex min-h-11 items-center text-sm underline underline-offset-4"

export const SQUARE_CHECK =
  "size-5 shrink-0 appearance-none border border-input bg-background checked:border-foreground checked:bg-foreground checked:shadow-[inset_0_0_0_3px_var(--background)]"

export { ChosenMark } from "@/components/board/customise/chosen-mark"

const ROUNDEL: Record<BoardPanelKind, RoundelPreset> = {
  rail: "underground",
  bus: "buses",
  status: "tfl",
  river: "river",
  cycle: "cycles",
}

export const PanelRoundel = ({ kind }: { kind: BoardPanelKind }) => (
  <BoardModeRoundel variant={ROUNDEL[kind]} className="size-4" />
)

export const lineName = (lineId: string) => getLineNameTiers(lineId).full

/** One line, no wrapping: what this panel shows (see panelSummaryText). */
export const panelSummary = (
  api: CustomiseController,
  kind: BoardPanelKind,
  options: { hiddenRow?: boolean } = {}
): string | null =>
  panelSummaryText({
    kind,
    shown: panelShown(api.layout, kind),
    target: api.panelTarget(kind),
    height: panelHeight(api.layout, kind),
    stationName: api.stationName,
    railLineNames: (api.railLines.length > 0
      ? api.railLines
      : api.servingLines.map((line) => line.lineId)
    ).map(lineName),
    firstStatusLineName: api.statusLines[0]
      ? lineName(api.statusLines[0])
      : null,
    hiddenRow: options.hiddenRow,
  })

/** Eye = on the board or not. While "Only show this" is on, others read as off. */
export const PanelEye = ({
  api,
  kind,
}: {
  api: CustomiseController
  kind: BoardPanelKind
}) => {
  const label = CUSTOMISE_PANEL_LABEL[kind]
  const shown = panelShown(api.layout, kind)
  const locked = shown && !canHidePanel(api.layout, kind)
  return (
    <button
      type="button"
      aria-label={shown ? `Hide ${label}` : `Show ${label}`}
      aria-pressed={shown}
      disabled={locked}
      title={locked ? "A board needs at least one part" : undefined}
      className={cn(ICON_BUTTON, !shown && "text-muted-foreground")}
      onClick={() => api.setPanelOn(kind, !shown)}
    >
      {shown ? (
        <EyeIcon className="size-5" aria-hidden />
      ) : (
        <EyeOffIcon className="size-5" aria-hidden />
      )}
    </button>
  )
}

/**
 * ⋯ on the right: "Only show this" and the column, and (`takeOff`, where a
 * list has no eye) taking the part off the board. Closes on outside tap.
 */
export const PanelMenu = ({ api, kind, takeOff = false, move }: {
  api: CustomiseController
  kind: BoardPanelKind
  takeOff?: boolean
  move?: { index: number; count: number; onPlace: (index: number) => void }
}) => {
  const label = CUSTOMISE_PANEL_LABEL[kind]
  const solo = api.layout.solo === kind
  const column = api.layout.panels.find((panel) => panel.kind === kind)?.column ?? "p1"
  const itemClass = "min-h-11 cursor-pointer data-highlighted:bg-accent"
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger render={<DropdownMenuTrigger aria-label={`${label} options`} className={ICON_BUTTON} />}><EllipsisIcon className="size-5" aria-hidden /></TooltipTrigger>
        <TooltipContent positionerClassName="pointer-events-none" className="pointer-events-none">{label} options</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" aria-label={`${label} options`} className="w-64">
        {move ? <MoveItems {...move} /> : null}
        <DropdownMenuItem className={itemClass} onClick={() => api.toggleSolo(kind)}>{solo ? "Show everything again" : "Only show this"}</DropdownMenuItem>
        <p className="px-2 pt-2 pb-1 text-sm text-muted-foreground">Column</p>
        <DropdownMenuRadioGroup aria-label="Column" value={column} onValueChange={(value) => { if (value === "p1" || value === "p2") api.setPanelColumn(kind, value) }}>
          <DropdownMenuRadioItem className={itemClass} value="p1" closeOnClick={false}>Wide</DropdownMenuRadioItem>
          <DropdownMenuRadioItem className={itemClass} value="p2" closeOnClick={false}>Narrow</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        {takeOff ? <><DropdownMenuSeparator /><DropdownMenuItem className={itemClass} variant="destructive" disabled={!canHidePanel(api.layout, kind)} onClick={() => api.setPanelOn(kind, false)}>Take off the board</DropdownMenuItem></> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Height: shortest to Full; + is disabled at the top end. */
export const HeightStepper = ({
  api,
  kind,
}: {
  api: CustomiseController
  kind: BoardPanelKind
}) => {
  const value = panelHeight(api.layout, kind)
  const label = CUSTOMISE_PANEL_LABEL[kind]
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <span className="text-sm">Height</span>
      <div
        role="group"
        aria-label={`${label} height`}
        className="flex items-center border border-input"
      >
        <button
          type="button"
          aria-label={`Shorter ${label}`}
          disabled={!canStepHeight(kind, value, -1)}
          className={ICON_BUTTON}
          onClick={() => api.setPanelHeight(kind, stepHeight(kind, value, -1))}
        >
          <MinusIcon className="size-4" aria-hidden />
        </button>
        <output
          aria-live="polite"
          className="min-w-28 text-center text-sm tabular-nums"
        >
          {heightLabel(kind, value)}
        </output>
        <button
          type="button"
          aria-label={`Taller ${label}`}
          disabled={!canStepHeight(kind, value, 1)}
          className={ICON_BUTTON}
          onClick={() => api.setPanelHeight(kind, stepHeight(kind, value, 1))}
        >
          <PlusIcon className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  )
}

/** "Only Line status shown · Show all", else how many parts are on. */
export const SoloLine = ({
  api,
  title = true,
}: {
  api: CustomiseController
  title?: boolean
}) => {
  const solo = api.layout.solo
  const on = api.layout.panels.filter((panel) => panel.on).length
  return (
    <p
      role="status"
      className="flex min-h-11 items-center justify-between gap-3 text-sm"
    >
      {solo ? (
        <>
          <span>Only {CUSTOMISE_PANEL_LABEL[solo]} shown</span>
          <button
            type="button"
            className={TEXT_LINK}
            onClick={() => api.toggleSolo(solo)}
          >
            Show all
          </button>
        </>
      ) : (
        <>
          <span className="font-medium">{title ? "Board" : null}</span>
          <span className="text-muted-foreground">
            {on} of {api.layout.panels.length} parts on
          </span>
        </>
      )}
    </p>
  )
}

/** Async state of a panel's nearby stop. */
export const PanelTargetNote = ({
  api,
  kind,
}: {
  api: CustomiseController
  kind: BoardPanelKind
}) => {
  const target = api.panelTarget(kind)
  if (kind === "status" || (kind === "rail" && target === "ready")) return null
  return (
    <p
      role="status"
      className="flex min-h-11 items-center gap-2 text-sm text-muted-foreground"
    >
      {target === "ready" ? (
        `Uses the nearest stop to ${api.stationName}.`
      ) : target === "loading" ? (
        <>
          <LoaderCircleIcon
            className="size-4 animate-spin motion-reduce:animate-none"
            aria-hidden
          />
          Finding the nearest stop to {api.stationName}…
        </>
      ) : kind === "rail" ? (
        "Pick a station to show its trains."
      ) : (
        `Nothing near ${api.stationName}, so this part stays off the board.`
      )}
    </p>
  )
}

/** Lines the status part reports, in board order: yours, then the rest unless left out. */
export const statusOnBoard = (api: CustomiseController): readonly string[] =>
  api.statusOnlyThese
    ? api.statusLines
    : [
        ...api.statusLines,
        ...LINE_ORDER.filter((id) => !api.statusLines.includes(id)),
      ]

/** One tiny round dot per line in its colour, two rows (the only round shape). */
export const StatusDots = ({ lines }: { lines: readonly string[] }) => (
  <span
    role="img"
    aria-label={`${lines.length} lines`}
    className="grid w-max gap-0.5"
    style={{
      gridTemplateColumns: `repeat(${Math.max(1, Math.ceil(lines.length / 2))}, 0.375rem)`,
    }}
  >
    {lines.map((id) => (
      <span
        key={id}
        data-line={id}
        className="size-1.5 rounded-full bg-(--line-color)"
      />
    ))}
  </span>
)

const BOARD_TITLE =
  "tfl-title [font-synthesis:none] [font-weight:var(--tfl-title-weight,400)] [letter-spacing:var(--tfl-title-tracking,0)]"

/** The Board's own station header: roundel and fitted name. */
export const BoardStationHeader = ({ name, roundel }: { name: string; roundel: RoundelPreset }) => (
  <div
    style={ARRIVALS_RHYTHM_VARS}
    className="@container/arrivals w-full min-w-0"
  >
    <div
      className={cn(
        "flex min-w-0 items-center gap-x-3 text-3xl",
        ARRIVALS_TILE_CLASS
      )}
    >
      <TfLRoundel
        variant={roundel}
        className="size-[var(--arrivals-row)] shrink-0"
        aria-hidden
      />
      <p
        className={cn(
          "flex h-full min-w-0 flex-1 items-center text-3xl",
          BOARD_TITLE
        )}
      >
        <StationNameTitle name={name} />
      </p>
    </div>
  </div>
)

export const SectionHeading = ({
  id,
  children,
}: {
  id?: string
  children: ReactNode
}) => (
  <h3 id={id} className="pt-2 text-sm font-medium text-muted-foreground">
    {children}
  </h3>
)
