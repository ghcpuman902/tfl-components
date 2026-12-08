import { expect, test } from "@playwright/test"

for (const width of [390, 1440]) {
  for (const mode of ["Trains", "Buses"] as const) {
    test(`${mode} nested groups at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto("/drafts/customise-nested-groups")
      await page.getByRole("button", { name: mode, exact: true }).click()
      const first = mode === "Trains" ? "Oxford Circus" : "Oxford Circus Station"
      const second = mode === "Trains" ? "Green Park" : "Margaret Street"
      const line = mode === "Trains" ? "central" : "3"
      const next = mode === "Trains" ? "victoria" : "12"
      const kind = mode === "Trains" ? "lines" : "routes"
      const list = page.getByRole("list", { name: `${first} ${kind}` })
      const panel = page.locator('[data-mockup="nested-groups"]')
      await expect(panel).toBeVisible()
      await expect(panel.getByText(first, { exact: true })).toBeVisible()
      await expect(panel.getByText(second, { exact: true })).toBeVisible()
      await expect(panel.locator("li[data-search-id]")).toHaveCount(6)
      await expect(list.locator("li[data-search-id]")).toHaveCount(3)
      await expect(page.getByRole("list", { name: `${second} ${kind}` }).locator("li[data-search-id]")).toHaveCount(3)
      await page.getByRole("button", { name: `${line} at ${first} options` }).click()
      await page.getByRole("menuitem", { name: "Move down" }).click()
      // A closing menu stays mounted for its exit animation; wait until it is gone.
      await expect(page.getByRole("menu")).toHaveCount(0)
      await expect(list.locator("li").first()).toHaveAttribute("data-search-id", next)
      await page.getByRole("button", { name: `${second} options`, exact: true }).click()
      await page.getByRole("menuitem", { name: "Move to top" }).click()
      await expect(page.getByRole("menu")).toHaveCount(0)
      const groups = page.getByRole("list", { name: `${mode} groups, in board order` })
      await expect(groups.locator(":scope > li").first()).toContainText(second)
      await page.getByRole("button", { name: `Take ${line} at ${first} out` }).click()
      await expect(page.getByRole("button", { name: `Show ${line} at ${first} again` })).toBeVisible()
      await page.getByRole("button", { name: `Show ${line} at ${first} again` }).click()
      await expect(list.locator(`[data-search-id="${line}"]`)).toBeVisible()
      await page.getByRole("button", { name: `Take ${second} out` }).click()
      await expect(groups.locator(":scope > li")).toHaveCount(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    })
  }
}
