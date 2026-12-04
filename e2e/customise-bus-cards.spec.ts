import { expect, test } from "@playwright/test"

const stops = [
  { id: "490000173RF", letter: "RF" },
  { id: "490000173RC", letter: "RC" },
  { id: "490000173RG", letter: "RG" },
]
const ids = stops.map((stop) => stop.id)
const hash = `#stop=940GZZLUOXC&p1=bus&b.stop=${ids.join(",")}`

test("shows a card for each chosen bus stop in order", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/board/view${hash}`)
  const cards = page.locator("[data-bus-stop-card]")
  await expect(cards).toHaveCount(3, { timeout: 30_000 })
  for (const [index, { id, letter }] of stops.entries()) {
    const card = cards.nth(index)
    await expect(card).toHaveAttribute("data-bus-stop-card", id)
    await expect(card).toContainText(/Oxford Circus/i, { timeout: 30_000 })
    await expect(card).not.toContainText(id)
    await expect(card.locator(`[aria-label="Stop ${letter}"]`)).toHaveText(letter)
  }
})

for (const width of [390, 1440]) {
  test(`bus card identity and direction stay together at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/board/view${hash}`)
    const cards = page.locator("[data-bus-stop-card]")
    await expect(cards).toHaveCount(3, { timeout: 30_000 })
    for (const [index, { letter }] of stops.entries()) {
      const card = cards.nth(index)
      const direction = card.locator("[data-stop-context]")
      await expect(card.getByRole("heading", { level: 2 })).not.toHaveText(/^490\d+/)
      await expect(card.locator(`[aria-label="Stop ${letter}"]`)).toBeVisible({ timeout: 30_000 })
      await expect(direction).toContainText(/towards/i, { timeout: 30_000 })
      await expect(direction).not.toContainText(" Or ")
      await expect(direction.locator("xpath=preceding-sibling::*[1]").getByRole("heading", { level: 2 })).toBeVisible()
    }
  })
}
