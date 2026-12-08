import { expect, test } from "@playwright/test"

/**
 * Interchange ids (`HUBKGX`) are internal. A link that carries one still
 * works, but the address bar, Share link and Open Board link name the station.
 */

test.describe("board hub ids", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("/board/view rewrites a hub stop to its station", async ({ page }) => {
    await page.goto("/board/view#stop=HUBKGX")
    await expect(page.locator("[data-slot=arrivals-board]").first()).toContainText(
      /King's X St\. Pancras|King's Cross/,
      { timeout: 30_000 }
    )
    await expect(page).toHaveURL(/#stop=/)
    await expect(page).not.toHaveURL(/HUB/i)
  })

  test("/board Open Board link carries the station, not the hub", async ({
    page,
  }) => {
    // Open Board is the phone footer link; from md up there is no such link.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/board#stop=HUBVIC")
    const open = page.getByRole("link", { name: "Open Board" }).first()
    await expect(open).toHaveAttribute("href", /stop=/, { timeout: 30_000 })
    await expect(open).not.toHaveAttribute("href", /HUB/i)
  })
})
