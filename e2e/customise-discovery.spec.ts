import { expect, test, type Page } from "@playwright/test"

const SHEET = "[data-editor-sheet]"

// A click on Customise before hydration does nothing, so retry until the part list shows.
const openBuses = async (page: Page) => {
  await page.goto("/board")
  const editor = page.getByRole("button", { name: /^(Edit )?Buses$/ }).first()
  await expect(async () => {
    if (!(await editor.isVisible())) {
      await page.getByRole("button", { name: "Customise", exact: true }).click()
    }
    await expect(editor).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
  await editor.click()
  await expect(
    page.locator(`${SHEET} [data-customise-editor-map]`)
  ).toHaveAttribute("data-map-center", /\d/, { timeout: 60_000 })
}

const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox()
  expect(found).not.toBeNull()
  return found!
}

test.describe("Customise discovery at 1440px", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("config on the left, map and search on the right; typing never moves the field or covers the config", async ({
    page,
  }) => {
    await openBuses(page)
    await expect(page.locator(SHEET)).toHaveAttribute("data-editor-columns", "2")
    const config = await box(page, "[data-editor-config]")
    const slot = await box(page, "[data-editor-map-slot]")
    expect(config.x).toBeLessThan(slot.x)
    // The search panel sits inside the map's column.
    const discovery = await box(page, "[data-editor-discovery]")
    expect(discovery.x).toBeGreaterThanOrEqual(slot.x)

    const field = page.locator(`${SHEET} [role=combobox]`).first()
    const before = await field.boundingBox()
    await field.click()
    await field.fill("Tower")
    const results = page.locator("[data-search-results=contained]")
    await expect(results.locator("[role=option]").first()).toBeVisible({
      timeout: 20_000,
    })
    const after = await field.boundingBox()
    for (const key of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(after![key] - before![key])).toBeLessThanOrEqual(1)
    }
    const list = (await results.boundingBox())!
    expect(list.x).toBeGreaterThanOrEqual(config.x + config.width - 1)
    // No page-covering search layer and no second map inside the modal.
    await expect(page.locator(`${SHEET} [data-search-map]`)).toHaveCount(0)
  })
})

const scrollers = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const sheet = document.querySelector(selector)
    if (!sheet) return -1
    return [...sheet.querySelectorAll("*")].filter((element) => {
      const overflow = getComputedStyle(element).overflowY
      return (
        (overflow === "auto" || overflow === "scroll") &&
        element.scrollHeight > element.clientHeight + 1
      )
    }).length
  }, selector)

test.describe("Customise discovery at 390px", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("Add stops opens a nested sheet: the field never moves, one scroller, pins open the preview", async ({
    page,
  }) => {
    await page.goto("/board")
    const editor = page.getByRole("button", { name: /^(Edit )?Buses$/ }).first()
    await expect(async () => {
      if (!(await editor.isVisible())) {
        await page.getByRole("button", { name: "Customise", exact: true }).click()
      }
      await expect(editor).toBeVisible({ timeout: 3_000 })
    }).toPass({ timeout: 30_000 })
    await editor.click()
    const config = '[data-editor-sheet="drawer"]'
    await expect(page.locator(config)).toBeVisible()
    // The config sheet has no map of its own; the map lives in Add stops.
    await expect(page.locator(`${config} [data-customise-editor-map]`)).toHaveCount(0)
    expect(await scrollers(page, config)).toBeLessThanOrEqual(1)

    await page.getByRole("button", { name: "Add stops", exact: true }).click()
    const add = '[data-editor-sheet="add"]'
    const map = page.locator(`${add} [data-customise-editor-map]`)
    await expect(map).toHaveAttribute("data-map-center", /\d/, { timeout: 60_000 })

    const centreBefore = await map.getAttribute("data-map-center")
    const field = page.locator(`${add} [role=combobox]`).first()
    const before = await field.boundingBox()
    await field.click()
    await field.fill("Tower")
    const results = page.locator(`${add} [data-search-results=contained]`)
    await expect(results.locator("[role=option]").first()).toBeVisible({
      timeout: 20_000,
    })
    const after = await field.boundingBox()
    for (const key of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(after![key] - before![key])).toBeLessThanOrEqual(1)
    }
    expect(await scrollers(page, add)).toBeLessThanOrEqual(1)
    await expect(page.locator(`${add} [data-search-map]`)).toHaveCount(0)

    // The map frames the typed results (once per result set), away from the Board's stop.
    await expect
      .poll(() => map.getAttribute("data-map-center"), { timeout: 10_000 })
      .not.toBe(centreBefore)
    await field.fill("")
    // Cleared: the camera flies back to the stops it framed before; wait until it settles.
    await expect
      .poll(async () => {
        const first = await map.getAttribute("data-map-center")
        await page.waitForTimeout(400)
        return first === (await map.getAttribute("data-map-center"))
      }, { timeout: 10_000 })
      .toBe(true)
    // Tap a pin that is on screen in the map.
    await expect(map.locator(".maplibregl-marker").first()).toBeAttached({ timeout: 20_000 })
    const at = await map.evaluate((element) => {
      const frame = element.getBoundingClientRect()
      for (const marker of element.querySelectorAll(".maplibregl-marker")) {
        const box = marker.getBoundingClientRect()
        const x = box.x + box.width / 2
        const y = box.y + box.height / 2
        if (x > frame.left && x < frame.right && y > frame.top && y < frame.bottom &&
            marker.contains(document.elementFromPoint(x, y)))
          return { x, y }
      }
      return null
    })
    expect(at).not.toBeNull()
    await page.touchscreen.tap(at!.x, at!.y)
    await expect(page.locator(`${add} [data-pin-preview]`)).toBeVisible()
  })
})
