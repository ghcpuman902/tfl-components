"use client"

import { useMemo } from "react"
import { PointInspectorDeferred } from "@/components/explorer/entity-inspector/point-inspector"
import { ExplorerSplit } from "@/components/explorer/explorer-split"
import { TubeRailPointFinder } from "@/components/explorer/tube-rail-point-finder"
import {
  pushExplorerHref,
  useExplorerChromeState,
} from "@/components/explorer/use-explorer-chrome"
import { getExplorerArrivalsPromise } from "@/components/explorer/tube-rail-detail-cache"
import { useOptimisticPoint } from "@/components/explorer/use-optimistic-selection"
import { normaliseRailPoint } from "@/lib/tfl/explorer-point-normalise"
import {
  buildExplorerHref,
  type ExplorerState,
} from "@/lib/tfl/explorer-url-state"
import {
  firstOrMatchingPoint,
  type ExplorerCachedArrivals,
} from "@/lib/tfl/explorer/selection"
import type { ExplorerTubeRailPoint } from "@/lib/tfl/explorer/common"

type PointsTubeRailFindProps = {
  state: ExplorerState
  stations: readonly ExplorerTubeRailPoint[]
  cachedArrivalsPromise?: Promise<ExplorerCachedArrivals | null>
}

export const PointsTubeRailFind = ({
  state: pathState,
  stations,
  cachedArrivalsPromise,
}: PointsTubeRailFindProps) => {
  const state = useExplorerChromeState(pathState)
  const initialPoints = useMemo(
    () => stations.map(normaliseRailPoint),
    [stations]
  )
  const { selected, handleSelectPoint } = useOptimisticPoint(
    initialPoints,
    state,
    firstOrMatchingPoint
  )

  const initialId = firstOrMatchingPoint(initialPoints, pathState.id)?.id
  const initialPromise =
    selected?.id === initialId ? cachedArrivalsPromise : undefined
  const arrivalsPromise =
    initialPromise ??
    (selected
      ? getExplorerArrivalsPromise("tube-rail", selected.id)
      : undefined)

  return (
    <ExplorerSplit
      lead={
        <TubeRailPointFinder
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
            detailsPending={false}
          />
        ) : null
      }
    />
  )
}
