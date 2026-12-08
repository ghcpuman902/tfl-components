import { expect, test, type Locator, type Page } from "@playwright/test"
import { revealEditor } from "./support/customise"

const checkMenu = async (page: Page, rows: Locator) => {
  await expect(rows.first()).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => rows.count()).toBeGreaterThan(1)
  await expect(rows.first().locator("[data-dock-skeleton]")).toHaveCount(0, { timeout: 30_000 })
  await expect(rows.nth(1).locator("[data-dock-skeleton]")).toHaveCount(0, { timeout: 30_000 })
  // A row whose name has not arrived yet is labelled "this pier" or "this dock": wait for the real name.
  for (const row of [rows.first(), rows.nth(1)])
    await expect(row.getByRole("button", { name: / options$/ })).not.toHaveAttribute("aria-label", /^this /, { timeout: 30_000 })
  // A stable word of the row (its first non-numeric line), checked again after the move.
  const label = (await rows.first().innerText()).split("\n").map((line) => line.trim()).find((line) => line && !/^\d+$/.test(line)) ?? ""
  const optionsLabel = (await rows.first().getByRole("button", { name: / options$/ }).getAttribute("aria-label")) ?? ""
  expect(label || optionsLabel).toBeTruthy()
  const first = rows.first().getByRole("button", { name: / options$/ })
  if (page.viewportSize()?.width === 1440) {
    await first.hover()
    await expect(page.getByRole("tooltip")).toHaveText(optionsLabel)
  }
  await first.click()
  const menu = page.getByRole("menu")
  await expect(menu.getByRole("menuitem", { name: "Move to top" })).toBeDisabled()
  await expect(menu.getByRole("menuitem", { name: "Move up" })).toBeDisabled()
  await expect(menu.getByRole("menuitem", { name: "Move down" })).toBeEnabled()
  await page.keyboard.press("Escape")
  await expect(first).toBeFocused()
  await first.click()
  await expect(menu.getByRole("menuitem", { name: "Move down" })).toBeVisible()
  await page.keyboard.press("Escape")
  await first.press("Enter")
  await expect(menu.getByRole("menuitem", { name: "Move down" })).toBeVisible()
  // Opened from the keyboard, the first enabled item (here Move down) already has focus.
  await expect(menu.getByRole("menuitem", { name: "Move down" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(first).toBeFocused()
  await first.press("Space")
  await expect(menu.getByRole("menuitem", { name: "Move down" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(menu).toBeHidden()
  await rows.last().getByRole("button", { name: / options$/ }).click()
  await expect(menu.getByRole("menuitem", { name: "Move down" })).toBeDisabled()
  await expect(menu.getByRole("menuitem", { name: "Move up" })).toBeEnabled()
  await expect(menu.getByRole("menuitem", { name: "Move to top" })).toBeEnabled()
  await page.keyboard.press("Escape")
  await expect(menu).toBeHidden()
  await first.click()
  await menu.getByRole("menuitem", { name: "Move down" }).click()
  if (label) await expect(rows.nth(1)).toContainText(label)
  else await expect(rows.nth(1).getByRole("button", { name: optionsLabel })).toBeVisible()
}

const openParts = async (page: Page, hash: string) => {
  await page.goto(`/board${hash}`)
  const part = page.locator('[data-panel]').first()
  await revealEditor(page, part)
}

for (const width of [390, 1440]) {
  test.describe(`more menus at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    test("parts", async ({ page }) => {
      await openParts(page, "#stop=940GZZLUOXC&p1=rail,bus,status,river")
      const rows = page.locator('li[data-panel]').filter({ has: page.getByRole("button", { name: / options$/ }) })
      await checkMenu(page, rows)
    })

    for (const item of [
      { part: "Trains", hash: "#stop=940GZZLUOXC&p1=rail&a.more=940GZZLUGPK", list: "Stations, in board order" },
      { part: "Line status", hash: "#p1=status&s.lines=victoria,northern", list: "Line status order" },
      { part: "River boats", hash: "#p1=river&r.stop=930GBSE,930GNEL", list: "Piers, in board order" },
      { part: "Buses", hash: "#stop=940GZZLUOXC&p1=bus&b.stop=490000173RC", list: /^Routes at .*, in board order$/ },
      { part: "Cycle hire", hash: "#p1=cycle&c.docks=BikePoints_116,BikePoints_6", list: "Docks, in board order" },
    ]) {
      test(item.part, async ({ page }) => {
        await openParts(page, item.hash)
        await page.getByRole("button", { name: new RegExp(`^(Edit )?${item.part}$`) }).first().click()
        await checkMenu(page, page.getByRole("list", { name: item.list }).first().locator(":scope > li"))
      })
    }
  })
}
