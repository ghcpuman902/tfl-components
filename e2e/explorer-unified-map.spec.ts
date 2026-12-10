import { expect, test, type Page } from "@playwright/test"

/**
 * Explorer's bus map behaves like the landing search and Customise: every stop
 * is a dot from the bundled index when zoomed out, letter pins near in, arrows
 * from zoom 16 and square route chips from zoom 17. No key, no radius circle.
 */

const MAP = ".maplibregl-map"

const openBusMap = async (page: Page) => {
  await page.goto("/docs/explorer/points/bus?view=map")
  await expect(page.locator(`${MAP} [data-point-id]`).first()).toBeAttached({
    timeout: 30_000,
  })
  // The opening camera (zoom 15) has settled.
  await expect(page.locator(MAP)).toHaveAttribute("data-bus-tier", "pin")
}

const zoomBy = async (page: Page, steps: number) => {
  const button = page.locator(
    steps > 0 ? ".maplibregl-ctrl-zoom-in" : ".maplibregl-ctrl-zoom-out"
  )
  for (let step = 0; step < Math.abs(steps); step++) {
    await button.click()
    await page.waitForTimeout(400)
  }
}

/** Drags the map by (dx, dy) px from its centre. */
const panBy = async (page: Page, dx: number, dy: number) => {
  const box = (await page.locator(`${MAP} canvas`).boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(800)
}

/** Centres of the bus pins drawn now, in page pixels. */
const visiblePinCentres = (page: Page) =>
  page.locator(`${MAP} [data-point-id]`).evaluateAll((pins) =>
    pins
      .filter((pin) => {
        const marker = pin.closest(".maplibregl-marker") as HTMLElement | null
        return (marker ?? pin).style.display !== "none" && pin.isConnected
      })
      .map((pin) => {
        const box = pin.getBoundingClientRect()
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      })
  )

/** Chip rows drawn now: which tier, how many chips, and whether each sits wholly inside the map. */
const shownChipRows = (page: Page) =>
  page.locator(MAP).evaluate((map) => {
    const frame = map.getBoundingClientRect()
    return [...map.querySelectorAll<HTMLElement>("[data-bus-chips]")]
      .filter((row) => getComputedStyle(row).display !== "none")
      .map((row) => {
        const box = row.getBoundingClientRect()
        return {
          kind: row.dataset.busChips,
          chips: row.children.length,
          text: row.textContent,
          radius: row.firstElementChild
            ? getComputedStyle(row.firstElementChild).borderRadius
            : "",
          inside:
            box.left >= frame.left &&
            box.right <= frame.right &&
            box.top >= frame.top &&
            box.bottom <= frame.bottom,
        }
      })
  })

test.describe("Explorer bus map", () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test("zoomed out, stops are dots and the listed pins never pile up", async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await openBusMap(page)
    await zoomBy(page, -3)
    await expect
      .poll(async () => (await visiblePinCentres(page)).length, {
        timeout: 15_000,
      })
      .toBeLessThan(12)
    const pins = await visiblePinCentres(page)
    for (const [index, a] of pins.entries())
      for (const b of pins.slice(index + 1))
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(10)
  })

  test("arrows from zoom 16, chips not before zoom 17", async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await openBusMap(page)
    const arrows = page.locator(`${MAP} [data-bus-arrow]`)
    await expect(arrows.first()).toBeAttached()
    await expect(arrows.first()).toBeHidden()

    await zoomBy(page, 1)
    await expect(page.locator(MAP)).toHaveAttribute("data-bus-tier", "arrow")
    await expect(arrows.first()).toBeVisible()
    await expect(page.locator(`${MAP} [data-bus-chips]`).first()).toBeHidden()
    // About 60% of the first arrow: the tip stays within about 21 px of the pin centre.
    const reach = await arrows.first().evaluate((svg) => {
      const pin = svg.closest("[data-point-id]")!.getBoundingClientRect()
      const box = svg.querySelector("g")!.getBoundingClientRect()
      const cx = pin.x + pin.width / 2
      const cy = pin.y + pin.height / 2
      return Math.max(
        Math.abs(box.left - cx),
        Math.abs(box.right - cx),
        Math.abs(box.top - cy),
        Math.abs(box.bottom - cy)
      )
    })
    expect(reach).toBeLessThanOrEqual(24)

    await zoomBy(page, 1)
    await expect(page.locator(MAP)).toHaveAttribute("data-bus-tier", "chips")
  })

  test.describe("chip rows at 1440", () => {
    test.use({ viewport: { width: 1440, height: 900 } })

    test("2 chips and a count at zoom 17, 3 from zoom 18, never past the map edge", async ({
      page,
    }) => {
      test.setTimeout(120_000)
      await openBusMap(page)
      for (const [steps, tier, kind, most] of [
        [2, "chips", "2", 3],
        [1, "chips-wide", "3", 4],
      ] as const) {
        await zoomBy(page, steps)
        await expect(page.locator(MAP)).toHaveAttribute("data-bus-tier", tier)
        await expect
          .poll(() => shownChipRows(page), { timeout: 15_000 })
          .not.toEqual([])
        const rows = await shownChipRows(page)
        for (const row of rows) {
          expect(row.kind).toBe(kind)
          expect(row.chips).toBeLessThanOrEqual(most)
          expect(row.radius).toBe("0px")
          expect(row.inside, `row ${row.text} stays inside the map`).toBe(true)
        }
      }
    })
  })

  test("stops in view load with no key and no TfL call", async ({ page }) => {
    test.setTimeout(120_000)
    const tflCalls: string[] = []
    page.on("request", (request) => {
      if (request.url().includes("api.tfl.gov.uk")) tflCalls.push(request.url())
    })
    await openBusMap(page)
    const listed = await page.locator(`${MAP} [data-point-id]`).count()
    // Pan well away from the listed stops, then zoom to the pin tier.
    const map = page.locator(`${MAP} canvas`)
    const box = (await map.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + 20, box.y + 20, { steps: 8 })
    await page.mouse.up()
    await zoomBy(page, 1)
    await expect
      .poll(() => page.locator(`${MAP} [data-point-id]`).count(), {
        timeout: 15_000,
      })
      .toBeGreaterThan(listed)
    await expect(page.getByText("TfL API key", { exact: false })).toHaveCount(0)
    expect(tflCalls).toEqual([])
  })

  test("the radius circle is off, and the API pill shows only after the map moves", async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await openBusMap(page)
    const map = page.locator(MAP)
    const pill = page.locator("[data-search-here-pill]")
    await page.waitForTimeout(1_500)
    await expect(pill).toHaveCount(0)
    await expect(map).not.toHaveAttribute("data-search-circle", /.*/)
    // A pan: the familiar "search this area" pill appears at the top centre.
    await panBy(page, -160, -60)
    await expect(pill).toHaveAttribute("data-search-here-pill", "ready")
    await expect(pill).toHaveText("Search the API here")
    const box = (await pill.boundingBox())!
    const frame = (await map.boundingBox())!
    expect(Math.abs(box.x + box.width / 2 - (frame.x + frame.width / 2))).toBeLessThan(2)
    expect(box.y - frame.y).toBeLessThan(24)
    await expect(map).not.toHaveAttribute("data-search-circle", /.*/)
    // Run it (no key here: the key prompt is the answer), and it goes until the map moves.
    await pill.click()
    await expect(pill).toHaveCount(0, { timeout: 20_000 })
    await page.waitForTimeout(1_000)
    await expect(pill).toHaveCount(0)
    const keyPrompt = page.getByRole("dialog")
    if (await keyPrompt.count()) await page.keyboard.press("Escape")
    await expect(keyPrompt).toHaveCount(0)
    await zoomBy(page, -1)
    await expect(pill).toHaveAttribute("data-search-here-pill", "ready")
  })
})

