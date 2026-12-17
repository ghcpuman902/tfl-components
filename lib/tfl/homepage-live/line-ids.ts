import { LINE_STATION_SEQUENCES } from "tfl-ts"

/** Modes the homepage draws: Tube, DLR, Elizabeth line, Overground and tram. */
const HOMEPAGE_MODES: ReadonlySet<string> = new Set([
  "tube",
  "dlr",
  "elizabeth-line",
  "overground",
  "tram",
])

/** The lines the homepage was built with; always polled, whatever the bundle holds. */
const BASE_LINE_IDS = [
  "bakerloo",
  "central",
  "circle",
  "district",
  "dlr",
  "elizabeth",
  "hammersmith-city",
  "jubilee",
  "liberty",
  "lioness",
  "metropolitan",
  "mildmay",
  "northern",
  "piccadilly",
  "suffragette",
  "tram",
  "victoria",
  "waterloo-city",
  "weaver",
  "windrush",
]

/**
 * Every line the homepage draws: the base list plus any line of those modes
 * a newer tfl-ts bundle adds, so a new TfL line is polled without a code change.
 */
export const HOMEPAGE_LINE_IDS: readonly string[] = [
  ...BASE_LINE_IDS,
  ...Object.values(LINE_STATION_SEQUENCES)
    .filter((sequence) => HOMEPAGE_MODES.has(sequence.modeName))
    .map((sequence) => sequence.lineId as string)
    .filter((lineId) => !BASE_LINE_IDS.includes(lineId))
    .sort(),
]
