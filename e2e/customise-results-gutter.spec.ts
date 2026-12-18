import { expect, test } from "@playwright/test"
import { revealEditor } from "./support/customise"

test.use({ viewport: { width: 1440, height: 900 } })

// A classic scrollbar reserves a gutter; it must leave the rows centred in the card.
for (const query of ["High", "Oxford Circus"]) {
  test(`search results sit evenly between the card edges for "${query}"`, async ({ page }) => {
    await page.goto("/board")
    const editor = page.getByRole("button", { name: /^(Edit )?Trains$/ }).first()
    await revealEditor(page, editor)
    await editor.click()
    await page.locator("[data-editor-sheet] [role=combobox]").first().fill(query)
    const results = page.locator("[data-editor-sheet] [data-search-results=contained]")
    await expect(results.locator("[role=option]").first()).toBeVisible({ timeout: 30_000 })

    const insets = await results.evaluate((card) => {
      const box = card.getBoundingClientRect()
      return [...card.querySelectorAll("[role=option]")].map((row) => {
        const at = row.getBoundingClientRect()
        return { left: at.left - box.left, right: box.right - at.right }
      })
    })
    expect(insets.length).toBeGreaterThan(0)
    for (const { left, right } of insets) expect(Math.abs(left - right)).toBeLessThanOrEqual(1)
  })
}
