"use client"

import { useMemo } from "react"
import { PointInspectorDeferred } from "@/components/explorer/entity-inspector/point-inspector"
import { RiverPointFinder } from "@/components/explorer/river-point-finder"
import { ExplorerSplit } from "@/components/explorer/explorer-split"
import {
  pushExplorerHref,
  useExplorerChromeState,
} from "@/components/explorer/use-explorer-chrome"
import { useOptimisticPoint } from "@/components/explorer/use-optimistic-selection"
import { getExplorerArrivalsPromise } from "@/components/explorer/tube-rail-detail-cache"
import type { ExplorerPoint } from "@/lib/tfl/explorer-point-normalise"
import {
  buildExplorerHref,
  type ExplorerState,
} from "@/lib/tfl/explorer-url-state"
import type { ExplorerRiverPoint } from "@/lib/tfl/explorer/common"
import {
  firstOrMatchingPoint,
  type ExplorerCachedArrivals,
} from "@/lib/tfl/explorer/selection"

const toPoint = (pier: ExplorerRiverPoint): ExplorerPoint => ({
  id: pier.id,
  name: pier.name,
  kind: "stopPoint",
  lat: pier.lat,
  lon: pier.lon,
  modes: ["river-bus"],
  lineIds: pier.lines,
})

type PointsRiverFindProps = {
  state: ExplorerState
  piers: readonly ExplorerRiverPoint[]
  cachedArrivalsPromise?: Promise<ExplorerCachedArrivals | null>
}

export const PointsRiverFind = ({
  state: pathState,
  piers,
  cachedArrivalsPromise,
}: PointsRiverFindProps) => {
  const state = useExplorerChromeState(pathState)
  const initialPoints = useMemo(() => piers.map(toPoint), [piers])
  const { selected, handleSelectPoint } = useOptimisticPoint(
    initialPoints,
    state,
    firstOrMatchingPoint
  )
  const initialId = firstOrMatchingPoint(initialPoints, pathState.id)?.id
  const arrivalsPromise =
    (selected?.id === initialId ? cachedArrivalsPromise : undefined) ??
    (selected ? getExplorerArrivalsPromise("river", selected.id) : undefined)

  return (
    <ExplorerSplit
      lead={
        <RiverPointFinder
          selectedId={selected?.id ?? state.id}
          chosenId={state.id}
          view={state.view}
          onViewChange={(view) =>
            pushExplorerHref(buildExplorerHref({ view }, state))
          }
          initialQuery={state.q}
          initialPoints={initialPoints}
          onSelect={handleSelectPoint}
        />
      }
      inspector={
        selected ? (
          <PointInspectorDeferred
            point={selected}
            cachedArrivalsPromise={arrivalsPromise}
          />
        ) : null
      }
    />
  )
}
