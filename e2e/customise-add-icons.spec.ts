import { expect, test, type Locator, type Page } from "@playwright/test"
import { revealEditor } from "./support/customise"

const modes = [
  ["Trains", "#stop=940GZZLUBST", "Add stations"],
  ["Buses", "#p1=bus", "Add stops"],
  ["Cycle hire", "#p1=cycle&c.docks=BikePoints_1", "Add docks"],
  ["River boats", "#p1=river", "Add piers"],
  // Only these two lines: the rest can be added (with every line showing there is no Add lines).
  ["Line status", "#p1=status&s.lines=victoria,northern&s.overview=selection", "Add lines"],
] as const

const openMode = async (page: Page, mode: string, hash: string) => {
  await page.goto("about:blank")
  await page.goto(`/board${hash}`)
  const editor = page.getByRole("button", { name: new RegExp(`^(Edit )?${mode}$`) }).first()
  await revealEditor(page, editor)
  await editor.click()
}

const iconLayout = (button: Locator) => button.evaluate((node) => {
  const icon = node.querySelector("svg")
  const text = [...node.childNodes].find((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim())
  if (!icon || !text) return null
  const range = document.createRange()
  range.selectNodeContents(text)
  const iconBox = icon.getBoundingClientRect()
  const labelBox = range.getBoundingClientRect()
  return {
    width: iconBox.width,
    height: iconBox.height,
    gap: labelBox.left - iconBox.right,
    aligned: Math.abs((iconBox.top + iconBox.bottom) / 2 - (labelBox.top + labelBox.bottom) / 2) < 2,
    singleLine: range.getClientRects().length === 1,
  }
})

test("all mode Add buttons and the pin card share icon sizing and spacing", async ({ page }) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 390, height: 844 })
  let reference: Awaited<ReturnType<typeof iconLayout>>
  for (const [mode, hash, label] of modes) {
    await openMode(page, mode, hash)
    const button = page.getByRole("button", { name: label, exact: true })
    await expect(button.locator("svg.lucide-search")).toHaveCount(1)
    const layout = await iconLayout(button)
    expect(layout).toEqual({ width: 16, height: 16, gap: 6, aligned: true, singleLine: true })
    reference = layout
    if (mode !== "Cycle hire") continue
    await button.click()
    const map = page.locator('[data-editor-sheet] [data-customise-editor-map]')
    const pins = map.locator("[data-point-id] button")
    await expect(pins.first()).toBeAttached({ timeout: 30_000 })
    const add = map.locator("[data-pin-preview]").getByRole("button", { name: "Add", exact: true })
    for (let i = 0; i < await pins.count(); i++) {
      await pins.nth(i).dispatchEvent("click")
      if (await add.isVisible()) break
    }
    await expect(add).toBeVisible()
    await expect(add.locator("svg.lucide-plus")).toHaveCount(1)
    expect(await iconLayout(add)).toEqual(reference)
  }
})
