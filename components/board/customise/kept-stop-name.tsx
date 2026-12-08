"use client"

import { useCallback, useRef } from "react"
import { StationName } from "@/components/tfl/station-name"
import { useKeptStopName } from "@/components/board/customise/use-kept-stop-name"
import type { StationLabelFormatResult } from "@/lib/tfl/station-typography"

const paintedText = (result: StationLabelFormatResult) =>
  result.lines.join(" ").replace(/\s+/g, " ").trim()

/**
 * A stop's name fitted the way a search row fits it (abbreviate, then wrap; never
 * cut or shrink), unless another view already painted that stop: then its name.
 * `data-search-painted` is the painted text, without the invisible find helpers.
 */
export const KeptStationName = ({
  ids,
  name,
}: {
  /** The stop's ids (a station's own, hub and member ids). */
  ids: readonly string[]
  name: string
}) => {
  const ref = useRef<HTMLSpanElement>(null)
  const { kept, keep } = useKeptStopName(ids)
  const onFormat = useCallback(
    (result: StationLabelFormatResult) => {
      ref.current?.setAttribute("data-search-painted", paintedText(result))
      if (!kept) keep(name, result)
    },
    [kept, keep, name]
  )
  return (
    <span ref={ref} data-stop-name={ids[0]} className="contents">
      <StationName
        name={name.replace(/\s+/g, " ")}
        layout={kept ? "fixed" : "auto"}
        lines={kept ? [kept.text] : undefined}
        fitBeforePaint
        maxLines={2}
        allowAbbreviation
        allowScaleDown={false}
        nowrap={false}
        onFormat={onFormat}
      />
    </span>
  )
}

/** A stop's name inside running text (a part summary): the name its rows painted, else the whole name. */
export const KeptStopText = ({
  ids,
  name,
}: {
  ids: readonly string[]
  name: string
}) => {
  const text = useKeptStopName(ids).kept?.text ?? name
  return (
    <span data-stop-name={ids[0]} data-search-painted={text}>
      {text}
    </span>
  )
}
