import { expect, test, type Locator } from "@playwright/test"
import { revealEditor } from "./support/customise"
import { oxfordHash, oxfordStops } from "./support/oxford-circus"

const details = async (row: Locator) => {
  const chips = await row.locator('[data-route-chip-area] > [aria-label^="Route "], [data-route-chip-area] > [data-more-routes]').allInnerTexts()
  const towards = await row.locator("[data-search-row-detail]").innerText()
  return { chips: chips.map((text) => text.trim()), towards: towards.replace(/\s+/g, " ").trim() }
}

const stableDetails = async (row: Locator) => {
  await expect(row.locator("[data-search-row-detail]")).toBeVisible({ timeout: 30_000 })
  let stable: Awaited<ReturnType<typeof details>> | undefined
  await expect.poll(async () => {
    const first = await details(row)
    await new Promise((resolve) => setTimeout(resolve, 1000))
    const second = await details(row)
    if (first.chips.length && first.towards && JSON.stringify(first) === JSON.stringify(second)) {
      stable = second
      return true
    }
    return false
  }, { timeout: 30_000 }).toBe(true)
  return stable!
}

for (const width of [390, 1440]) {
  test(`bus stop details match in nearby and search rows at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/board${oxfordHash}`)
    const editor = page.getByRole("button", { name: /^(Edit )?Buses$/ }).first()
    await revealEditor(page, editor)
    await editor.click()
    const configured = page.locator("[data-editor-sheet] section[aria-labelledby=customise-bus-stops]")
    const configuredDetails = await Promise.all(oxfordStops.map((id) =>
      stableDetails(configured.locator(`[data-search-id="${id}"]`).first())
    ))
    if (width === 390) await page.getByRole("button", { name: "Add stops", exact: true }).click()
    const nearby = page.locator("[data-nearby-list]")
    const nearbyDetails = await Promise.all(oxfordStops.map((id) =>
      stableDetails(nearby.locator(`[data-search-id="${id}"]`).first())
    ))
    await page.getByRole("combobox").last().fill("Oxford Circus")
    const results = page.locator("[data-search-results=contained]")
    const searchDetails = await Promise.all(oxfordStops.map((id) =>
      stableDetails(results.locator(`[data-search-id="${id}"]`).first())
    ))
    for (const [index, result] of searchDetails.entries()) {
      // Same routes, in the same order, and the same +N overflow count — not just the same towards.
      expect(result.chips, `visible chips and +N for ${oxfordStops[index]}`).toEqual(nearbyDetails[index]?.chips)
      expect(result.towards, `towards for ${oxfordStops[index]}`).toBe(nearbyDetails[index]?.towards)
      expect(result.towards).toBe(configuredDetails[index]?.towards)
      const overflow = (chips: string[]) => chips.find((chip) => chip.startsWith("+")) ?? ""
      expect(overflow(result.chips), `+N overflow for ${oxfordStops[index]}`).toBe(overflow(nearbyDetails[index]?.chips ?? []))
    }
  })
}
