import { expect, type Locator, type Page } from "@playwright/test"

/**
 * Brings a Customise part button into view. The phone opens Customise by itself a
 * moment after load, and a click before hydration does nothing, so: give the
 * automatic open its moment, then click Customise only if it is not open already
 * (a second click would close it).
 */
export const revealEditor = async (page: Page, editor: Locator) => {
  await editor.waitFor({ state: "visible", timeout: 5_000 }).catch(() => {})
  await expect(async () => {
    if (!(await editor.isVisible())) {
      const customise = page.getByRole("button", { name: "Customise", exact: true })
      if ((await customise.getAttribute("aria-expanded")) !== "true") await customise.click()
    }
    await expect(editor).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
}
