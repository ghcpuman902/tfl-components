/**
 * Station ids TfL now sends that the bundled data spells differently. Each
 * maps to the id the bundled data (`STATION_HUBS`, the stations file) uses.
 * Shared by the hub canonical, the hop graphs, the train tracker and the
 * coordinate maps, so a swapped id resolves the same way everywhere.
 */
export const STATION_ID_ALIASES: Readonly<Record<string, string>> = {
  // Centrale tram stop: Arrivals and Route/Sequence id vs the stations file
  "940GZZCRCEN": "940GZZCRCTR",
  // Windrush New Cross: Route/Sequence now sends the access area
  "9100NWCRELL1": "910GNWCRELL",
}

/** The bundled id for a station id, or the id itself when it has no alias. */
export const resolveStationIdAlias = (id: string): string =>
  STATION_ID_ALIASES[id] ?? id

/** Alias ids that resolve to any of `ids`. */
export const aliasIdsFor = (ids: readonly string[]): string[] => {
  const targets = new Set(ids)
  return Object.entries(STATION_ID_ALIASES)
    .filter(([alias, target]) => targets.has(target) && !targets.has(alias))
    .map(([alias]) => alias)
}
