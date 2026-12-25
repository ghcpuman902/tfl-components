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
  // The probe stops the map before MapLibre starts, so no map canvas is ever made.
  await expect(page.locator(".maplibregl-canvas")).toHaveCount(0)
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

for (const [part, add, section] of [
  ["Buses", undefined, 'section[aria-labelledby="customise-bus-stops"]'],
  ["River boats", "Add River boats to the board", '[aria-label="Piers, in board order"]'],
  ["Cycle hire", "Add Cycle hire to the board", 'section[aria-labelledby="customise-cycle-docks"]'],
] as const) {
  test(`${part} editor without WebGL opens with the map note, and still adds and removes from its nearby list`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: 1440, height: 900 })
    await openEditor(page, part, add)
    await expect(page.locator(`${sheet} [data-map-unavailable]`).first()).toBeVisible({ timeout: 30_000 })
    await noCrash(page)

    const chosen = page.locator(`${sheet} ${section} [data-search-id]`)
    const before = await chosen.count()
    const nearby = page.locator(`${sheet} [data-nearby-list]`)
    await expect(nearby.locator("li").first()).toBeVisible({ timeout: 30_000 })
    if (part === "Cycle hire") {
      // A nearby dock row is one button that adds the dock.
      await nearby.locator("li button").first().click()
      await expect(chosen).toHaveCount(before + 1)
      await chosen.first().getByRole("button", { name: /^Take .* out$/ }).click()
    } else {
      const candidate = nearby.locator("[data-search-id]").filter({ has: page.locator("[data-add-mark]") }).first()
      await expect(candidate).toBeVisible({ timeout: 30_000 })
      const id = await candidate.getAttribute("data-search-id")
      await candidate.locator("button").first().click()
      await expect(nearby.locator(`[data-search-id="${id}"] [data-chosen-mark]`)).toBeVisible()
      await expect(chosen).toHaveCount(before + 1)
      await page.locator(`${sheet} ${section} [data-search-id="${id}"]`).getByRole("button", { name: /^(Remove|Take) / }).click()
    }
    await expect(chosen).toHaveCount(before)
    await noCrash(page)
  })
}

test("Line status editor without WebGL opens with the map note, and still hides and shows a line", async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openEditor(page, "Line status")
  await expect(page.locator(`${sheet} [data-map-unavailable]`).first()).toBeVisible({ timeout: 30_000 })
  await noCrash(page)

  const row = page.locator(`${sheet} [data-network-lines] [data-status-line]`).filter({ has: page.locator("[data-chosen-mark]") }).first()
  await expect(row).toBeVisible({ timeout: 30_000 })
  const id = await row.getAttribute("data-status-line")
  const line = page.locator(`${sheet} [data-network-lines] [data-status-line="${id}"]`)
  await line.getByRole("button").click()
  await expect(line.locator("[data-add-mark]")).toBeVisible()
  await line.getByRole("button").click()
  await expect(line.locator("[data-chosen-mark]")).toBeVisible()
  await noCrash(page)
})
