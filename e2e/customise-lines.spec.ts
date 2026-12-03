import { expect, test, type Page } from "@playwright/test"

const SHEET = "[data-editor-sheet]"

// A click on Customise before hydration does nothing, so retry until the part list shows.
const openLineStatus = async (page: Page) => {
  await page.goto("/board")
  const editor = page
    .getByRole("button", { name: /^(Edit )?Line status$/ })
    .first()
  await expect(async () => {
    if (!(await editor.isVisible())) {
      await page.getByRole("button", { name: "Customise", exact: true }).click()
    }
    await expect(editor).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
  await editor.click()
}

const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox()
  expect(found).not.toBeNull()
  return found!
}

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

const sameBox = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
) => {
  for (const key of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(a[key] - b[key])).toBeLessThanOrEqual(1)
  }
}

test.describe("Line status at 1440px", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("config on the left, the network map and every line on the right; a row toggles its tick", async ({
    page,
  }) => {
    await openLineStatus(page)
    await expect(page.locator(SHEET)).toHaveAttribute("data-editor-columns", "2")
    const map = page.locator(`[data-editor-map-slot] [data-customise-editor-map]`)
    await expect(map).toHaveAttribute("data-map-center", /\d/, { timeout: 60_000 })
    const config = await box(page, "[data-editor-config]")
    const discovery = await box(page, "[data-editor-discovery]")
    expect(discovery.x).toBeGreaterThanOrEqual(config.x + config.width - 1)
    // The field lives over the map, not in the config column.
    await expect(page.locator("[data-editor-config] [role=combobox]")).toHaveCount(0)

    // Zoom sits at the map's foot, the panel's side insets match, and the panel stays within half.
    const slot = await box(page, "[data-editor-map-slot]")
    const panel = await box(page, "[data-editor-discovery-panel]")
    const zoom = await box(page, ".maplibregl-ctrl-zoom-in")
    expect(zoom.y).toBeGreaterThan(slot.y + slot.height / 2)
    expect(
      Math.abs(panel.x - slot.x - (slot.x + slot.width - panel.x - panel.width))
    ).toBeLessThanOrEqual(3)
    expect(panel.height).toBeLessThanOrEqual(slot.height * 0.5 + 1)
    // The first line row is on top at its centre (the field never covers the list).
    expect(
      await page.evaluate(() => {
        const row = document.querySelector("[data-network-lines] [data-status-line]")!
        const at = row.getBoundingClientRect()
        return row.contains(
          document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2)
        )
      })
    ).toBe(true)

    const rows = page.locator("[data-network-lines] [data-status-line]")
    await expect(rows).toHaveCount(20)
    const row = rows.first()
    const was = await row.locator("[data-chosen-mark]").count()
    await row.getByRole("button").click()
    await expect(row.locator("[data-chosen-mark]")).toHaveCount(was ? 0 : 1)
    await row.getByRole("button").click()
    await expect(row.locator("[data-chosen-mark]")).toHaveCount(was)

    // Hover lights the row and never moves the camera.
    const centre = await map.getAttribute("data-map-center")
    const victoria = page.locator('[data-network-lines] [data-status-line="victoria"]')
    await victoria.hover()
    await expect(victoria).toHaveClass(/bg-muted/)
    expect(await map.getAttribute("data-map-center")).toBe(centre)

    const field = page.locator(`${SHEET} [role=combobox]`).first()
    const before = await field.boundingBox()
    await field.click()
    await field.fill("Vic")
    sameBox(before!, (await field.boundingBox())!)
    await expect(page.locator(`${SHEET} [data-search-map]`)).toHaveCount(0)

    // Results are pinned on the network map and framed once; a hover never moves it; clearing returns to the network.
    await expect(map).not.toHaveAttribute("data-map-center", centre!, { timeout: 30_000 })
    // Results can arrive in two reads, each framed once: wait until the centre holds still.
    let last: string | null = null
    await expect
      .poll(
        async () => {
          const now = await map.getAttribute("data-map-center")
          const still = now === last
          last = now
          return still
        },
        { intervals: [800], timeout: 15_000 }
      )
      .toBe(true)
    const framed = await map.getAttribute("data-map-center")
    const options = page.locator(`${SHEET} [role=option]`)
    await options.first().hover()
    await page.waitForTimeout(800)
    expect(await map.getAttribute("data-map-center")).toBe(framed)
    await field.fill("")
    await expect(map).toHaveAttribute("data-map-center", centre!, { timeout: 10_000 })
  })

  test("a station result pin opens its card with Add instead of picking it", async ({ page }) => {
    await openLineStatus(page)
    const map = page.locator(`${SHEET} [data-customise-editor-map]`)
    await expect(map).toHaveAttribute("data-map-center", /\d/, { timeout: 60_000 })
    const home = await map.getAttribute("data-map-center")
    const field = page.locator(`${SHEET} [role=combobox]`).first()
    await field.click()
    await field.fill("Cockfosters")
    await expect(page.locator(`${SHEET} [role=option]`).first()).toBeVisible({ timeout: 20_000 })
    await expect.poll(() => map.getAttribute("data-map-center"), { timeout: 15_000 }).not.toBe(home)
    let last = ""
    await expect
      .poll(
        async () => {
          const now = (await map.getAttribute("data-map-center")) ?? ""
          const same = now === last
          last = now
          return same
        },
        { intervals: [800], timeout: 15_000 }
      )
      .toBe(true)
    // One result is framed in the middle of the map's open part (below the panel, clear of the zoom buttons).
    const slot = (await page.locator("[data-editor-map-slot]").boundingBox())!
    const panel = (await page.locator("[data-editor-discovery-panel]").boundingBox())!
    const top = Math.min(Math.round(panel.height / 8) * 8, slot.height / 2) + 40
    const cx = slot.x + 32 + (slot.width - 32 - 64) / 2
    const cy = slot.y + top + (slot.height - top - 64) / 2
    const card = page.locator(`${SHEET} [data-pin-preview]`)
    const station = page.locator(`${SHEET} [data-pin-preview][aria-label*="Cockfosters"]`)
    let found = false
    let hitAt: [number, number] = [0, 0]
    const offsets = [[0, 0], [0, -8], [0, 8], [-8, 0], [8, 0], [0, -16], [0, 16], [-16, 0], [16, 0], [-8, -8], [8, 8], [-8, 8], [8, -8]]
    for (const [dx, dy] of offsets) {
      await page.mouse.click(cx + dx!, cy + dy!)
      await page.waitForTimeout(300)
      if (await station.count()) {
        found = true
        hitAt = [dx!, dy!]
        break
      }
      if (await card.count()) await card.getByRole("button", { name: "Close preview" }).click()
    }
    expect(found).toBe(true)
    // The card offers Add; the Board's station only changes when Add is pressed.
    await expect(station.getByRole("button", { name: "Add", exact: true })).toBeVisible()
    await expect(station.locator("[data-chosen-mark]")).toHaveCount(0)
    const cardTop = (await station.boundingBox())!.y
    // Add picks it and closes the card.
    await station.getByRole("button", { name: "Add", exact: true }).click()
    await expect(card).toHaveCount(0)
    // It is the only station chosen, so its card shows the chosen state only: a tick, no Add or Remove.
    last = ""
    await expect
      .poll(
        async () => {
          const now = (await map.getAttribute("data-map-center")) ?? ""
          const same = now === last
          last = now
          return same
        },
        { intervals: [800], timeout: 15_000 }
      )
      .toBe(true)
    const centredY = (slot.y + top + cardTop - 12) / 2
    for (const [dx, dy] of [hitAt, ...offsets]) {
      await page.mouse.click(cx + dx!, centredY + dy!)
      await page.waitForTimeout(300)
      if (await station.locator("[data-chosen-mark]").count()) break
      if (await card.count()) await card.getByRole("button", { name: "Close preview" }).click()
    }
    await expect(station).toBeVisible({ timeout: 5_000 })
    await expect(station.locator("[data-chosen-mark]")).toHaveCount(1)
    await expect(station.getByRole("button", { name: "Add", exact: true })).toHaveCount(0)
    await expect(station.getByRole("button", { name: "Remove", exact: true })).toHaveCount(0)
    await expect(station.getByRole("button", { name: "Close preview" })).toBeVisible()
  })
})

