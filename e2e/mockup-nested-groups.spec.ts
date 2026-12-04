import { expect, test } from "@playwright/test"

for (const width of [390, 1440]) {
  test(`nested station groups at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/drafts/customise-nested-groups")

    const panel = page.locator('[data-mockup="nested-groups"]')
    await expect(panel).toBeVisible()
    await expect(panel.getByText("Oxford Circus", { exact: true })).toBeVisible()
    await expect(panel.getByText("Green Park", { exact: true })).toBeVisible()
    await expect(panel.locator("[data-line-row]")).toHaveCount(6)
    await expect(panel.getByRole("list", { name: "Oxford Circus lines" }).locator("[data-line-row]")).toHaveCount(3)
    await expect(panel.getByRole("list", { name: "Green Park lines" }).locator("[data-line-row]")).toHaveCount(3)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  })
}
