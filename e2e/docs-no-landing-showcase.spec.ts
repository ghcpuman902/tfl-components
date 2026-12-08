import { expect, test } from "@playwright/test"

/** Get started is docs only; the old landing showcase belongs nowhere on it. */
test("/docs does not render the old landing showcase", async ({ page }) => {
  await page.goto("/docs")
  await expect(
    page.getByRole("heading", { level: 1 }).first()
  ).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole("region", { name: "Showcase" })).toHaveCount(0)
  await expect(page.getByText("Know when to leave")).toHaveCount(0)
})
