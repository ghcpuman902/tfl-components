import { expect, test } from "@playwright/test"
import { revealEditor } from "./support/customise"

for (const width of [390, 1440]) {
  test(`Cycle empty message appears until a dock is added at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/board#p1=cycle&c.docks=BikePoints_1")
    const editor = page.getByRole("button", { name: /^(Edit )?Cycle hire$/ }).first()
    await revealEditor(page, editor)
    await editor.click()
    const sheet = page.locator("[data-editor-sheet]")
    const chosen = sheet.locator('section[aria-labelledby="customise-cycle-docks"]')
    await expect(chosen.locator("li")).toHaveCount(1, { timeout: 30_000 })
    await chosen.getByRole("button", { name: /^Take .* out$/ }).click()
    const empty = sheet.locator("[data-cycle-empty]")
    await expect(empty).toHaveText("No docks yet. Search, or tap a dock on the map to add it.")
    await expect(empty).toBeVisible()
    if (width === 390) await page.getByRole("button", { name: "Add docks", exact: true }).click()
    await sheet.getByRole("combobox").first().fill("Waterloo")
    const result = sheet.locator('[data-search-results="contained"] [role="option"]').first()
    await expect(result).toBeVisible({ timeout: 30_000 })
    await result.click()
    if (width === 390) await page.getByRole("button", { name: "Done", exact: true }).last().click()
    await expect(chosen.locator("li")).toHaveCount(1)
    await expect(empty).toHaveCount(0)
  })
}
