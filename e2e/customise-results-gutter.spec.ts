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

const optionIds = (results: Locator) =>
  results.locator("[role=option]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-search-id") ?? ""))

const activeOptionId = (results: Locator) =>
  results.locator("[role=option][aria-selected=true]").getAttribute("data-search-id")

const scrollTop = (results: Locator) => results.evaluate((element) => element.scrollTop)

/** The lit option is this one, and it sits inside the visible part of the list. */
const expectActive = async (results: Locator, id: string | undefined, step: string) => {
  await expect.poll(() => activeOptionId(results), { message: step }).toBe(id)
  await expectActiveInView(results, step)
}

test("arrow, Home and End keys scroll the lit result into view", async ({ page }) => {
  test.setTimeout(90_000)
  const { field, results } = await openResults(page, "Street")
  // The list starts capped ("All N stations"); show every match so it runs past the visible area.
  const all = results.getByRole("button", { name: /^All \d+ (stations|stops)$/ })
  if (await all.count()) await all.click()
  await expect.poll(() => results.locator("[role=option]").count()).toBeGreaterThan(8)
  const ids = await optionIds(results)
  const count = ids.length
  // Opening the full list can leave a row lit under the pointer, so count from whichever row is lit.
  const start = ids.indexOf((await activeOptionId(results)) ?? "")

  // Step down one row at a time to the middle of the list, stopping before any wrap: the list must have scrolled.
  const half = Math.floor(count / 2)
  for (let step = start + 1; step < half; step++) {
    await field.press("ArrowDown")
    await expectActive(results, ids[step], `after ArrowDown #${step + 1}`)
  }
  expect(await scrollTop(results)).toBeGreaterThan(0)

  await field.press("End")
  await expectActive(results, ids[count - 1], "after End")
  await expect.poll(() => results.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThanOrEqual(1)
  await field.press("Home")
  await expectActive(results, ids[0], "after Home")
  await expect.poll(() => scrollTop(results)).toBeLessThanOrEqual(1)

  // Down past the end wraps to the first row, and up from there wraps to the last.
  for (let step = 1; step < count; step++) {
    await field.press("ArrowDown")
    await expectActive(results, ids[step], `after ArrowDown #${step + 1}`)
  }
  await field.press("ArrowDown")
  await expectActive(results, ids[0], "after ArrowDown past the end")
  for (let step = count - 1; step >= 0; step--) {
    await field.press("ArrowUp")
    await expectActive(results, ids[step], `after ArrowUp to row ${step + 1}`)
  }
})

test("a still pointer does not take the selection when keyboard scrolling moves rows under it", async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => {
    const scrollIntoView = Element.prototype.scrollIntoView
    const counter = window as unknown as { __scrollIntoViewCalls: number }
    counter.__scrollIntoViewCalls = 0
    Element.prototype.scrollIntoView = function (...args) {
      counter.__scrollIntoViewCalls++
      return scrollIntoView.apply(this, args)
    }
  })
  const scrolls = () => page.evaluate(() => (window as unknown as { __scrollIntoViewCalls: number }).__scrollIntoViewCalls)
  const { field, results } = await openResults(page, "Street")
  const all = results.getByRole("button", { name: /^All \d+ (stations|stops)$/ })
  if (await all.count()) await all.click()
  await expect.poll(() => results.locator("[role=option]").count()).toBeGreaterThan(8)
  const ids = await optionIds(results)
  const rows = results.locator("[role=option]")

  // Rest the pointer on a row near the bottom of the visible list, then leave it there.
  const box = (await results.boundingBox())!
  let restIndex = 0
  for (let i = 0; i < ids.length; i++) {
    const at = (await rows.nth(i).boundingBox())!
    if (at.y + at.height > box.y + box.height) break
    restIndex = i
  }
  expect(restIndex).toBeGreaterThan(1)
  await rows.nth(restIndex).hover()
  await expect.poll(() => activeOptionId(results)).toBe(ids[restIndex])

  // End scrolls the list to the bottom under the still pointer: the last row stays lit.
  await field.press("End")
  await expectActive(results, ids[ids.length - 1], "after End with the pointer resting on the list")
  await page.waitForTimeout(300)
  expect(await activeOptionId(results)).toBe(ids[ids.length - 1])

  // Home scrolls back to the top under the same still pointer: the first row stays lit.
  await field.press("Home")
  await expectActive(results, ids[0], "after Home with the pointer resting on the list")
  await page.waitForTimeout(300)
  expect(await activeOptionId(results)).toBe(ids[0])

  // A real pointer move hands the selection back to the pointer.
  const hovered = () =>
    page.evaluate(() =>
      [...document.querySelector("[data-search-results=contained]")!.querySelectorAll("[role=option]")].findIndex((option) =>
        option.matches(":hover")
      )
    )
  const under = await hovered()
  let handedBack = false
  for (const dy of [40, -40, 80, -80]) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + dy)
    const moved = await hovered()
    if (moved >= 0 && moved !== under) {
      await expect.poll(() => activeOptionId(results)).toBe(ids[moved])
      handedBack = true
      break
    }
  }
  expect(handedBack, "the pointer moved onto another row").toBe(true)

  // Hovering after a keyboard move selects the hovered row but does not scroll the list.
  await field.press("End")
  await expectActive(results, ids[ids.length - 1], "after End again")
  const before = await scrolls()
  const topBefore = await scrollTop(results)
  await rows.nth(ids.length - 2).hover()
  await expect.poll(() => activeOptionId(results)).toBe(ids[ids.length - 2])
  expect(await scrolls()).toBe(before)
  expect(await scrollTop(results)).toBe(topBefore)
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
