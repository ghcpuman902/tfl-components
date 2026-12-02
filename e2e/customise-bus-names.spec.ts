import { expect, test, type Page } from "@playwright/test"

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
}

test.describe("Buses stop names", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("every listed stop shows a whole, tidy name, and a chosen stop is never a blank row", async ({ page }) => {
    await openBuses(page)
    const config = page.locator("[data-editor-config] section[aria-labelledby=customise-bus-stops] li")
    await expect(config.first()).toBeVisible({ timeout: 30_000 })
    const nearby = page.locator("[data-nearby-list] li")
    await expect(nearby.first()).toBeVisible({ timeout: 30_000 })
    for (const rows of [config, nearby]) {
      const first = await rows.evaluateAll((items) =>
        items.map((item) => (item.querySelector("span.text-lg")?.textContent ?? "").trim())
      )
      for (const name of first) {
        // TfL cuts names at 40 characters mid-word; a tidy name never ends that way.
        expect(name.length > 0).toBe(true)
        expect(name.length === 40 && name.includes("/")).toBe(false)
      }
    }
    // Chosen rows carry their name at once (from the map and the list), not a bare ✕.
    await expect(config.locator("[data-stop-skeleton]")).toHaveCount(0, { timeout: 15_000 })
  })
})
