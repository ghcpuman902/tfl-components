import { expect, test, type Page } from "@playwright/test"

const openTrains = async (page: Page) => {
  await page.goto("/board#stop=940GZZLUBST")
  const editor = page.getByRole("button", { name: /^(Edit )?Trains$/ }).first()
  try {
    await expect(editor).toBeVisible({ timeout: 8_000 })
  } catch {
    await page.getByRole("button", { name: "Customise", exact: true }).click()
    await expect(editor).toBeVisible({ timeout: 20_000 })
  }
  await editor.click()
  await page.locator("[data-editor-sheet]").first().waitFor({ timeout: 30_000 })
}

for (const phone of [true, false]) {
  test.describe(phone ? "phone discovery" : "desktop discovery", () => {
    test.use({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone, isMobile: phone })

    test("chosen stations lead discovery and appear in config", async ({ page }) => {
      await openTrains(page)
      if (phone) await page.getByRole("button", { name: "Add stations" }).click()
      const rows = page.locator("[data-editor-sheet] [data-nearby-list] li")
      const unchosen = rows.locator('button[aria-pressed="false"]').first()
      await expect(unchosen).toBeVisible({ timeout: 30_000 })
      const name = (await unchosen.locator("span.text-lg > span").innerText()).trim()
      await unchosen.click()
      const selected = rows.filter({ hasText: name }).first()
      await expect(selected.locator("[data-chosen-mark]")).toBeVisible()
      const selectedIndex = await selected.evaluate((row) => Array.from(row.parentElement?.children ?? []).indexOf(row))
      for (let i = 0; i <= selectedIndex; i++) {
        await expect(rows.nth(i).locator("[data-chosen-mark]")).toBeVisible()
      }
      if (phone) {
        const add = page.locator('[data-editor-sheet="add"]')
        await expect(add.locator("[data-selection-summary]")).toHaveCount(0)
        await add.getByRole("combobox").fill("Heathrow")
        await expect(add.locator("[data-search-results=contained] [role=option]").first()).toBeVisible({ timeout: 30_000 })
        await expect(add.locator("[data-outside-note]")).toHaveCount(1, { timeout: 30_000 })
        await add.getByRole("button", { name: "Done" }).click()
      }
      await expect(page.getByRole("list", { name: "Stations, in board order" })).toContainText(name)
    })
  })
}
