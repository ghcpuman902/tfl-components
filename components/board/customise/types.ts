import type { CustomiseEventLogger } from "@/lib/analytics/customise-events"
import type { RailArrivalsLine } from "@/lib/tfl/arrivals-prepare"
import type { BoardPanelKind } from "@/lib/tfl/board-panels"
import type {
  BoardCustomiseLayout,
  BoardPanelColumn,
} from "@/lib/tfl/board-setup-state"
import type { BoardStationLineGroup } from "@/lib/tfl/board-station-lines"
import type { BoardStationSearchItem } from "@/lib/tfl/board-station-names"
import type { StopRoutes } from "@/lib/tfl/customise-selection"
import type { ExplorerTubeRailPoint } from "@/lib/tfl/explorer/common"

/** Nearby stop for a panel: found, still looking, or none near this station. */
export type PanelTarget = "ready" | "loading" | "none"

/** Everything the Customise editor reads and does; built once by the builder. */
export type CustomiseController = {
  variant: "r"
  /** The saved Board (local storage or a link) has been read; until then no "nothing chosen" line. */
  loaded: boolean
  log: CustomiseEventLogger
  /** Board link and its absolute URL (the share card's href). */
  href: string
  stations: readonly BoardStationSearchItem[]
  stopId: string | null
  /** The station the Board shows: `stopId`, else the demo station it falls back to; null for network status. */
  boardStopId: string | null
  stationName: string
  stationContext: string
  servingLines: readonly RailArrivalsLine[]
  lineGroups: readonly BoardStationLineGroup[] | undefined
  railLines: readonly string[]
  pickStation: (stopId: string) => void
  pickStations: (stopIds: readonly string[]) => void
  /** Stations after the first (`a.more`), in board order. */
  moreStopIds: readonly string[]
  /** Several stations: add one, or remove one (the next becomes first). */
  toggleStation: (stopId: string) => void
  /** Several stations in a new order (the first is `stop`). */
  placeStation: (stopId: string, index: number) => void
  layout: BoardCustomiseLayout
  panelTarget: (kind: BoardPanelKind) => PanelTarget
  setPanelOn: (kind: BoardPanelKind, on: boolean) => void
  toggleSolo: (kind: BoardPanelKind) => void
  setPanelColumn: (kind: BoardPanelKind, column: BoardPanelColumn) => void
  placePanel: (kind: BoardPanelKind, index: number) => void
  /** R: move a part within the one "On the board" list (see placeOnBoard). */
  placeOnBoard: (kind: BoardPanelKind, index: number) => void
  /** R: the part whose editor page is open, or null for the list. */
  editing: BoardPanelKind | null
  openEditor: (kind: BoardPanelKind | null) => void
  /** The bus editor's "Add a bus stop" search is open; back closes it first. */
  busAdding: boolean
  setBusAdding: (adding: boolean) => void
  /** Bus stop ids on the board (`b.stop`), in order. */
  busStops: readonly string[]
  /** True once the user chose the stops; false while they are the nearest. */
  busStopsCustom: boolean
  setBusStops: (ids: readonly string[]) => void
  /** Adds the stop at the end, or takes it off; its routes come back with it. */
  toggleBusStop: (id: string) => void
  /** Back to the nearest stops to the default place. */
  resetBusStops: () => void
  /** Routes shown at each stop (`b.sr`); no entry shows every route. */
  busStopRoutes: StopRoutes
  setBusStopRoutes: (
    stopId: string,
    routes: readonly string[] | undefined
  ) => void
  /** River pier on the board (`r.stop`), or none until a pier is picked. */
  riverStopId: string | null
  setRiverStop: (id: string | null) => void
  /** Piers on the board (`r.stop`), in selection order. */
  riverStops: readonly string[]
  setRiverStops: (ids: readonly string[]) => void
  /** Adds the pier at the end (and River boats to the board), or takes it off. */
  toggleRiverStop: (id: string) => void
  /** Dock ids on the board (`c.docks`), in order. */
  cycleDocks: readonly string[]
  /** True once the user chose the docks; false while they are the nearest. */
  cycleDocksCustom: boolean
  setCycleDocks: (ids: readonly string[]) => void
  /** Adds the dock at the end (and Cycle hire to the board), or takes it off. */
  toggleCycleDock: (id: string) => void
  /** The editors' search (the homepage's): stations, their hubs, and where the board's station is. */
  search: {
    stations: readonly ExplorerTubeRailPoint[]
    hubStationIds: Readonly<Record<string, string>>
    near: { lat: number; lon: number } | undefined
  }
  setPanelHeight: (kind: BoardPanelKind, height: number) => void
  setRailLines: (lineIds: readonly string[]) => void
  /** Line status in the order shown: By station, the Trains stations' lines first; By line, the user's. */
  statusLines: readonly string[]
  /** By station: the lines at the board's Trains stations, shown first. */
  statusStationLines: readonly string[]
  /** How the status order changed; drag / move-to-top count as a reorder. Makes the list By line. */
  setStatusLines: (
    lineIds: readonly string[],
    how: "drag" | "top" | "add" | "remove"
  ) => void
  /** By station (no `s.lines`) rather than By line (the user's own list). */
  statusByStation: boolean
  /** By station drops the user's list; By line starts from the lines shown now. */
  setStatusByStation: (byStation: boolean) => void
  statusOnlyThese: boolean
  setStatusOnlyThese: (value: boolean) => void
  unattended: boolean
  setUnattended: (value: boolean) => void
  glance: boolean
  setGlance: (value: boolean) => void
  done: () => void
}
