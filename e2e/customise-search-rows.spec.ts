import { expect, test, type Locator, type Page } from "@playwright/test"
import { revealEditor } from "./support/customise"
import { expectConsistentOxfordNames, fixtureOxfordNames, oxfordHash, oxfordNames } from "./support/oxford-circus"

const openEditor = async (page: Page, mode: "Buses" | "River boats", phone: boolean) => {
  await page.goto("/board")
  const editor = page.getByRole("button", { name: new RegExp(`^(Edit )?${mode}$`) }).first()
  await revealEditor(page, editor)
  await editor.click()
  if (phone) await page.getByRole("button", { name: mode === "Buses" ? "Add stops" : "Add piers", exact: true }).click()
}

const measure = (row: Locator) => row.evaluate((element) => {
  const name = element.querySelector<HTMLElement>("[data-search-row-name]")!
  const letter = element.querySelector<HTMLElement>("[data-search-row-letter]")
  const top = element.querySelector<HTMLElement>("[data-search-row-top]")!
  const detail = element.querySelector<HTMLElement>("[data-search-row-detail]")
  const box = element.getBoundingClientRect()
  const nameBox = name.getBoundingClientRect()
  return {
    name: name.innerText.trim(), height: box.height,
    letterOffset: letter ? letter.getBoundingClientRect().left - nameBox.right : null,
    nameCenter: (nameBox.top + nameBox.bottom) / 2 - (box.top + box.bottom) / 2,
    detail: detail?.innerText ?? "",
    detailWidth: detail?.getBoundingClientRect().width ?? 0,
    topWidth: top.getBoundingClientRect().width,
  }
})

for (const width of [1440, 390]) {
  for (const mode of ["Buses", "River boats"] as const) {
    test(`${mode} keeps discovery rows on focus at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await openEditor(page, mode, width === 390)
      const nearby = page.locator("[data-nearby-list] [data-search-id]")
      await expect(nearby.first()).toBeVisible({ timeout: 30_000 })
      const count = mode === "Buses" ? 3 : 1
      await expect.poll(() => nearby.count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(count)
      const rows = []
      for (let i = 0; i < count; i++) {
        const row = nearby.nth(i)
        rows.push({ id: await row.getAttribute("data-search-id"), before: await measure(row) })
      }
      await page.getByRole("combobox").last().focus()
      for (const { id, before } of rows) {
        const row = page.locator(`[data-nearby-list] [data-search-id="${id}"]`).filter({ has: page.locator('[data-search-row-name]') })
        await expect(row).toBeVisible({ timeout: 30_000 })
        const after = await measure(row)
        expect(after.name).toBe(before.name)
        expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1)
        if (before.letterOffset !== null && after.letterOffset !== null) {
          expect(before.letterOffset).toBeLessThanOrEqual(24)
          expect(Math.abs(after.letterOffset - before.letterOffset)).toBeLessThanOrEqual(2)
        }
        for (const value of [before, after]) {
          if (value.detail) expect(value.detailWidth).toBeGreaterThanOrEqual(value.topWidth - 2)
          else if (mode === "River boats") expect(Math.abs(value.nameCenter)).toBeLessThanOrEqual(2)
        }
        if (mode === "River boats") expect(before.detail).toMatch(/^towards /)
      }
    })
  }
}

test("bus route chips leave room for the stop name", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openEditor(page, "Buses", false)
  const rows = page.locator("[data-nearby-list] [data-search-id]")
  await expect(rows.first()).toBeVisible({ timeout: 30_000 })
  for (const row of await rows.all()) {
    const top = row.locator("[data-search-row-top]")
    const chips = top.locator(":scope > span:last-child")
    const name = top.locator("[data-search-row-name]")
    const letter = top.locator("[data-search-row-letter]")
    const [topBox, chipsBox, nameBox, letterBox] = await Promise.all([
      top.boundingBox(), chips.boundingBox(), name.boundingBox(), letter.boundingBox(),
    ])
    expect(topBox).not.toBeNull()
    expect(chipsBox).not.toBeNull()
    expect(nameBox).not.toBeNull()
    if (!topBox || !chipsBox || !nameBox) continue
    expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(chipsBox.x + 1)
    if (letterBox) expect(letterBox.x + letterBox.width).toBeLessThanOrEqual(chipsBox.x + 1)
    const naturalWidth = await name.evaluate((element) => {
      const clone = element.cloneNode(true) as HTMLElement
      clone.style.cssText = "position:fixed;width:max-content;max-width:none;visibility:hidden"
      element.parentElement!.appendChild(clone)
      const width = clone.getBoundingClientRect().width
      clone.remove()
      return width
    })
    const available = topBox.width - (letterBox?.width ?? 0) - 44
    expect(nameBox.width + 2).toBeGreaterThanOrEqual(Math.min(naturalWidth / 2, available))
  }
})

for (const width of [390, 1440]) {
  test(`Oxford Circus names stay the same in nearby and search lists at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await fixtureOxfordNames(page)
    await page.goto(`/board${oxfordHash}`)
    const editor = page.getByRole("button", { name: /^(Edit )?Buses$/ }).first()
    await revealEditor(page, editor)
    await editor.click()
    if (width === 390) await page.getByRole("button", { name: "Add stops", exact: true }).click()
    const nearby = await oxfordNames(page.locator("[data-nearby-list]"))
    expectConsistentOxfordNames(nearby)
    const field = page.getByRole("combobox").last()
    await field.fill("Oxford Circus")
    const results = await oxfordNames(page.locator("[data-search-results=contained]"))
    expectConsistentOxfordNames(results)
    expect(results).toEqual(nearby)
    await field.fill("")
    expect(await oxfordNames(page.locator("[data-nearby-list]"))).toEqual(nearby)
  })
}
