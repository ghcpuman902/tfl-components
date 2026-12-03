/**
 * Display only: TfL data sometimes carries a space before punctuation
 * ("Tower Gardens , Tower"). Ids and search matching keep the raw name.
 */
/** TfL cuts stop names at this many characters ("Oxford Circus Station  / Great Titchfiel"). */
const TFL_NAME_CAP = 40

export const tidyDisplayName = (name: string) => {
  // A name at TfL's cap whose last part follows a slash was cut mid-word:
  // show the whole part before the slash rather than a clipped word.
  const cut =
    name.length === TFL_NAME_CAP && name.includes("/")
      ? name.slice(0, name.lastIndexOf("/"))
      : name
  return cut
    .replace(/\s+(?=[,.;:!?])/g, "")
    .replace(/\s{2,}/g, " ")
    .trim()
}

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