test.describe("Line status at 390px", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("Add lines opens a nested sheet with the network map: the field never moves, one scroller, no stuck hover", async ({
    page,
  }) => {
    await openLineStatus(page)
    const config = '[data-editor-sheet="drawer"]'
    await expect(page.locator(config)).toBeVisible()
    await expect(page.locator(`${config} [data-customise-editor-map]`)).toHaveCount(0)
    expect(await scrollers(page, config)).toBeLessThanOrEqual(1)

    await page.getByRole("button", { name: "Add lines", exact: true }).click()
    const add = '[data-editor-sheet="add"]'
    const map = page.locator(`${add} [data-customise-editor-map]`)
    await expect(map).toHaveAttribute("data-map-center", /\d/, { timeout: 60_000 })
    expect(await scrollers(page, add)).toBeLessThanOrEqual(1)

    const row = page.locator(`${add} [data-network-lines] [data-status-line]`).first()
    const was = await row.locator("[data-chosen-mark]").count()
    await row.getByRole("button").tap()
    await expect(row.locator("[data-chosen-mark]")).toHaveCount(was ? 0 : 1)
    await expect(row).not.toHaveClass(/bg-muted/)
    await row.getByRole("button").tap()

    const field = page.locator(`${add} [role=combobox]`).first()
    const before = await field.boundingBox()
    await field.click()
    sameBox(before!, (await field.boundingBox())!)
    await field.fill("Vic")
    sameBox(before!, (await field.boundingBox())!)
    expect(await scrollers(page, add)).toBeLessThanOrEqual(1)
    await expect(page.locator(`${add} [data-search-map]`)).toHaveCount(0)
  })
})
