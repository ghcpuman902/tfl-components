import { expect, test, type Page } from "@playwright/test"

const KEY_PROMPT = "Live arrivals for this stop use your TfL API key."

const inspector = (page: Page) =>
  page
    .locator("article")
    .filter({ has: page.getByRole("heading", { level: 2 }) })

for (const { width, colorScheme } of [
  { width: 1440, colorScheme: "light" },
  { width: 390, colorScheme: "dark" },
] as const) {
  test.describe(`${width}px ${colorScheme}`, () => {
    test.use({ viewport: { width, height: 900 }, colorScheme })

    test("station clicks hold the arrivals loading board, never the key prompt", async ({
      page,
    }) => {
      await page.goto("/docs/explorer/points/tube-rail")
      const list = page.getByRole("listbox")
      await expect(list).toBeVisible()
      await expect(
        inspector(page).locator('[data-slot="arrivals-board"]').first()
      ).toBeVisible()

      // Hold every server action so the seed arrivals stream visibly.
      await page.route("**/*", async (route) => {
        if (route.request().headers()["next-action"]) {
          await new Promise((resolve) => setTimeout(resolve, 2_000))
        }
        await route.fallback()
      })
      await page.evaluate((text) => {
        const seen = { prompt: false }
        Reflect.set(window, "keyPromptSeen", seen)
        const check = () => {
          for (const node of document.querySelectorAll("article")) {
            if (node.textContent?.includes(text)) seen.prompt = true
          }
        }
        new MutationObserver(check).observe(document.body, {
          subtree: true,
          childList: true,
          characterData: true,
        })
      }, KEY_PROMPT)

      const options = list.getByRole("option")
      for (const index of [1, 2]) {
        const option = options.nth(index)
        const name = await option.getAttribute("aria-label")
        await option.click()
        // Identity paints at once; Preview holds the board's loading state.
        await expect(
          inspector(page).getByRole("heading", { level: 2 }).first()
        ).toHaveText(name!, { timeout: 1_000 })
        await expect(
          inspector(page).locator(
            '[data-slot="arrivals-board"][aria-busy="true"]'
          )
        ).not.toHaveCount(0, { timeout: 1_000 })
        await expect(
          inspector(page).locator(
            '[data-slot="arrivals-board"][aria-busy="true"]'
          )
        ).toHaveCount(0, { timeout: 15_000 })
      }

      expect(
        await page.evaluate(
          () =>
            (Reflect.get(window, "keyPromptSeen") as { prompt: boolean }).prompt
        )
      ).toBe(false)
    })
  })
}
