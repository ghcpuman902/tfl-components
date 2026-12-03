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

  test("TfL's 40-character cut never shows: a stubbed long name is tidied in the nearby list and the card", async ({ page }) => {
    const cut = "Oxford Circus Station  / Great Titchfiel"
    expect(cut.length).toBe(40)
    let stubbed = 0
    // The nearby-stops server action answers with every stop named as TfL cuts it.
    await page.route("**/board**", async (route) => {
      const request = route.request()
      if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback()
      const response = await route.fetch()
      const body = await response.text()
      if (!body.includes('"stops":[')) return route.fulfill({ response, body })
      stubbed += 1
      await route.fulfill({
        response,
        body: body.replace(/("stops":\[[\s\S]*)/, (rest) => rest.replace(/"name":"[^"]*"/g, `"name":"${cut}"`)),
      })
    })
    await openBuses(page)
    await expect.poll(() => stubbed, { timeout: 30_000 }).toBeGreaterThan(0)
    const nearby = page.locator("[data-nearby-list] li:not(:has([data-chosen-mark]))")
    await expect(nearby.first()).toBeVisible({ timeout: 30_000 })
    const names = await nearby.evaluateAll((items) =>
      items.map((item) => (item.querySelector("span.text-lg > span")?.textContent ?? "").trim())
    )
    expect(names.length).toBeGreaterThan(0)
    for (const name of names) {
      expect(name).toBe("Oxford Circus")
      expect(name).not.toContain("Titchfiel")
    }
    // The pin card for a listed stop shows the same tidy name.
    await nearby.first().click()
    await expect(page.locator("[data-editor-config]")).not.toContainText("Titchfiel")
    await page.unrouteAll({ behavior: "ignoreErrors" })
  })
})
