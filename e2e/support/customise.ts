import { expect, type Locator, type Page } from "@playwright/test"

/** Waits for the map bounds and zoom to stop changing. */
export const waitForMapSettled = async (map: Locator) => {
  await expect(async () => {
    const read = () => map.evaluate((el) => [
      el.getAttribute("data-map-bounds"),
      el.getAttribute("data-map-zoom"),
    ])
    const before = await read()
    expect(before[0]).not.toBeNull()
    expect(before[1]).not.toBeNull()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(await read()).toEqual(before)
  }).toPass({ timeout: 10_000 })
}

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
