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
