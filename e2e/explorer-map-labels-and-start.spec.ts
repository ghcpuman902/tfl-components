import { expect, test, type Page } from "@playwright/test"

/**
 * Explorer maps keep every name clear of every other name (the chosen pier's
 * included), and open where the user is or on central London, not on the first
 * row of a list.
 */

const LABEL_LAYERS = ["explorer-points-label", "explorer-points-label-selected"]

type TestMap = {
  getZoom: () => number
  getCenter: () => { lat: number; lng: number }
  project: (lngLat: [number, number]) => { x: number; y: number }
  getContainer: () => HTMLElement
  jumpTo: (view: { center: [number, number]; zoom: number }) => void
  queryRenderedFeatures: (
    geometry?: unknown,
    options?: { layers: string[] }
  ) => { properties: { id?: string; name?: string } }[]
}

const useMapSeam = async (page: Page) => {
  await page.addInitScript(() => {
    ;(window as unknown as { __tflMapTest: { maps: unknown[] } }).__tflMapTest = {
      maps: [],
    }
  })
}

const waitForMap = async (page: Page) => {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (window as unknown as { __tflMapTest: { maps: TestMap[] } })
              .__tflMapTest.maps.length
        ),
      { timeout: 30_000 }
    )
    .toBeGreaterThan(0)
  // Placement settles after the camera and the tiles do.
  await page.waitForTimeout(4_000)
}

/** Names that are placed on the map at the same pixel as another placed name. */
const overlappingLabels = (page: Page) =>
  page.evaluate((layers) => {
    const map = (window as unknown as { __tflMapTest: { maps: TestMap[] } })
      .__tflMapTest.maps[0]
    if (!map) throw new Error("No live map")
    const frame = map.getContainer().getBoundingClientRect()
    const shown = new Map<string, string>()
    const clashes = new Set<string>()
    const step = 3
    for (let x = 0; x < frame.width; x += step) {
      for (let y = 0; y < frame.height; y += step) {
        const hits = map.queryRenderedFeatures(
          [
            [x, y],
            [x + step, y + step],
          ],
          { layers }
        )
        const ids = new Map<string, string>()
        for (const hit of hits) {
          const id = hit.properties.id ?? hit.properties.name ?? ""
          ids.set(id, hit.properties.name ?? id)
          shown.set(id, hit.properties.name ?? id)
        }
        if (ids.size > 1) clashes.add([...ids.values()].sort().join(" × "))
      }
    }
    return { shown: [...shown.values()], clashes: [...clashes] }
  }, LABEL_LAYERS)

const viewOf = (page: Page) =>
  page.evaluate(() => {
    const map = (window as unknown as { __tflMapTest: { maps: TestMap[] } })
      .__tflMapTest.maps[0]
    if (!map) throw new Error("No live map")
    const centre = map.getCenter()
    return { lat: centre.lat, lon: centre.lng, zoom: map.getZoom() }
  })

for (const width of [390, 1440]) {
  test.describe(`Explorer river map at ${width}px`, () => {
    test.use({ viewport: { width, height: width < 500 ? 844 : 900 } })

    test("no pier name sits on another, and the chosen pier keeps its own", async ({
      page,
    }) => {
      test.setTimeout(120_000)
      await useMapSeam(page)
      await page.goto("/docs/explorer/points/river?view=map")
      await waitForMap(page)
      const { shown, clashes } = await overlappingLabels(page)
      expect(shown.length).toBeGreaterThan(5)
      expect(clashes).toEqual([])
      expect(shown.some((name) => /Pier$/.test(name))).toBe(true)
      // The chosen pier (the first row) is placed too, and not covered.
      expect(
        await page.evaluate(
          () =>
            (
              window as unknown as { __tflMapTest: { maps: TestMap[] } }
            ).__tflMapTest.maps[0]?.queryRenderedFeatures(undefined, {
              layers: ["explorer-points-label-selected"],
            }).length ?? 0
        )
      ).toBeGreaterThan(0)
    })

    test("Westminster, Embankment and London Eye names keep apart", async ({
      page,
    }) => {
      test.setTimeout(120_000)
      await useMapSeam(page)
      await page.goto("/docs/explorer/points/river?view=map")
      await waitForMap(page)
      for (const zoom of [12.5, 13.5, 14.5]) {
        await page.evaluate((z) => {
          const map = (
            window as unknown as { __tflMapTest: { maps: TestMap[] } }
          ).__tflMapTest.maps[0]
          if (!map) throw new Error("No live map")
          map.jumpTo({ center: [-0.1236, 51.5015], zoom: z })
        }, zoom)
        await page.waitForTimeout(4_000)
        const { shown, clashes } = await overlappingLabels(page)
        expect(shown.length).toBeGreaterThan(1)
        expect(clashes, `zoom ${zoom}`).toEqual([])
      }
    })
  })
}

test.describe("Explorer tube and rail map opening view", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("opens on central London, not on the first station in the list", async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await useMapSeam(page)
    await page.goto("/docs/explorer/points/tube-rail?view=map")
    await waitForMap(page)
    const view = await viewOf(page)
    expect(Math.abs(view.lat - 51.51)).toBeLessThan(0.02)
    expect(Math.abs(view.lon - -0.134)).toBeLessThan(0.02)
    expect(view.zoom).toBeGreaterThan(11.5)
    expect(view.zoom).toBeLessThan(13.5)
  })

  test("opens on the saved Board's station", async ({ page }) => {
    test.setTimeout(90_000)
    await useMapSeam(page)
    await page.addInitScript(() => {
      localStorage.setItem(
        "tfl-board-installed.v1",
        JSON.stringify({
          v: 1,
          hash: "stop=940GZZLUBXN",
          savedAt: Date.now(),
        })
      )
    })
    await page.goto("/docs/explorer/points/tube-rail?view=map")
    await waitForMap(page)
    const view = await viewOf(page)
    // Brixton
    expect(Math.abs(view.lat - 51.4627)).toBeLessThan(0.01)
    expect(view.zoom).toBeGreaterThan(14.5)
  })
})

test.describe("Explorer tube and rail map with location already allowed", () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    permissions: ["geolocation"],
    geolocation: { latitude: 51.5465, longitude: -0.1058 },
  })

  test("opens on the nearest station, with no prompt", async ({ page }) => {
    test.setTimeout(90_000)
    await useMapSeam(page)
    await page.goto("/docs/explorer/points/tube-rail?view=map")
    await waitForMap(page)
    const view = await viewOf(page)
    // Within a kilometre of the user (Highbury & Islington), at station zoom.
    expect(Math.abs(view.lat - 51.5465)).toBeLessThan(0.01)
    expect(Math.abs(view.lon - -0.1058)).toBeLessThan(0.015)
    expect(view.zoom).toBeGreaterThan(14.5)
  })
})
