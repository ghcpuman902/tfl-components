import { expect, test } from "@playwright/test"

/**
 * The landing page keeps the picked stop in the URL (the Board's hash format),
 * so a refresh stays on that stop. Bare `/` is still King's Cross. Back and
 * forward return to the previous stop.
 */

const field = (page: import("@playwright/test").Page) =>
  page.getByPlaceholder("Station, stop or postcode").locator("visible=true")

const pickStop = async (
  page: import("@playwright/test").Page,
  query: string,
  optionName: RegExp
) => {
  const input = field(page)
  await expect(input).toBeVisible({ timeout: 30_000 })
  await expect(async () => {
    await input.tap()
    await expect(page.locator("[data-search-map]")).toBeVisible({
      timeout: 2_000,
    })
  }).toPass({ timeout: 30_000 })
  await input.fill("")
  await input.pressSequentially(query, { delay: 50 })
  const option = page.getByRole("option", { name: optionName }).first()
  await expect(option).toBeVisible({ timeout: 20_000 })
  await option.click()
}

test.describe("landing URL state", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    colorScheme: "light",
    hasTouch: true,
  })

  test("a bare / shows King's Cross", async ({ page }) => {
    await page.goto("/")
    await expect(field(page)).toBeVisible({ timeout: 30_000 })
    await expect(page.locator("[data-slot=arrivals-board]")).toContainText(
      /King's X St\. Pancras|King's Cross/,
      { timeout: 30_000 }
    )
    expect(new URL(page.url()).hash).toBe("")
  })

  test("search, pick a stop, reload, and the same stop still shows", async ({
    page,
  }) => {
    await page.goto("/")
    await pickStop(page, "Blackhorse", /Blackhorse Road/)
    await expect(page.locator("[data-slot=arrivals-board]")).toContainText(
      /Blackhorse Road/,
      { timeout: 30_000 }
    )
    const hash = new URL(page.url()).hash
    expect(hash).toMatch(/stop=/)
    expect(hash).toMatch(/stopName=Blackhorse/)

    await page.reload({ waitUntil: "domcontentloaded" })
    // For a moment after a reload the default board and the picked one are both in the page.
    await expect(
      page.locator("[data-slot=arrivals-board]", { hasText: /Blackhorse Road/ })
    ).toHaveCount(1, { timeout: 30_000 })
    expect(new URL(page.url()).hash).toBe(hash)
  })

  test("back and forward return to the previous stop", async ({ page }) => {
    await page.goto("/")
    await expect(page.locator("[data-slot=arrivals-board]")).toContainText(
      /King's X St\. Pancras|King's Cross/,
      { timeout: 30_000 }
    )
    await pickStop(page, "Blackhorse", /Blackhorse Road/)
    await expect(page.locator("[data-slot=arrivals-board]")).toContainText(
      /Blackhorse Road/,
      { timeout: 30_000 }
    )

    await page.goBack()
    await expect(page.locator("[data-slot=arrivals-board]")).toContainText(
      /King's X St\. Pancras|King's Cross/,
      { timeout: 30_000 }
    )
    expect(new URL(page.url()).hash).toBe("")

    await page.goForward()
    await expect(page.locator("[data-slot=arrivals-board]")).toContainText(
      /Blackhorse Road/,
      { timeout: 30_000 }
    )
    expect(new URL(page.url()).hash).toMatch(/stop=/)
    expect(new URL(page.url()).hash).toMatch(/stopName=Blackhorse/)
  })
})
