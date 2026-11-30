import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  OPENFREEMAP_SHORT_ATTRIBUTION_HTML,
  withShortBasemapCredit,
} from "@/lib/tfl/geography-credits"

describe("short basemap credit", () => {
  it("keeps all three credits and their links, with OpenStreetMap in full", () => {
    const html = OPENFREEMAP_SHORT_ATTRIBUTION_HTML
    assert.match(html, /href="https:\/\/openfreemap\.org"[^>]*>OpenFreeMap</)
    assert.match(html, /href="https:\/\/www\.openmaptiles\.org\/"[^>]*>&copy; OpenMapTiles</)
    assert.match(
      html,
      /href="https:\/\/www\.openstreetmap\.org\/copyright"[^>]*>&copy; OpenStreetMap</
    )
    assert.doesNotMatch(html, /\bOSM\b/)
  })

  it("sets the short credit on OpenFreeMap tile sources only", () => {
    const style = {
      version: 8,
      sources: {
        openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/backup_planet" },
        ne2_shaded: { type: "raster", tiles: ["https://tiles.openfreemap.org/natural_earth/{z}/{x}/{y}.png"] },
        other: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      },
    }
    const next = withShortBasemapCredit(style)
    assert.equal(
      (next.sources.openmaptiles as { attribution?: string }).attribution,
      OPENFREEMAP_SHORT_ATTRIBUTION_HTML
    )
    assert.equal("attribution" in next.sources.ne2_shaded, false)
    assert.equal("attribution" in next.sources.other, false)
    assert.equal(next.version, 8)
  })
})
