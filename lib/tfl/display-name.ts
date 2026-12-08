/**
 * Display only: TfL data sometimes carries a space before punctuation
 * ("Tower Gardens , Tower"). Ids and search matching keep the raw name.
 */
export const tidyDisplayName = (name: string) => name
  .replace(/\s+(?=[,.;:!?])/g, "")
  .replace(/\s{2,}/g, " ")
  .trim()

/**
 * A stop's "towards" text for display: TfL capitalises the joining word
 * ("Baker Street Or Great Portland Street"); a standalone " Or " between
 * words reads "or". Names that start with Or ("Orpington", "Oran") stay.
 */
export const tidyTowards = (towards: string) =>
  tidyDisplayName(towards).replace(/(\S) Or (?=\S)/g, "$1 or ")

/** Arrivals with display `towards` text; rows that need no change keep their identity. */
export const withTidyTowards = <T extends { towards?: string }>(
  arrivals: readonly T[]
): T[] =>
  arrivals.map((arrival) => {
    if (!arrival.towards) return arrival
    const towards = tidyTowards(arrival.towards)
    return towards === arrival.towards ? arrival : { ...arrival, towards }
  })

/** "towards …" for a stop's direction line, or undefined when TfL gives none. */
export const towardsText = (towards: string | null | undefined) => {
  const text = towards ? tidyTowards(towards) : ""
  return text ? `towards ${text}` : undefined
}

/** Canonical stop name; the fitted station label supplies abbreviations when needed. */
export const busStopDisplayName = (name: string) =>
  tidyDisplayName(name).replace(/\bStn\b/gi, "Station")

/** The same items with tidied names, for display; ids and other fields are untouched. */
export const withTidyNames = <T extends { name: string }>(items: readonly T[]): T[] =>
  items.map((item) => {
    const name = tidyDisplayName(item.name)
    return name === item.name ? item : { ...item, name }
  })

/** The mode word TfL puts before "Station" ("Tower Hill Underground Station"). */
const STATION_SUFFIX =
  /\s+(?:(?:London\s+)?Underground|DLR|(?:London\s+)?Overground|Elizabeth\s+line|Tram|Tramlink|Rail)\s+Station$/i

/**
 * A station's short name for a map label: "Tower Hill", not "Tower Hill Underground Station".
 * Never empties the name ("Station Road" stays), and other places are left as they are.
 */
export const shortStationName = (name: string) => {
  const tidy = tidyDisplayName(name)
  const short = tidy.replace(STATION_SUFFIX, "").trim()
  return short.length > 0 ? short : tidy
}
