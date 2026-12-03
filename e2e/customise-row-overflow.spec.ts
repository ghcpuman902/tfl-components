import { expect, test, type Locator } from "@playwright/test"
import { revealEditor } from "./support/customise"

const stopId = "490003112J"

const checkRow = async (row: Locator) => {
  const area = row.locator("[data-route-chip-area]")
  await expect(area.locator("[data-more-routes]")).toBeVisible({ timeout: 30_000 })
  const geometry = await row.evaluate((element) => {
    const area = element.querySelector<HTMLElement>("[data-route-chip-area]")!
    const action = element.querySelector<HTMLElement>("[data-row-action]")!
    const rowBox = element.getBoundingClientRect()
    const areaBox = area.getBoundingClientRect()
    const actionBox = action.getBoundingClientRect()
    const chips = [...area.children].filter((child) => !child.hasAttribute("aria-hidden"))
    return {
      gap: actionBox.left - areaBox.right,
      overflow: element.scrollWidth - element.clientWidth,
      chips: chips.map((chip) => {
        const box = chip.getBoundingClientRect()
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, text: chip.textContent ?? "" }
      }),
      rowLeft: rowBox.left,
      rowRight: rowBox.right,
      areaLeft: areaBox.left,
      areaRight: areaBox.right,
      action: { left: actionBox.left, right: actionBox.right, top: actionBox.top, bottom: actionBox.bottom },
    }
  })
  expect(geometry.gap).toBeGreaterThanOrEqual(8)
  expect(geometry.overflow).toBeLessThanOrEqual(1)
  for (const chip of geometry.chips) {
    expect(chip.left).toBeGreaterThanOrEqual(geometry.rowLeft - 1)
    expect(chip.right).toBeLessThanOrEqual(geometry.rowRight + 1)
    expect(chip.left).toBeGreaterThanOrEqual(geometry.areaLeft - 1)
    expect(chip.right).toBeLessThanOrEqual(geometry.areaRight + 1)
    expect(chip.right <= geometry.action.left || chip.left >= geometry.action.right || chip.bottom <= geometry.action.top || chip.top >= geometry.action.bottom).toBe(true)
  }
  const more = geometry.chips.find((chip) => /^\+\d+$/.test(chip.text.trim()))
  expect(more).toBeDefined()
  return geometry.chips.length - 1 + Number(more!.text.trim().slice(1))
}

for (const width of [390, 1440]) {
  test(`bus chips fit beside actions at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/board#p1=bus&b.stop=${stopId}`)
    const editor = page.getByRole("button", { name: /^(Edit )?Buses$/ }).first()
    await revealEditor(page, editor)
    await editor.click()
    const configured = page.locator(`[data-editor-sheet] [data-search-id="${stopId}"]`).first()
    const total = await checkRow(configured)
    expect(total).toBeGreaterThanOrEqual(8)
    const name = await configured.locator("[data-search-row-name]").innerText()
    if (width === 390) await page.getByRole("button", { name: "Add stops", exact: true }).click()
    await page.getByRole("combobox").last().fill(name.trim())
    const result = page.locator(`[data-search-id="${stopId}"]`).filter({ has: page.locator("[data-chosen-mark]") }).last()
    await expect(result).toBeVisible({ timeout: 30_000 })
    expect(await checkRow(result)).toBe(total)
  })
}
