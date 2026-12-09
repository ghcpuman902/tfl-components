"use client"

import { useOptimistic, useTransition, type ReactNode } from "react"
import { useRouter, useSelectedLayoutSegments } from "next/navigation"
import { ExplorerPanelPending } from "@/components/explorer/explorer-panel-pending"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { DOMAIN_TAB_LIST_CLASS, DOMAIN_TILE_TRIGGER_CLASS } from "@/components/ui/folder-tabs"
import {
  PointsSvgArt,
  LinesKindArt,
} from "@/components/explorer/explorer-kind-cards"
import { TfLRoundel } from "@/components/tfl/brand/tfl-roundel"
import {
  buildExplorerHref,
  domainLabel,
  domainsForKind,
  kindLabel,
  parseExplorerPath,
  DEFAULT_EXPLORER_STATE,
  type ExplorerDomain,
  type ExplorerKind,
  type ExplorerState,
} from "@/lib/tfl/explorer-url-state"
import type { RoundelPreset } from "@/lib/tfl/roundel-presets"
import { cn } from "@/lib/utils"

type DomainTile = {
  value: ExplorerDomain
  label: string
  roundel: RoundelPreset
}

/** Sidebar order: Tube & rail, Bus, River, Cycle hire. */
const DOMAIN_TILES: readonly DomainTile[] = [
  {
    value: "tube-rail",
    label: domainLabel("tube-rail"),
    roundel: "underground",
  },
  { value: "bus", label: domainLabel("bus"), roundel: "buses" },
  { value: "river", label: domainLabel("river"), roundel: "river" },
  { value: "cycle", label: domainLabel("cycle"), roundel: "cycles" },
]

const domainTilesForKind = (kind: ExplorerKind): readonly DomainTile[] => {
  const available = new Set<string>(domainsForKind(kind))
  return DOMAIN_TILES.filter((tile) => available.has(tile.value))
}

/** Stable elements: the chrome re-renders on URL changes, the artwork does not. */
const POINTS_ART = <PointsSvgArt />
const LINES_ART = <LinesKindArt />

const KIND_TRIGGER_CLASS =
  "group relative flex aspect-[4/5] w-full cursor-pointer flex-col overflow-hidden rounded-(--explorer-radius) border-0 bg-muted p-0 text-left opacity-55 saturate-50 shadow-none transition-[opacity,filter,box-shadow] duration-300 hover:opacity-80 hover:saturate-75 hover:shadow-lg data-active:bg-muted data-active:opacity-100 data-active:saturate-100 data-active:shadow-xl data-active:hover:opacity-100 data-active:hover:saturate-100 sm:aspect-video dark:data-active:bg-muted [&_svg]:size-full [&_svg]:max-w-none [&_svg]:shrink-0"

const DomainTileLabel = ({
  roundel,
  label,
}: {
  roundel: RoundelPreset
  label: string
}) => (
  <>
    <TfLRoundel
      variant={roundel}
      text=""
      className="pointer-events-none size-7 shrink-0 sm:size-10"
      aria-hidden
    />
    <span className="min-w-0 leading-tight">{label}</span>
  </>
)

type ExplorerShellProps = {
  children?: ReactNode
}

type TabState = Pick<ExplorerState, "kind" | "domain">

/**
 * Kind → Domain chrome. It sits above the `[[...segments]]` route, whose key
 * changes with every path, so the tabs stay mounted while the panel below is
 * swapped. The selected tab flips on the click (`useOptimistic` inside the
 * navigation transition); only the panel shows a loading state until the
 * route arrives. The current kind and domain come from the router's own
 * segments, so station and line clicks that only push the URL do not
 * re-render the chrome.
 */
export const ExplorerShell = ({ children }: ExplorerShellProps) => {
  const router = useRouter()
  const [segment] = useSelectedLayoutSegments()
  const routed = parseExplorerPath(segment ? segment.split("/") : [])
  const [state, setOptimistic] = useOptimistic<TabState, TabState>(
    { kind: routed.kind, domain: routed.domain },
    (_current, next) => next
  )
  const [, startTransition] = useTransition()
  const pending = state.kind !== routed.kind || state.domain !== routed.domain
  const navigate = (next: TabState & Partial<ExplorerState>) => {
    startTransition(() => {
      setOptimistic({ kind: next.kind, domain: next.domain })
      router.push(
        buildExplorerHref(next, { ...DEFAULT_EXPLORER_STATE, ...state }),
        { scroll: false }
      )
    })
  }

  const domainTiles = domainTilesForKind(state.kind)

  return (
    <div className="space-y-6">
      <div className="space-y-4 [--explorer-radius:calc(var(--radius)*1.8)]">
        <Tabs
          value={state.kind}
          onValueChange={(value) => {
            if (value === "points" || value === "lines") {
              navigate({
                kind: value,
                domain:
                  value === "lines" && state.domain === "cycle"
                    ? "tube-rail"
                    : domainsForKind(value).includes(state.domain)
                      ? state.domain
                      : "tube-rail",
                id: undefined,
                q: undefined,
                view: "list",
              })
            }
          }}
        >
          <TabsList
            aria-label="Explorer kind"
            className="grid h-auto w-full grid-cols-2 gap-3 bg-transparent p-0 group-data-horizontal/tabs:h-auto sm:gap-4"
          >
            <TabsTrigger value="points" className={KIND_TRIGGER_CLASS}>
              <div className="absolute inset-0 size-full overflow-hidden rounded-[inherit]">
                {POINTS_ART}
              </div>
              <div className="absolute bottom-3 left-3 z-10 sm:bottom-4 sm:left-5">
                <span className="text-xl font-extrabold tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)] sm:text-3xl">
                  {kindLabel("points")}
                </span>
              </div>
            </TabsTrigger>

            <TabsTrigger value="lines" className={KIND_TRIGGER_CLASS}>
              <div className="absolute inset-0 size-full overflow-hidden rounded-[inherit]">
                {LINES_ART}
              </div>
              <div className="absolute bottom-3 left-3 z-10 sm:bottom-4 sm:left-5">
                <span className="text-xl font-extrabold tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)] sm:text-3xl">
                  {kindLabel("lines")}
                </span>
              </div>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <Tabs
          value={state.domain}
          onValueChange={(value) => {
            const domain = value as ExplorerDomain
            if (domainsForKind(state.kind).includes(domain)) {
              navigate({
                kind: state.kind,
                domain,
                id: undefined,
                q: undefined,
                view: "list",
              })
            }
          }}
        >
          <TabsList
            aria-label="Explorer domain"
            className={cn(
              DOMAIN_TAB_LIST_CLASS,
              domainTiles.length >= 4 ? "grid-cols-4" : "grid-cols-3"
            )}
          >
            {domainTiles.map((tile) => (
              <TabsTrigger
                key={tile.value}
                value={tile.value}
                className={DOMAIN_TILE_TRIGGER_CLASS}
              >
                <DomainTileLabel roundel={tile.roundel} label={tile.label} />
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {pending ? (
        <ExplorerPanelPending
          onRetry={() => navigate({ kind: state.kind, domain: state.domain })}
        />
      ) : (
        children
      )}
    </div>
  )
}
