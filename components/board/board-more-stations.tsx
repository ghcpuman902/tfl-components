"use client"

import { railRoundelPreset } from "@/lib/tfl/roundel-presets"
import { useMemo } from "react"
import { normalizeLineId } from "tfl-ts"
import { RailArrivalsBoard } from "@/components/tfl/arrivals/rail-arrivals-board"
import { useDualPathArrivals } from "@/hooks/use-dual-path-arrivals"
import { resolveArrivalsProps } from "@/lib/tfl/board-config-resolve"
import {
  arrivalsLineEmptyCopy,
  resolveArrivalsEmptyKind,
} from "@/lib/tfl/arrivals-empty"
import {
  lookupBoardArrivalsStopIds,
  type BoardArrivalsStopIdsIndex,
} from "@/lib/tfl/board-arrivals-stop-ids"
import {
  lookupBoardStationLineGroups,
  lookupBoardStationLines,
  lookupSharedTrackFamilies,
  lookupSharedTrackLineIds,
  type BoardStationLinesIndex,
} from "@/lib/tfl/board-station-lines"
import {
  lookupBoardStationName,
  type BoardStationNamesIndex,
} from "@/lib/tfl/board-station-names"
import type { BoardConfig } from "@/lib/tfl/board-url-state"

type RailBoardProps = React.ComponentProps<typeof RailArrivalsBoard>

/**
 * One more Trains section for a station after the first (`a.more`): its own
 * arrivals poll, the board's one line list and order, the first section's look.
 */
export const BoardMoreStation = ({
  stopId,
  config,
  enabled,
  appKey,
  stationLines,
  stationNames,
  arrivalsStopIds,
  look,
}: {
  stopId: string
  config: BoardConfig
  enabled: boolean
  appKey: string | null
  stationLines: BoardStationLinesIndex
  stationNames: BoardStationNamesIndex
  arrivalsStopIds: BoardArrivalsStopIdsIndex
  /** Shared with the first section so every station reads the same. */
  look: Pick<
    RailBoardProps,
    | "lineStatus"
    | "behaviour"
    | "pinFirst"
    | "startDelayMs"
    | "classNames"
    | "pageSize"
    | "pageSizeByLine"
  >
}) => {
  const pollStopIds = useMemo(
    () => lookupBoardArrivalsStopIds(arrivalsStopIds, stopId),
    [arrivalsStopIds, stopId]
  )
  const arrivals = useDualPathArrivals({
    stopPointId: enabled ? stopId : "",
    stopPointIds: enabled ? pollStopIds : [],
    appKeyOverride: enabled ? appKey : null,
    sharedTrackLineIds: enabled ? lookupSharedTrackLineIds(stopId) : undefined,
    sharedTrackFamilies: enabled ? lookupSharedTrackFamilies(stopId) : undefined,
    siteScope: "board",
  })
  const servingLines = useMemo(
    () => lookupBoardStationLines(stationLines, stopId),
    [stationLines, stopId]
  )
  const lineGroups = useMemo(() => lookupBoardStationLineGroups(stopId), [stopId])
  const rows = arrivals.loadedData
  const dataLineIds = useMemo(
    () => [...new Set(rows.map((row) => row.lineId).filter(Boolean) as string[])],
    [rows]
  )
  const props = useMemo(
    () => resolveArrivalsProps(config, servingLines, dataLineIds, lineGroups),
    [config, servingLines, dataLineIds, lineGroups]
  )
  const data = useMemo(() => {
    if (!config.arrivals.lineOrder?.length) return rows
    const keep = new Set(
      (props.lines ?? []).map((line) => normalizeLineId(line.lineId))
    )
    for (const id of props.lineOrder ?? []) keep.add(normalizeLineId(id))
    return rows.filter((row) => keep.has(normalizeLineId(row.lineId ?? "")))
  }, [rows, props.lines, props.lineOrder, config.arrivals.lineOrder])
  const empty =
    arrivals.fetchedAt && !arrivals.fetchError
      ? (resolveArrivalsEmptyKind({
          rowCount: data.length,
          hasError: false,
          domain: "rail",
          nowMs: arrivals.fetchedAt,
          lineIds: servingLines?.map((line) => line.lineId),
          lineStatus: look.lineStatus,
          stopPointId: stopId,
        }) ?? { kind: "empty" as const })
      : { kind: "empty" as const }
  return (
    <RailArrivalsBoard
      roundel={railRoundelPreset((servingLines ?? []).map((line) => line.modeName))}
      stopName={lookupBoardStationName(stationNames, stopId) || undefined}
      stopPointId={stopId}
      headingLevel={2}
      data={data}
      now={arrivals.fetchedAt ?? undefined}
      lines={props.lines}
      lineGroups={lineGroups}
      lineOrder={props.lineOrder}
      loading={arrivals.loading}
      error={enabled ? arrivals.fetchError : null}
      onRetry={arrivals.refresh}
      emptyKind={empty.kind}
      emptyMessage={arrivalsLineEmptyCopy(empty)}
      {...look}
    />
  )
}
