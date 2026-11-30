import type { FillLayerSpecification } from "maplibre-gl"
import { oklchToHex } from "@/lib/tfl/dark-line-colours"

/**
 * Basemap colours for the OpenFreeMap Positron (light) and Dark styles,
 * written as OKLCH. OKLCH is the source of truth; `basemapFillHex` converts
 * to sRGB hex for MapLibre paint, clipping each channel when a value is
 * outside the sRGB gamut.
 */
export const BASEMAP_FILLS_OKLCH = {
  light: {
    land: "oklch(0.9660 0 0)",
    residential: "oklch(0.9480 0.0053 106.50)",
    water: "oklch(0.8340 0.0740 205.50)",
    park: "oklch(0.8980 0.0640 149.55)",
    wood: "oklch(0.8680 0.0960 140.00)",
    road: "oklch(1 0 0)",
    roadMinor: "oklch(0.8880 0 0)",
    roadCasing: "oklch(0.8510 0 0)",
    building: "oklch(0.9310 0 0)",
    rail: "oklch(0.8020 0 0)",
  },
  dark: {
    land: "oklch(0 0 0)",
    residential: "oklch(0 0 0)",
    water: "oklch(0.2800 0.0503 221.50)",
    park: "oklch(0.1840 0.0721 150.33)",
    wood: "oklch(0.1790 0 0)",
    road: "oklch(0.2230 0.0190 249.00)",
    roadMinor: "oklch(0.2000 0.0210 250.50)",
    roadCasing: "oklch(0.2950 0.0220 247.00)",
    building: "oklch(0.2520 0.0290 258.50)",
    rail: "oklch(0.3520 0.0340 254.50)",
  },
} as const

export type BasemapFillKind = keyof (typeof BASEMAP_FILLS_OKLCH)["light"]

/** `oklch(L C H)` with L as 0–1 or a percentage → sRGB hex. */
export const oklchCssToHex = (oklch: string): string => {
  const m = oklch.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/i)
  if (!m) throw new Error(`Not an oklch() colour: ${oklch}`)
  return oklchToHex({
    L: Number(m[1]) / (m[2] ? 100 : 1),
    C: Number(m[3]),
    H: Number(m[4]),
  })
}

export const basemapFillHex = (dark: boolean, kind: BasemapFillKind): string =>
  oklchCssToHex(BASEMAP_FILLS_OKLCH[dark ? "dark" : "light"][kind])

export const PARK_FILL_LAYER_ID = "tfl-park-fill"

type FillTarget = {
  id: string
  property: "background-color" | "fill-color" | "line-color"
  kind: BasemapFillKind
}

const fill = (id: string, kind: BasemapFillKind): FillTarget => ({
  id,
  property: "fill-color",
  kind,
})
const line = (id: string, kind: BasemapFillKind): FillTarget => ({
  id,
  property: "line-color",
  kind,
})

/** Style layers recoloured in Positron and Dark; layers a style lacks are skipped. */
export const BASEMAP_FILL_LAYERS: readonly FillTarget[] = [
  { id: "background", property: "background-color", kind: "land" },
  fill("road_area_pier", "land"),
  line("road_pier", "land"),
  fill("landuse_residential", "residential"),
  fill("water", "water"),
  fill(PARK_FILL_LAYER_ID, "park"),
  fill("landuse_park", "park"),
  fill("landcover_wood", "wood"),
  line("highway_major_inner", "road"),
  line("highway_motorway_inner", "road"),
  line("highway_motorway_bridge_inner", "road"),
  line("tunnel_motorway_inner", "road"),
  line("highway_minor", "roadMinor"),
  line("highway_path", "roadMinor"),
  line("highway_major_subtle", "roadMinor"),
  line("highway_motorway_subtle", "roadMinor"),
  line("highway_major_casing", "roadCasing"),
  line("highway_motorway_casing", "roadCasing"),
  line("highway_motorway_bridge_casing", "roadCasing"),
  line("tunnel_motorway_casing", "roadCasing"),
  fill("building", "building"),
  line("railway", "rail"),
  line("railway_transit", "rail"),
  line("railway_minor", "rail"),
  line("railway_service", "rail"),
]

/** Style layers hidden in both themes (waterway centre lines). */
export const BASEMAP_HIDDEN_LAYERS: readonly string[] = ["waterway"]

/**
 * Neither style draws city parks: OpenMapTiles puts Hyde Park, St James's
 * Park and the like in `landcover` as class `grass`, subclass `park` (the
 * `park` source layer only holds protected and heritage areas). Draw those
 * beneath the water so lakes stay on top.
 */
export const parkFillLayer = (color: string): FillLayerSpecification => ({
  id: PARK_FILL_LAYER_ID,
  type: "fill",
  source: "openmaptiles",
  "source-layer": "landcover",
  filter: [
    "all",
    ["match", ["geometry-type"], ["MultiPolygon", "Polygon"], true, false],
    ["==", ["get", "subclass"], "park"],
  ],
  paint: { "fill-color": color },
})

type PaintableMap = {
  getLayer: (id: string) => unknown
  getSource: (id: string) => unknown
  addLayer: (layer: FillLayerSpecification, beforeId?: string) => unknown
  setPaintProperty: (id: string, property: string, value: string) => void
  setLayoutProperty: (id: string, property: string, value: string) => void
}

/** Recolour the basemap and hide waterway lines after the style loads. */
export const applyBasemapFills = (map: PaintableMap, dark: boolean): void => {
  if (!map.getLayer(PARK_FILL_LAYER_ID) && map.getSource("openmaptiles")) {
    map.addLayer(
      parkFillLayer(basemapFillHex(dark, "park")),
      map.getLayer("water") ? "water" : undefined
    )
  }
  for (const layer of BASEMAP_FILL_LAYERS) {
    if (!map.getLayer(layer.id)) continue
    map.setPaintProperty(
      layer.id,
      layer.property,
      basemapFillHex(dark, layer.kind)
    )
  }
  for (const id of BASEMAP_HIDDEN_LAYERS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none")
  }
}
