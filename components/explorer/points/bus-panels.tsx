"use client"

import { useMemo } from "react"
import { PointInspectorDeferred } from "@/components/explorer/entity-inspector/point-inspector"
import { BusPointFinder } from "@/components/explorer/bus-point-finder"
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
import type { ExplorerBusPoint } from "@/lib/tfl/explorer/common"
import {
  pointMatchesId,
  type ExplorerCachedArrivals,
} from "@/lib/tfl/explorer/selection"

const toPoint = (stop: ExplorerBusPoint): ExplorerPoint => ({
  id: stop.id,
  name: stop.name,
  kind: "stopPoint",
  lat: stop.lat,
  lon: stop.lon,
  modes: ["bus"],
  lineIds: stop.lines,
  stopLetter: stop.stopLetter,
  smsCode: stop.smsCode,
  towards: stop.towards,
  distanceMeters: stop.distance,
  compassPoint: stop.compassPoint,
  compassBearingDegrees: stop.compassBearingDegrees,
  additionalProperties: stop.additionalProperties,
})

type PointsBusFindProps = {
  state: ExplorerState
  stops: readonly ExplorerBusPoint[]
  cachedArrivalsPromise?: Promise<ExplorerCachedArrivals | null>
}

export const PointsBusFind = ({
  state: pathState,
  stops,
  cachedArrivalsPromise,
}: PointsBusFindProps) => {
  const state = useExplorerChromeState(pathState)
  const initialPoints = useMemo(() => stops.map(toPoint), [stops])
  const { selected, handleSelectPoint } = useOptimisticPoint(
    initialPoints,
    state
  )
  const selectedInSeed =
    selected != null &&
    initialPoints.some((point) => pointMatchesId(point, selected.id))
  const initialId = initialPoints.find((point) =>
    pointMatchesId(point, pathState.id ?? initialPoints[0]?.id ?? "")
  )?.id
  const arrivalsPromise =
    selectedInSeed && selected
      ? ((selected.id === initialId ? cachedArrivalsPromise : undefined) ??
        getExplorerArrivalsPromise("bus", selected.id))
      : undefined

  return (
    <ExplorerSplit
      lead={
        <BusPointFinder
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
            detailsPending={!selectedInSeed}
          />
        ) : null
      }
    />
  )
}
