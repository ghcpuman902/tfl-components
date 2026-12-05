import { expect, test } from "@playwright/test"
import { revealEditor } from "./support/customise"

for (const mode of ["Trains", "Buses"] as const) {
  for (const width of [1440, 390]) {
    test.describe(`${mode} at ${width}px`, () => {
      test.use({ viewport: { width, height: 900 }, hasTouch: width === 390, isMobile: width === 390 })

      test("a rapid double activation leaves one chosen stop", async ({ page }) => {
        await page.goto("/board")
        const editor = page.getByRole("button", { name: new RegExp(`^(Edit )?${mode}$`) }).first()
        await revealEditor(page, editor)
        await editor.click()
        const section = mode === "Trains" ? "customise-rail-stations" : "customise-bus-stops"
        const configured = page.locator(`[data-editor-sheet] section[aria-labelledby="${section}"] li[data-search-id]`)
        const before = await configured.count()
        if (width === 390) await page.getByRole("button", { name: mode === "Trains" ? "Add stations" : "Add stops", exact: true }).click()
        const search = page.getByRole("combobox").last()
        await search.fill("Street")
        const results = page.locator('[data-search-results="contained"] [role="option"]')
        const candidate = results.filter({ has: page.locator("[data-add-mark]") }).first()
        await expect(candidate).toBeVisible({ timeout: 30_000 })
        const id = await candidate.getAttribute("data-search-id")
        expect(id).toBeTruthy()
        if (width === 390) {
          const box = await candidate.boundingBox()
          if (!box) throw new Error("Search result has no bounding box")
          await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
          await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
          await page.locator('[data-editor-sheet="add"]').getByRole("button", { name: "Done" }).click()
        } else {
          await candidate.dblclick()
          await expect(page.locator(`[data-search-results="contained"] [role="option"][data-search-id="${id}"] [data-chosen-mark]`)).toBeVisible()
        }
        await expect(configured).toHaveCount(before + 1)
        await expect(page.locator(`[data-editor-sheet] section[aria-labelledby="${section}"] li[data-search-id="${id}"]`)).toHaveCount(1)
      })
    })
  }
}