test.describe("Explorer cycle hire map", () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test("docks load for each view, with no TfL call from the page", async ({
    page,
  }) => {
    test.setTimeout(120_000)
    const tflCalls: string[] = []
    page.on("request", (request) => {
      if (request.url().includes("api.tfl.gov.uk")) tflCalls.push(request.url())
    })
    await page.goto("/docs/explorer/points/cycle?view=map")
    const docks = page.locator(`${MAP} .maplibregl-marker button[aria-label]`)
    await expect(docks.first()).toBeAttached({ timeout: 30_000 })
    const names = () =>
      docks.evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute("aria-label") ?? "")
      )
    await page.waitForTimeout(2_000)
    const before = new Set(await names())
    await panBy(page, -170, -110)
    await panBy(page, -170, -110)
    await expect
      .poll(async () => (await names()).filter((name) => !before.has(name)).length, {
        timeout: 20_000,
      })
      .toBeGreaterThan(0)
    expect(tflCalls).toEqual([])
  })
})

test.describe("Explorer bus map: the pill when the search fails", () => {
  test.use({ viewport: { width: 390, height: 844 } })

  // A key in the browser, so the pill runs the search instead of asking for one.
  const withKey = async (page: Page) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "tfl-user-api-key.v1",
        JSON.stringify({
          v: 1,
          appKey: "a".repeat(32),
          persist: "local",
          savedAt: Date.now(),
        })
      )
    })
  }

  test("shows a failed state, and a retry works again", async ({ page }) => {
    test.setTimeout(120_000)
    await withKey(page)
    await page.route(/api\.tfl\.gov\.uk/, (route) => route.abort("failed"))
    await openBusMap(page)
    const pill = page.locator("[data-search-here-pill]")
    await panBy(page, -160, -60)
    await expect(pill).toHaveAttribute("data-search-here-pill", "ready")
    await pill.click()
    await expect(pill).toHaveAttribute("data-search-here-pill", "failed", {
      timeout: 30_000,
    })
    await expect(pill).toHaveText("Search failed. Try again")
    // It stays until the user tries again.
    await pill.click()
    await expect(pill).toHaveAttribute("data-search-here-pill", /loading|failed/)
  })

  test("shows a timed-out state when the request never answers", async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await withKey(page)
    // Held back: no answer, no failure.
    await page.route(/api\.tfl\.gov\.uk/, () => new Promise(() => {}))
    await openBusMap(page)
    const pill = page.locator("[data-search-here-pill]")
    await panBy(page, -160, -60)
    await expect(pill).toHaveAttribute("data-search-here-pill", "ready")
    await pill.click()
    await expect(pill).toHaveAttribute("data-search-here-pill", "loading")
    await expect(pill).toHaveText("Searching…")
    await expect(pill).toHaveAttribute("data-search-here-pill", "timeout", {
      timeout: 30_000,
    })
    await expect(pill).toHaveText("Search timed out. Try again")
  })
})
