import { expect, test, type Page } from "@playwright/test"

const SHEET = "[data-editor-sheet]"
const MAP = `${SHEET} [data-customise-editor-map]`
const PINS = `${MAP} [data-point-id]`

// A click on Customise before hydration does nothing, so retry until the part list shows.
const openEditor = async (page: Page, name: RegExp) => {
  await page.goto("/board")
  const editor = page.getByRole("button", { name }).first()
  await expect(async () => {
    if (!(await editor.isVisible())) {
      await page.getByRole("button", { name: "Customise", exact: true }).click()
    }
    await expect(editor).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
  await editor.click()
  await expect(page.locator(MAP)).toHaveAttribute("data-map-center", /\d/, {
    timeout: 60_000,
  })
  await expect(page.locator(PINS).first()).toBeAttached({ timeout: 30_000 })
}
const openBuses = (page: Page) => openEditor(page, /^(Edit )?Buses$/)
const openCycle = (page: Page) => openEditor(page, /^Cycle hire$/)

/** The map's centre once it has stopped changing. */
const settledCentre = async (page: Page) => {
  let last = ""
  await expect
    .poll(
      async () => {
        const now = (await page.locator(MAP).getAttribute("data-map-center")) ?? ""
        const same = now !== "" && now === last
        last = now
        return same
      },
      { intervals: [1_000], timeout: 30_000 }
    )
    .toBe(true)
  return last
}

const pinIds = (page: Page) =>
  page.locator(PINS).evaluateAll((pins) =>
    pins.map((pin) => pin.getAttribute("data-point-id") ?? "")
  )

/** Pins on top at their own centre (not under the results panel, a card or the edge). */
const uncoveredPins = (page: Page) =>
  page.evaluate((selector) => {
    const found: { id: string; x: number; y: number }[] = []
    for (const pin of document.querySelectorAll<HTMLElement>(selector)) {
      const box = pin.getBoundingClientRect()
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      if (!pin.contains(document.elementFromPoint(x, y))) continue
      const id = pin.getAttribute("data-point-id") ?? ""
      if (!found.some((other) => other.id === id)) found.push({ id, x, y })
    }
    return found
  }, PINS)

test.describe("Customise reference at 1440px", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("zoom sits at the map's bottom right and the field runs the full width", async ({
    page,
  }) => {
    await openBuses(page)
    await expect(
      page.locator(`${MAP} .maplibregl-ctrl-bottom-right .maplibregl-ctrl-zoom-in`)
    ).toBeVisible()
    await expect(
      page.locator(`${MAP} .maplibregl-ctrl-top-right .maplibregl-ctrl-zoom-in`)
    ).toHaveCount(0)
    const slot = (await page.locator("[data-editor-map-slot]").boundingBox())!
    const panel = (await page.locator("[data-editor-discovery-panel]").boundingBox())!
    // The same 16 px inset on both sides.
    expect(Math.abs(panel.x - slot.x - (slot.x + slot.width - panel.x - panel.width))).toBeLessThanOrEqual(2)
  })

  test("results take at most half the column and the map frames them below it", async ({
    page,
  }) => {
    await openBuses(page)
    const before = await settledCentre(page)
    const field = page.locator(`${SHEET} [role=combobox]`).first()
    await field.click()
    await field.fill("Tower")
    await expect(
      page.locator("[data-search-results=contained] [role=option]").first()
    ).toBeVisible({ timeout: 20_000 })
    await expect.poll(async () => page.locator(MAP).getAttribute("data-map-center"), { timeout: 20_000 }).not.toBe(before)
    await settledCentre(page)
    const slot = (await page.locator("[data-editor-map-slot]").boundingBox())!
    const panel = (await page.locator("[data-editor-discovery-panel]").boundingBox())!
    expect(panel.height).toBeLessThanOrEqual(slot.height * 0.5 + 1)
    // At least one result pin is in the open part of the map, under the panel.
    const below = await page.locator(PINS).evaluateAll(
      (pins, [bottom, end]) =>
        pins.filter((pin) => {
          const box = pin.getBoundingClientRect()
          const y = box.y + box.height / 2
          return y > bottom && y < end
        }).length,
      [panel.y + panel.height, slot.y + slot.height] as const
    )
    expect(below).toBeGreaterThan(0)
  })

  test("panning shows more docks with no search", async ({ page }) => {
    await openCycle(page)
    await settledCentre(page)
    const before = new Set(await pinIds(page))
    const slot = (await page.locator("[data-editor-map-slot]").boundingBox())!
    // Drag in the open lower part of the map, away from the panel and the buttons.
    const x = slot.x + slot.width * 0.3
    const y = slot.y + slot.height * 0.8
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 250, y - 200, { steps: 12 })
    await page.mouse.up()
    await expect
      .poll(async () => (await pinIds(page)).filter((id) => !before.has(id)).length, {
        timeout: 20_000,
      })
      .toBeGreaterThan(0)
  })

  test("Add on a pin's card closes the card; tapping the pin again shows Remove", async ({
    page,
  }) => {
    await openCycle(page)
    await settledCentre(page)
    const card = page.locator(`${MAP} [data-pin-preview]`)
    const add = card.getByRole("button", { name: "Add", exact: true })
    // The first pin not on the board yet (its card offers Add).
    let picked: { id: string; x: number; y: number } | undefined
    for (const pin of await uncoveredPins(page)) {
      await page.mouse.click(pin.x, pin.y)
      await expect(card).toBeVisible()
      if (await add.isVisible()) {
        picked = pin
        break
      }
      await card.getByRole("button", { name: "Close preview" }).click()
    }
    expect(picked).toBeDefined()
    await add.click()
    await expect(card).toHaveCount(0)
    // The camera stayed put, so the same spot is the same pin, now chosen: Remove.
    await page.mouse.click(picked!.x, picked!.y)
    await expect(card.getByRole("button", { name: "Remove", exact: true })).toBeVisible()
  })

  test("a route row drags by its body, with no grip", async ({ page }) => {
    await openBuses(page)
    const list = page.locator(`${SHEET} ol[aria-label^="Routes at"]`).first()
    const rows = list.locator(":scope > li")
    await expect(rows.nth(1)).toBeVisible({ timeout: 20_000 })
    const names = () =>
      rows.evaluateAll((items) =>
        items.map((item) => item.querySelector("[data-drag-grip]")?.getAttribute("aria-label") ?? "")
      )
    const order = await names()
    // Press on the second row's text, not its grip, and carry it above the first.
    const body = rows.nth(1).locator("span.flex-1").first()
    const from = (await body.boundingBox())!
    const top = (await rows.nth(0).boundingBox())!
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(from.x + from.width / 2, top.y + 2, { steps: 12 })
    await page.mouse.up()
    await expect.poll(names).toEqual([order[1], order[0], ...order.slice(2)])
  })

  test("route names keep one left edge from row 1 to row 10", async ({ page }) => {
    await openBuses(page)
    const rows = page.locator(`${SHEET} ol[aria-label^="Routes at"]`).first().locator(":scope > li")
    await expect(rows.nth(9)).toBeVisible({ timeout: 20_000 })
    const lefts = await rows.evaluateAll((items) =>
      items.map((item) => Math.round((item.querySelector("[data-row-number]")?.nextElementSibling as HTMLElement).getBoundingClientRect().left))
    )
    expect(new Set(lefts).size).toBe(1)
  })
})
