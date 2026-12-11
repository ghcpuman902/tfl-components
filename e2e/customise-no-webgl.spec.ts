import { expect, test, type Page } from "@playwright/test"
import { revealEditor } from "./support/customise"

const sheet = "[data-editor-sheet]"

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: never[]) {
      if (/^(experimental-)?webgl2?$/.test(type)) return null
      return getContext.call(this, type, ...rest)
    } as typeof getContext
  })
})

const openEditor = async (page: Page, part: string, add?: string) => {
  await page.goto("/board#stop=940GZZLUOXC&a.more=940GZZLUGPK")
  const editor = page.getByRole("button", { name: new RegExp(`^(Edit )?${part}$`) }).first()
  await revealEditor(page, editor)
  if (add && !(await editor.isVisible())) await page.getByRole("button", { name: add, exact: true }).click()
  await editor.click()
  await expect(page.locator(sheet).last()).toBeVisible()
}

const noCrash = async (page: Page) => {
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toHaveCount(0)
  await expect(page.locator(sheet).last()).toBeVisible()
}

for (const width of [1440, 390]) {
  test(`Trains editor without WebGL still searches, adds and removes a station at ${width}px`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width, height: 900 })
    await openEditor(page, "Trains")
    if (width === 390) await page.getByRole("button", { name: "Add stations", exact: true }).click()
    await expect(page.locator(`${sheet} [data-map-unavailable]`).first()).toBeVisible()
    await noCrash(page)

    await page.locator(`${sheet} [role=combobox]`).first().fill("High")
    const rows = page.locator(`${sheet} [data-search-results=contained] [role=option]`)
    await expect(rows.nth(1)).toBeVisible({ timeout: 30_000 })
    await rows.first().click()
    if (width === 390) await page.keyboard.press("Escape")
    const stations = page.getByRole("list", { name: "Stations, in board order" }).getByRole("listitem")
    await expect(stations).toHaveCount(3)
    await stations.last().getByRole("button", { name: /^Take .* out$/ }).click()
    await expect(stations).toHaveCount(2)
    await noCrash(page)
  })
}

for (const [part, add] of [
  ["Buses", undefined],
  ["Line status", undefined],
  ["River boats", "Add River boats to the board"],
  ["Cycle hire", "Add Cycle hire to the board"],
] as const) {
  test(`${part} editor without WebGL opens with the map note instead of the error page`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: 1440, height: 900 })
    await openEditor(page, part, add)
    await expect(page.locator(`${sheet} [data-map-unavailable]`).first()).toBeVisible({ timeout: 30_000 })
    await noCrash(page)
  })
}
