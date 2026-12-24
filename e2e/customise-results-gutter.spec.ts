import { expect, test, type Locator, type Page } from "@playwright/test"
import { revealEditor } from "./support/customise"

test.use({ viewport: { width: 1440, height: 900 } })

// A classic scrollbar reserves a gutter; it must leave the rows centred in the card.
for (const query of ["High", "Oxford Circus"]) {
  test(`search results sit evenly between the card edges for "${query}"`, async ({ page }) => {
    await page.goto("/board")
    const editor = page.getByRole("button", { name: /^(Edit )?Trains$/ }).first()
    await revealEditor(page, editor)
    await editor.click()
    await page.locator("[data-editor-sheet] [role=combobox]").first().fill(query)
    const results = page.locator("[data-editor-sheet] [data-search-results=contained]")
    await expect(results.locator("[role=option]").first()).toBeVisible({ timeout: 30_000 })

    const insets = await results.evaluate((card) => {
      const box = card.getBoundingClientRect()
      return [...card.querySelectorAll("[role=option]")].map((row) => {
        const at = row.getBoundingClientRect()
        return { left: at.left - box.left, right: box.right - at.right }
      })
    })
    expect(insets.length).toBeGreaterThan(0)
    for (const { left, right } of insets) expect(Math.abs(left - right)).toBeLessThanOrEqual(1)
  })
}

const openResults = async (page: Page, query: string) => {
  await page.goto("/board")
  const editor = page.getByRole("button", { name: /^(Edit )?Trains$/ }).first()
  await revealEditor(page, editor)
  await editor.click()
  const field = page.locator("[data-editor-sheet] [role=combobox]").first()
  await field.fill(query)
  const results = page.locator("[data-editor-sheet] [data-search-results=contained]")
  await expect(results.locator("[role=option]").first()).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => results.evaluate((element) => element.scrollHeight - element.clientHeight), { timeout: 30_000 }).toBeGreaterThan(1)
  return { field, results }
}

/** Where the lit option sits inside the results scroller, in px from its top and bottom edges. */
const activeOptionBounds = (results: Locator) =>
  results.evaluate((scroller) => {
    const option = scroller.querySelector("[role=option][aria-selected=true]")
    if (!option) return null
    const box = scroller.getBoundingClientRect()
    const at = option.getBoundingClientRect()
    return { top: at.top - box.top, bottom: box.bottom - at.bottom }
  })

const expectActiveInView = async (results: Locator, step: string) => {
  await expect(results.locator("[role=option][aria-selected=true]")).toHaveCount(1)
  await expect.poll(async () => (await activeOptionBounds(results))?.top ?? -Infinity, { message: step }).toBeGreaterThanOrEqual(-1)
  const bounds = await activeOptionBounds(results)
  expect(bounds!.bottom, step).toBeGreaterThanOrEqual(-1)
}

test("arrow, Home and End keys scroll the lit result into view", async ({ page }) => {
  test.setTimeout(90_000)
  const { field, results } = await openResults(page, "Street")
  // The list starts capped ("All N stations"); show every match so it runs past the visible area.
  const all = results.getByRole("button", { name: /^All \d+ (stations|stops)$/ })
  if (await all.count()) await all.click()
  await expect.poll(() => results.locator("[role=option]").count()).toBeGreaterThan(8)
  const count = await results.locator("[role=option]").count()
  for (let step = 0; step < count + 2; step++) {
    await field.press("ArrowDown")
    await expectActiveInView(results, `after ArrowDown #${step + 1}`)
  }
  expect(await results.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await field.press("Home")
  await expectActiveInView(results, "after Home")
  await field.press("End")
  await expectActiveInView(results, "after End")
  for (let step = 0; step < count + 2; step++) {
    await field.press("ArrowUp")
    await expectActiveInView(results, `after ArrowUp #${step + 1}`)
  }
})

const fades = (scroller: Element) => {
  const style = getComputedStyle(scroller)
  return {
    mask: style.maskImage,
    top: parseFloat(style.getPropertyValue("--scroll-fade-t")) || 0,
    bottom: parseFloat(style.getPropertyValue("--scroll-fade-b")) || 0,
  }
}

test("overflowing results fade at the edge where more rows continue", async ({ page }) => {
  const { results } = await openResults(page, "Street")
  await expect.poll(() => results.evaluate(fades).then((fade) => fade.mask)).toContain("gradient")
  await expect.poll(() => results.evaluate(fades).then((fade) => fade.bottom)).toBeGreaterThan(0)
  expect((await results.evaluate(fades)).top).toBe(0)

  await results.hover()
  await page.mouse.wheel(0, 10_000)
  await expect.poll(() => results.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThanOrEqual(1)
  await expect.poll(() => results.evaluate(fades).then((fade) => fade.top)).toBeGreaterThan(0)
  expect((await results.evaluate(fades)).bottom).toBe(0)
})
