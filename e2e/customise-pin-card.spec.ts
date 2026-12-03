import { expect, test, type Page } from "@playwright/test"

const openPart = async (page: Page, part: string) => {
  await page.goto(part === "Cycle hire" ? "/board#p1=cycle&c.docks=BikePoints_1" : "/board#stop=940GZZLUBST")
  const editor = page.getByRole("button", { name: new RegExp(`^(Edit )?${part}$`) }).first()
  try {
    await expect(editor).toBeVisible({ timeout: 8_000 })
  } catch {
    await page.getByRole("button", { name: "Customise", exact: true }).click()
    await expect(editor).toBeVisible({ timeout: 20_000 })
  }
  await editor.click()
  await page.locator("[data-editor-sheet]").first().waitFor({ timeout: 30_000 })
}

for (const phone of [true, false]) {
  test.describe(phone ? "touch pin card" : "desktop pin card", () => {
    test.use({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone, isMobile: phone })

    test("adding closes the card until the pin is selected again", async ({ page }) => {
      test.setTimeout(90_000)
      await openPart(page, "Cycle hire")
      if (phone) {
        await page.getByRole("button", { name: "Add docks" }).click()
        const sheet = page.locator('[data-editor-sheet="add"]')
        await expect.poll(async () => {
          return sheet.evaluate((node) => {
            const done = node.querySelector("[data-add-sheet-header] button")?.getBoundingClientRect()
            const field = node.querySelector('[role="combobox"]')?.getBoundingClientRect()
            return done && field ? done.y < field.y : false
          })
        }).toBe(true)
      }
      const map = page.locator('[data-editor-sheet] [data-customise-editor-map]')
      await expect(map).toHaveAttribute("data-map-center", /\d/, { timeout: 60_000 })
      const pins = map.locator("[data-point-id] button")
      await expect(pins.first()).toBeAttached({ timeout: 20_000 })
      const card = map.locator("[data-pin-preview]")
      let id = ""
      for (let i = 0; i < await pins.count(); i++) {
        const marker = pins.nth(i)
        id = (await marker.evaluate((node) => node.closest("[data-point-id]")?.getAttribute("data-point-id"))) ?? ""
        await marker.dispatchEvent("click")
        if (await card.getByRole("button", { name: "Add", exact: true }).isVisible()) break
      }
      const add = card.getByRole("button", { name: "Add", exact: true })
      await expect(add).toBeVisible()
      if (phone) await add.tap()
      else await add.click()
      await expect(card).toHaveCount(0)
      const selectedPin = map.locator(`[data-point-id="${id}"] button`)
      await expect.poll(async () => selectedPin.evaluate((node) => {
        const box = node.getBoundingClientRect()
        return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
      }), { timeout: 20_000 }).toBe(true)
      if (phone) await selectedPin.tap()
      else await selectedPin.click()
      await expect(card.getByRole("button", { name: "Remove", exact: true })).toBeVisible()
    })
  })
}

test("line controls reorder rows and disable at the ends", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPart(page, "Trains")
  const rows = page.getByRole("list", { name: "Lines, in board order" }).locator(":scope > li")
  await expect(rows.nth(1)).toBeVisible()
  const names = () => rows.evaluateAll((items) => items.map((item) =>
    item.querySelector('[aria-label$=" options"]')?.getAttribute("aria-label") ?? ""
  ))
  const [first, second, ...rest] = await names()
  await rows.first().getByRole("button", { name: / options$/ }).click()
  await expect(page.getByRole("menuitem", { name: "Move up" })).toBeDisabled()
  await page.keyboard.press("Escape")
  await rows.last().getByRole("button", { name: / options$/ }).click()
  await expect(page.getByRole("menuitem", { name: "Move down" })).toBeDisabled()
  await page.keyboard.press("Escape")
  await rows.first().getByRole("button", { name: / options$/ }).click()
  await page.getByRole("menuitem", { name: "Move down" }).click()
  await expect.poll(names).toEqual([second, first, ...rest])
})
