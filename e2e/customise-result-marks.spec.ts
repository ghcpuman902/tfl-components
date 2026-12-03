import { expect, test, type Page } from "@playwright/test"

const SHEET = "[data-editor-sheet]"

// A click on Customise before hydration does nothing, so retry until the part list shows.
const openEditor = async (page: Page, any: RegExp, editorName: RegExp) => {
  await page.goto("/board")
  const listed = page.getByRole("button", { name: any }).first()
  await expect(async () => {
    if (!(await listed.isVisible())) {
      await page.getByRole("button", { name: "Customise", exact: true }).click()
    }
    await expect(listed).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
  const editor = page.getByRole("button", { name: editorName }).first()
  // A part that is off the board is added first.
  if (!(await editor.isVisible())) {
    await page.getByRole("button", { name: /(Add|Show) River boats/i }).first().click()
  }
  await editor.click()
}

const search = async (page: Page, query: string) => {
  const field = page.locator(`${SHEET} [role=combobox]`).first()
  await field.click()
  await field.fill(query)
  await expect(page.locator(`${SHEET} [role=option]`).first()).toBeVisible({ timeout: 20_000 })
}

/** The first result row's size and its name's left edge and width. */
const measure = async (page: Page, label: string) => {
  const row = page.locator(`${SHEET} [role=option][aria-label="${label}"]`).first()
  await expect(row).toBeVisible()
  const name = (await row.locator("span.text-lg").first().boundingBox())!
  const rowBox = (await row.boundingBox())!
  return { height: rowBox.height, x: name.x, width: name.width, row }
}

test.describe("Result rows carry the round + or tick", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  const modes = [
    { any: /^(Edit )?Trains$/, editor: /^(Edit )?Trains$/, query: "Bank" },
    { any: /River boats/i, editor: /^(Edit )?River boats$/, query: "Tower" },
  ]
  for (const { any, editor, query } of modes) {
    test(`${query}: + before choosing, a tick after, with the row and name unmoved`, async ({ page }) => {
      await openEditor(page, any, editor)
      await search(page, query)
      const label = (await page.locator(`${SHEET} [role=option]`).first().getAttribute("aria-label"))!
      const before = await measure(page, label)
      await expect(before.row.locator("[data-add-mark]")).toHaveCount(1)
      await expect(before.row.locator("[data-chosen-mark]")).toHaveCount(0)
      await expect(before.row).not.toContainText("On the board")
      await before.row.click()
      await search(page, query)
      const after = await measure(page, label)
      await expect(after.row.locator("[data-chosen-mark]")).toHaveCount(1)
      await expect(after.row.locator("[data-add-mark]")).toHaveCount(0)
      await expect(after.row).not.toContainText("On the board")
      // Choosing changes the mark only: same row height, same name left edge and width.
      expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1)
      expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1)
      expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(1)
      // Choosing it again takes it off.
      await after.row.click()
      await search(page, query)
      await expect(
        page.locator(`${SHEET} [role=option][aria-label="${label}"]`).first().locator("[data-add-mark]")
      ).toHaveCount(1)
    })
  }
})

test.describe("Cycle hire search rows", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("every row in the list has the same height, whether or not counts have arrived", async ({ page }) => {
    await openEditor(page, /^(Edit )?Cycle hire$|Cycle hire/i, /^(Edit )?Cycle hire$/)
    await search(page, "Waterloo")
    await page.waitForTimeout(1500)
    const heights = await page
      .locator(`${SHEET} [role=option]`)
      .evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().height)))
    // The first row is the sticky best match; the listed rows after it share one height.
    const listed = heights.slice(1)
    expect(listed.length).toBeGreaterThan(2)
    expect(new Set(listed).size).toBe(1)
  })
})
