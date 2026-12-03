import { expect, test, type Locator } from "@playwright/test"
import { revealEditor } from "./support/customise"
import { expectConsistentOxfordNames, fixtureOxfordNames, oxfordNames } from "./support/oxford-circus"

const stops = [
  { id: "490000173RF", letter: "RF" },
  { id: "490000173RC", letter: "RC" },
  { id: "490000173RG", letter: "RG" },
]
const hash = `#stop=940GZZLUOXC&p1=bus&b.stop=${stops.map(({ id }) => id).join(",")}`

const paintedName = async (name: Locator) => {
  await expect(name).toBeVisible({ timeout: 30_000 })
  return (await name.innerText()).replace(/\s+/g, " ").trim()
}

const checkNames = (names: string[]) => {
  for (const name of names) {
    expect(name).toMatch(/^Oxford Circus\b/i)
    expect(name).toContain("/")
    expect(name).not.toMatch(/^Oxford Circus$/i)
  }
  expect(names[1]).toBe(names[2])
}

for (const width of [390, 1440]) {
  test(`Oxford Circus names agree across Customise and board at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await fixtureOxfordNames(page)
    await page.goto(`/board${hash}`)
    const editor = page.getByRole("button", { name: /^(Edit )?Buses$/ }).first()
    await revealEditor(page, editor)
    const part = page.locator('[data-panel="bus"]')
    const summary = await Promise.all(stops.map(async ({ letter }) => {
      const row = part.locator(`[aria-label$=", stop ${letter}"]`)
      return paintedName(row.locator('[aria-hidden="true"]').first())
    }))
    checkNames(summary)
    await editor.click()
    const configured = await Promise.all(stops.map(({ id }) =>
      paintedName(page.locator(`[data-editor-sheet] [data-search-id="${id}"] [data-search-row-name]`).first())
    ))
    checkNames(configured)

    if (width === 390) await page.getByRole("button", { name: "Add stops", exact: true }).click()
    const nearby = await oxfordNames(page.locator("[data-nearby-list]"))
    expectConsistentOxfordNames(nearby)
    await page.getByRole("combobox").last().fill("Oxford Circus")
    const results = await Promise.all(stops.map(async ({ id }) => {
      const name = page.locator(`[data-search-results=contained] [data-search-id="${id}"] [data-search-row-name]`).first()
      await expect(name).toContainText("/", { timeout: 30_000 })
      return paintedName(name)
    }))
    checkNames(results)
    expectConsistentOxfordNames(results)
    expect(results).toEqual(nearby)

    await page.goto(`/board/view${hash}`)
    const cards = await Promise.all(stops.map(({ id }) =>
      paintedName(page.locator(`[data-bus-stop-card="${id}"]`).getByRole("heading").first())
    ))
    checkNames(cards)
  })
}
