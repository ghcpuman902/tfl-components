import { expect, test, type Page } from "@playwright/test"
import { revealEditor } from "./support/customise"

const SHEET = "[data-editor-sheet]"

// A click on Customise before hydration does nothing, so retry until the part list shows.
const openLineStatus = async (page: Page, hash = "") => {
  await page.goto(`/board${hash}`)
  const editor = page
    .getByRole("button", { name: /^(Edit )?Line status$/ })
    .first()
  await revealEditor(page, editor)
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
    // Line status follows the board's stations: it has no station search of its own.
    await expect(page.locator(`${SHEET} [role=combobox]`)).toHaveCount(0)

    // Zoom sits at the map's foot, the panel's side insets match, and the panel stays within half.
    const slot = await box(page, "[data-editor-map-slot]")
    const panel = await box(page, "[data-editor-discovery-panel]")
    const zoom = await box(page, ".maplibregl-ctrl-zoom-in")
    expect(zoom.y).toBeGreaterThan(slot.y + slot.height / 2)
    expect(
      Math.abs(panel.x - slot.x - (slot.x + slot.width - panel.x - panel.width))
    ).toBeLessThanOrEqual(3)
    expect(panel.height).toBeLessThanOrEqual(slot.height * 0.5 + 1)
    // The first line row is on top at its centre (nothing covers the list).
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
  })
})

test.describe("Line status at 390px", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("Add lines opens a nested sheet with the network map: one scroller, no stuck hover", async ({
    page,
  }) => {
    // Only two lines on the board, so there are lines to add.
    await openLineStatus(page, "#p1=rail,status&s.lines=victoria,northern&s.overview=selection")
    const config = '[data-editor-sheet="drawer"]'
    await expect(page.locator(config)).toBeVisible()
    await expect(page.locator(`${config} [data-customise-editor-map]`)).toHaveCount(0)
    expect(await scrollers(page, config)).toBeLessThanOrEqual(1)

    await page.getByRole("button", { name: "Add lines", exact: true }).click()
    const add = '[data-editor-sheet="add"]'
    const map = page.locator(`${add} [data-customise-editor-map]`)
    await expect(map).toHaveAttribute("data-map-center", /\d/, { timeout: 60_000 })
    expect(await scrollers(page, add)).toBeLessThanOrEqual(1)
    await expect(page.locator(`${add} [role=combobox]`)).toHaveCount(0)

    const row = page.locator(`${add} [data-network-lines] [data-status-line]`).first()
    const was = await row.locator("[data-chosen-mark]").count()
    await row.getByRole("button").tap()
    await expect(row.locator("[data-chosen-mark]")).toHaveCount(was ? 0 : 1)
    await expect(row).not.toHaveClass(/bg-muted/)
    await row.getByRole("button").tap()
    await expect(row.locator("[data-chosen-mark]")).toHaveCount(was)
  })
})
