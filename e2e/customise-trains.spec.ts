import { expect, test, type Page } from "@playwright/test"

const scrollers = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const root = document.querySelector(sel)
    if (!root) return 0
    return [...root.querySelectorAll("*")].filter((el) => {
      const overflow = getComputedStyle(el).overflowY
      return (
        (overflow === "auto" || overflow === "scroll") &&
        el.scrollHeight > el.clientHeight + 1
      )
    }).length
  }, selector)

const openTrains = async (page: Page, url = "/board") => {
  await page.goto(url)
  const editor = page.getByRole("button", { name: /^(Edit )?Trains$/ }).first()
  await expect(async () => {
    if (!(await editor.isVisible())) {
      await page.getByRole("button", { name: "Customise", exact: true }).click()
    }
    await expect(editor).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
  await editor.click()
}

test.describe("Trains with several stations", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("the Board shows one Trains section per station, in order", async ({ page }) => {
    await page.goto("/board/view#stop=940GZZLUOXC&a.more=940GZZLUGPK")
    const boards = page.locator("[data-slot=arrivals-board]")
    await expect(boards).toHaveCount(2, { timeout: 30_000 })
    await expect(boards.nth(0)).toContainText(/Oxford Circus/, { timeout: 30_000 })
    await expect(boards.nth(1)).toContainText(/Green Park/, { timeout: 30_000 })
  })

  test("the editor lists both stations; removing the first makes the next one first", async ({
    page,
  }) => {
    await openTrains(page, "/board#stop=940GZZLUOXC&a.more=940GZZLUGPK")
    const list = page.getByRole("list", { name: "Stations, in board order" })
    await expect(list.getByRole("listitem")).toHaveCount(2)
    await expect(list.getByRole("listitem").first()).toContainText("Oxford Circus")
    await list.getByRole("listitem").first().getByRole("button", { name: /^Take .* out$/ }).click()
    await expect(list.getByRole("listitem")).toHaveCount(1)
    await expect(list.getByRole("listitem").first()).toContainText("Green Park")
  })
})

test.describe("Trains map camera at 1440px", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  const centreOf = async (page: Page) => {
    const raw = await page
      .locator("[data-editor-map-slot] [data-customise-editor-map]")
      .getAttribute("data-map-center")
    const [lat, lon] = (raw ?? "0,0").split(",").map(Number)
    return { lat, lon }
  }
  const zoomOf = async (page: Page) =>
    Number(
      await page
        .locator("[data-editor-map-slot] [data-customise-editor-map]")
        .getAttribute("data-map-zoom")
    )
  const settled = (page: Page) =>
    expect
      .poll(
        async () => {
          const first = await centreOf(page)
          await page.waitForTimeout(1000)
          const second = await centreOf(page)
          return first.lat === second.lat && first.lon === second.lon
        },
        { timeout: 15_000 }
      )
      .toBe(true)

  test("a search moves the camera to the results; clearing returns it to the opening frame", async ({
    page,
  }) => {
    await openTrains(page)
    const slot = "[data-editor-map-slot]"
    await expect(
      page.locator(`${slot} [data-customise-editor-map]`)
    ).toHaveAttribute("data-map-center", /\d/, { timeout: 60_000 })
    // The opening frame is the fit to the stations (the map first shows its start view at zoom 15; under load the fit comes a moment later).
    await expect.poll(() => zoomOf(page), { timeout: 30_000 }).not.toBe(15)
    await settled(page)
    const opening = await centreOf(page)
    const openingZoom = await zoomOf(page)
    const field = page.locator(`${slot} [role=combobox]`).first()
    await field.click()
    await field.fill("Stratford")
    await expect(
      page.locator(`${slot} [role=option]`).first()
    ).toBeVisible({ timeout: 20_000 })
    await expect
      .poll(async () => (await centreOf(page)).lon, { timeout: 10_000 })
      .not.toBe(opening.lon)
    await settled(page)
    await field.fill("")
    // The camera goes back to the exact view it opened on (centre and zoom as saved, not a fit), then rests there.
    await expect
      .poll(
        async () => {
          const now = await centreOf(page)
          return Math.max(
            Math.abs(now.lat - opening.lat),
            Math.abs(now.lon - opening.lon)
          )
        },
        { timeout: 15_000 }
      )
      .toBeLessThan(0.00002)
    await settled(page)
    const back = await centreOf(page)
    expect(Math.abs(back.lat - opening.lat)).toBeLessThan(0.00002)
    expect(Math.abs(back.lon - opening.lon)).toBeLessThan(0.00002)
    expect(await zoomOf(page)).toBeCloseTo(openingZoom, 2)
  })

  test("a station added from the nearby list is in the left list at once, with no fetch to wait for", async ({
    page,
  }) => {
    await openTrains(page)
    await expect(
      page.locator("[data-editor-map-slot] [data-nearby-list] li").first()
    ).toBeVisible({ timeout: 60_000 })
    // Measured inside the page, from the click to the first change in the config list.
    const ms = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const row = [
            ...document.querySelectorAll("[data-nearby-list] li"),
          ].find((item) => item.textContent?.includes("Bond Street"))
          const list = document.querySelector("[data-editor-config]")!
          const count = () => list.querySelectorAll("[data-row-number]").length
          const before = count()
          const start = performance.now()
          const watch = new MutationObserver(() => {
            if (count() > before) {
              watch.disconnect()
              resolve(performance.now() - start)
            }
          })
          watch.observe(list, { childList: true, subtree: true })
          ;(row?.querySelector("button") ?? (row as HTMLElement)).click()
          setTimeout(() => resolve(Infinity), 4000)
        })
    )
    expect(ms).toBeLessThan(150)
  })
})

test.describe("Trains at 390px", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })

  test("Add stations is its own sheet: no map in the config, the field never moves, one scroller", async ({
    page,
  }) => {
    await openTrains(page)
    const config = '[data-editor-sheet="drawer"]'
    await expect(page.locator(config)).toBeVisible()
    await expect(page.locator(`${config} [data-customise-editor-map]`)).toHaveCount(0)
    expect(await scrollers(page, config)).toBeLessThanOrEqual(1)

    await page.getByRole("button", { name: "Add stations", exact: true }).click()
    const add = '[data-editor-sheet="add"]'
    const map = page.locator(`${add} [data-customise-editor-map]`)
    await expect(map).toHaveAttribute("data-map-center", /\d/, { timeout: 60_000 })
    const centreBefore = await map.getAttribute("data-map-center")
    const field = page.locator(`${add} [role=combobox]`).first()
    const before = await field.boundingBox()
    await field.click()
    await field.fill("King")
    await expect(
      page.locator(`${add} [data-search-results=contained] [role=option]`).first()
    ).toBeVisible({ timeout: 20_000 })
    const after = await field.boundingBox()
    for (const key of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(after![key] - before![key])).toBeLessThanOrEqual(1)
    }
    expect(await scrollers(page, add)).toBeLessThanOrEqual(1)
    await expect(page.locator(`${add} [data-search-map]`)).toHaveCount(0)
    // The map frames the typed stations.
    await expect
      .poll(() => map.getAttribute("data-map-center"), { timeout: 10_000 })
      .not.toBe(centreBefore)
  })
})
