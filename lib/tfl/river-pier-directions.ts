import { LINE_STATION_SEQUENCES } from "tfl-ts"
import { tidyDisplayName } from "@/lib/tfl/display-name"

const directions = new Map<string, Set<string>>()
for (const sequence of Object.values(LINE_STATION_SEQUENCES)) {
  if (sequence.modeName !== "river-bus") continue
  const names = new Map(sequence.stations.map((station) => [station.id, station.name]))
  for (const route of sequence.orderedRoutes) {
    const terminal = route.stationIds.at(-1)
    const name = terminal && names.get(terminal)
    if (!name) continue
    const destination = tidyDisplayName(name).replace(/\s+Pier$/i, "")
    for (const id of route.stationIds.slice(0, -1)) {
      const destinations = directions.get(id) ?? new Set<string>()
      destinations.add(destination)
      directions.set(id, destinations)
    }
  }
}

export const riverPierDirection = (id: string): string | undefined => {
  const destinations = directions.get(id)
  return destinations?.size ? `towards ${[...destinations].join(" or ")}` : undefined
}
