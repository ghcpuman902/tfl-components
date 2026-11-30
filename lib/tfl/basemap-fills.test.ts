import assert from "node:assert/strict"
import { test } from "node:test"
import type { FillLayerSpecification } from "maplibre-gl"

import { hexToOklch } from "@/lib/tfl/dark-line-colours"
import {
  applyBasemapFills,
  basemapFillHex,
  oklchCssToHex,
} from "@/lib/tfl/basemap-fills"

test("basemap colours convert from OKLCH to the expected hex", () => {
  const light = {
    land: "#F4F4F4",
    residential: "#EEEEEA",
    water: "#8DD7E0",
    park: "#C0EAC7",
    wood: "#B2E4A7",
    road: "#FFFFFF",
    roadMinor: "#DADADA",
    roadCasing: "#CECECE",
    building: "#E8E8E8",
    rail: "#BEBEBE",
  } as const
  const dark = {
    land: "#000000",
    residential: "#000000",
    water: "#022E3A",
    // Outside sRGB: each channel is clipped.
    park: "#001A01",
    wood: "#111111",
    road: "#141C24",
    roadMinor: "#0F171F",
    roadCasing: "#242E37",
    building: "#1A2230",
    rail: "#2F3C4D",
  } as const
  for (const [kind, hex] of Object.entries(light)) {
    assert.equal(basemapFillHex(false, kind as keyof typeof light), hex, kind)
  }
  for (const [kind, hex] of Object.entries(dark)) {
    assert.equal(basemapFillHex(true, kind as keyof typeof dark), hex, kind)
  }
})

test("dark water is inside sRGB, so its hex keeps the stored lightness and hue", () => {
  const back = hexToOklch(basemapFillHex(true, "water"))
  assert.ok(Math.abs(back.L - 0.28) < 0.002, `L ${back.L}`)
  assert.ok(Math.abs(back.H - 221.5) < 2, `H ${back.H}`)
})

test("oklchCssToHex reads 0–1 and percentage lightness, and rejects other input", () => {
  assert.equal(oklchCssToHex("oklch(61.67% 0.1632 238.24)"), "#008FDB")
  assert.equal(oklchCssToHex("oklch(0.6167 0.1632 238.24)"), "#008FDB")
  assert.throws(() => oklchCssToHex("#72DEE4"))
})

const fakeMap = (layers: string[]) => {
  const log: string[] = []
  const ids = new Set(layers)
  return {
    log,
    getLayer: (id: string) => (ids.has(id) ? {} : undefined),
    getSource: (id: string) => (id === "openmaptiles" ? {} : undefined),
    addLayer: (layer: FillLayerSpecification, before?: string) => {
      ids.add(layer.id)
      log.push(
        `add ${layer.id} ${String(layer.paint?.["fill-color"])} before ${before}`
      )
    },
    setPaintProperty: (id: string, prop: string, value: string) => {
      log.push(`${id} ${prop} ${value}`)
    },
    setLayoutProperty: (id: string, prop: string, value: string) => {
      log.push(`${id} ${prop} ${value}`)
    },
  }
}

test("adds the park fill beneath the water, paints existing layers and hides waterways", () => {
  const map = fakeMap(["background", "water", "waterway", "building"])
  applyBasemapFills(map, true)
  assert.deepEqual(map.log, [
    "add tfl-park-fill #001A01 before water",
    "background background-color #000000",
    "water fill-color #022E3A",
    "tfl-park-fill fill-color #001A01",
    "building fill-color #1A2230",
    "waterway visibility none",
  ])
})

test("a second call repaints the park fill instead of adding it twice", () => {
  const map = fakeMap(["water"])
  applyBasemapFills(map, false)
  applyBasemapFills(map, false)
  assert.equal(map.log.filter((l) => l.startsWith("add ")).length, 1)
  assert.ok(map.log.includes("tfl-park-fill fill-color #C0EAC7"))
})
