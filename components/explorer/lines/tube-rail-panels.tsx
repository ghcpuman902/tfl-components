"use client"

import { LineInspector } from "@/components/explorer/entity-inspector/line-inspector"
import { getExplorerLineDetailsPromise } from "@/components/explorer/tube-rail-detail-cache"
import { useExplorerChromeState } from "@/components/explorer/use-explorer-chrome"
import { useOptimisticLine } from "@/components/explorer/use-optimistic-selection"
import { LineColorBar } from "@/components/tfl/brand/line-badge"
import { LineName } from "@/components/tfl/brand/line-name"
import type { ExplorerState } from "@/lib/tfl/explorer-url-state"
import type {
  ExplorerLineDetailsPayload,
  ExplorerLineSummary,
} from "@/lib/tfl/explorer/common"
import { cn } from "@/lib/utils"

type LinesTubeRailPanelProps = {
  state: ExplorerState
  lines: readonly ExplorerLineSummary[]
  detailsPromise?: Promise<ExplorerLineDetailsPayload> | null
}

/** Cached Tube & rail line directory — no keyed lookup required for the full set. */
export const LinesTubeRailPanel = ({
  state: pathState,
  lines,
  detailsPromise,
}: LinesTubeRailPanelProps) => {
  const state = useExplorerChromeState(pathState)
  const {
    selectedLine,
    direction,
    detailsPending,
    handleSelectLine,
    handleDirectionChange,
  } = useOptimisticLine(lines, state)

  const initialId =
    lines.find((line) => line.id.toLowerCase() === pathState.id?.toLowerCase())
      ?.id ?? lines[0]?.id
  const initialPromise =
    selectedLine?.id === initialId && direction === pathState.dir
      ? detailsPromise
      : undefined
  const currentDetails =
    initialPromise ??
    (selectedLine
      ? getExplorerLineDetailsPromise("tube-rail", selectedLine.id, direction)
      : undefined)

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
      <ul className="grid min-w-0 gap-2 sm:grid-cols-2">
        {lines.map((line) => {
          const selected = line.id === selectedLine?.id
          return (
            <li key={line.id} className="min-w-0">
              <button
                type="button"
                aria-pressed={selected}
                aria-label={line.name}
                onClick={() => handleSelectLine(line.id)}
                className={cn(
                  "flex w-full min-w-0 flex-col gap-2 rounded-lg border border-border bg-card p-3 text-left transition-colors hover:bg-muted/50",
                  selected && "ring-1 ring-primary"
                )}
              >
                <span
                  data-line={line.id}
                  className="tfl-dark-line-text block w-full min-w-0 font-semibold text-[var(--line-color)]"
                >
                  <LineName lineId={line.id} name={line.name} wrap />
                </span>
                <LineColorBar lineId={line.id} modeName={line.modeName} />
                <code className="text-xs text-muted-foreground">{line.id}</code>
              </button>
            </li>
          )
        })}
      </ul>

      {selectedLine ? (
        <LineInspector
          line={selectedLine}
          direction={direction}
          domain="tube-rail"
          detailsPromise={currentDetails}
          detailsPending={detailsPending}
          shallowDirection
          onDirectionChange={handleDirectionChange}
        />
      ) : null}
    </div>
  )
}
