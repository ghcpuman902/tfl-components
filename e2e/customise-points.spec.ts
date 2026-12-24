import { expect, test, type Page } from "@playwright/test"
import { revealEditor } from "./support/customise"

const sheet = "[data-editor-sheet]"

const openPart = async (page: Page, name: RegExp, url = "/board") => {
  await page.goto(url)
  const editor = page.getByRole("button", { name }).first()
  await revealEditor(page, editor)
  await editor.click()
}

const search = async (page: Page, query: string) => {
  const field = page.locator(`${sheet} [role=combobox]`).first()
  await field.fill(query)
  const results = page.locator(`${sheet} [data-search-results=contained]`)
  await expect(results.locator('[role="option"]').first()).toBeVisible({ timeout: 30_000 })
  return results
}

test.describe("Customise desktop points", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  for (const [part, name] of [["Trains", /^(Edit )?Trains$/], ["Buses", /^(Edit )?Buses$/]] as const) {
    test(`${part} result hover reaches both edges`, async ({ page }) => {
      await openPart(page, name)
      const results = await search(page, "Street")
      const row = results.locator('[role="option"]').nth(1)
      await expect(row).toBeVisible({ timeout: 30_000 })
      await page.mouse.move(0, 0)
      const before = await row.evaluate((element) => getComputedStyle(element).backgroundColor)
      await row.hover()
      await expect.poll(() => row.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(before)
      // The hover fill is painted past the row by 1rem each side (box-shadow), so it
      // reaches the results panel's edges on the left and the scrollbar gutter on the right.
      const painted = await row.evaluate((element) => {
        const box = element.getBoundingClientRect()
        const shadow = getComputedStyle(element).boxShadow
        const spreads = [...shadow.matchAll(/(-?\d+(?:\.\d+)?)px 0px 0px 0px/g)].map((match) => Number(match[1]))
        const group = element.closest('[role="group"]')?.getBoundingClientRect()
        const scroller = element.closest("[data-search-results]")
        const content = scroller ? scroller.clientWidth : 0
        const scrollerLeft = scroller?.getBoundingClientRect().left ?? 0
        return {
          left: box.left + Math.min(0, ...spreads) - scrollerLeft,
          right: box.right + Math.max(0, ...spreads) - scrollerLeft,
          content,
          groupLeft: (group?.left ?? 0) - scrollerLeft,
          groupRight: (group?.right ?? 0) - scrollerLeft,
        }
      })
      expect(Math.abs(painted.left)).toBeLessThanOrEqual(1)
      expect(Math.abs(painted.right - painted.content)).toBeLessThanOrEqual(1)
    })
  }

  test("bus results reserve no scrollbar gutter and clip below the search border", async ({ page }) => {
    await openPart(page, /^(Edit )?Buses$/)
    const results = await search(page, "Street")
    await expect.poll(() => results.evaluate((element) => element.scrollHeight - element.clientHeight), { timeout: 30_000 }).toBeGreaterThan(1)
    const style = await results.evaluate((element) => ({
      overflow: getComputedStyle(element).overflowY,
      gutter: getComputedStyle(element).scrollbarGutter,
      bar: getComputedStyle(element).scrollbarWidth,
      inset: (element as HTMLElement).offsetWidth - element.clientWidth,
    }))
    expect(["auto", "scroll"]).toContain(style.overflow)
    expect(style.gutter).toBe("auto")
    expect(style.bar).toBe("none")
    expect(style.inset).toBe(0)
    // With no scrollbar, a fade at the bottom edge shows that more results continue below.
    await expect.poll(() => results.evaluate((element) => getComputedStyle(element).maskImage)).toContain("gradient")
    await expect.poll(() => results.evaluate((element) => parseFloat(getComputedStyle(element).getPropertyValue("--scroll-fade-b")) || 0)).toBeGreaterThan(0)
    await results.evaluate((element) => { element.scrollTop = element.scrollHeight / 2 })
    const clipping = await results.evaluate((scroller) => {
      const searchArea = scroller.previousElementSibling?.previousElementSibling
      if (!searchArea) return null
      const border = searchArea.getBoundingClientRect()
      const list = scroller.getBoundingClientRect()
      const x = list.left + list.width / 2
      const above = document.elementFromPoint(x, border.bottom - 1)
      const below = document.elementFromPoint(x, list.top + 1)
      const firstVisible = [...scroller.querySelectorAll('[role="option"]')]
        .map((row) => row.getBoundingClientRect())
        .find((box) => box.bottom > list.top && box.top < list.bottom)
      return {
        aboveInSearch: searchArea.contains(above),
        belowInResults: scroller.contains(below),
        paintedTop: firstVisible ? Math.max(firstVisible.top, list.top) : null,
        borderBottom: border.bottom,
        scrollTop: scroller.scrollTop,
      }
    })
    expect(clipping).not.toBeNull()
    if (!clipping) return
    expect(clipping.scrollTop).toBeGreaterThan(0)
    expect(clipping.aboveInSearch).toBe(true)
    expect(clipping.belowInResults).toBe(true)
    expect(clipping.paintedTop).not.toBeNull()
    if (clipping.paintedTop === null) return
    expect(clipping.paintedTop).toBeGreaterThanOrEqual(clipping.borderBottom - 1)
  })

  test("Cycle search rows have matching minimum heights", async ({ page }) => {
    await openPart(page, /^(Edit )?Cycle hire$/)
    const results = await search(page, "Street")
    const rows = results.locator('[role="option"]')
    await expect(rows.nth(1)).toBeVisible({ timeout: 30_000 })
    const heights = await rows.evaluateAll((elements) => elements.slice(0, 2).map((element) => parseFloat(getComputedStyle(element).minHeight)))
    expect(Math.abs(heights[0]! - heights[1]!)).toBeLessThanOrEqual(1)
  })

  test("results height handle", async ({ page }) => {
    await openPart(page, /^(Edit )?Buses$/)
    const results = await search(page, "Street")
    const handle = page.getByRole("separator", { name: "Resize results" })
    await expect(handle).toBeVisible()
    const initial = (await results.boundingBox())!.height
    const grip = (await handle.boundingBox())!
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(grip.x + grip.width / 2, grip.y - 1000)
    await page.mouse.up()
    const smaller = (await results.boundingBox())!.height
    expect(smaller).toBeLessThan(initial)
    expect(smaller).toBeGreaterThanOrEqual(84)
    const moved = (await handle.boundingBox())!
    await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height / 2)
    await page.mouse.down()
    await page.mouse.move(moved.x + moved.width / 2, moved.y + 1000)
    await page.mouse.up()
    expect((await results.boundingBox())!.height).toBeLessThanOrEqual(initial + 1)
    await handle.focus()
    const before = (await results.boundingBox())!.height
    await page.keyboard.press("ArrowUp")
    expect((await results.boundingBox())!.height).toBeLessThan(before)
  })

  test("route names align across single and double digit numbers", async ({ page }) => {
    await openPart(page, /^(Edit )?Buses$/, "/board#p1=bus&b.stop=490003112J")
    const rows = page.locator(`${sheet} ol[aria-label^="Routes at"]`).first().locator(":scope > li")
    await expect(rows.nth(9)).toBeVisible({ timeout: 30_000 })
    const names = rows.locator("[data-row-number] + span")
    const first = await names.nth(0).boundingBox()
    const tenth = await names.nth(9).boundingBox()
    expect(first).not.toBeNull()
    expect(tenth).not.toBeNull()
    if (!first || !tenth) return
    expect(Math.abs(first.x - tenth.x)).toBeLessThanOrEqual(1)
  })

  test("the train hide zone belongs to the lines section", async ({ page }) => {
    await openPart(page, /^(Edit )?Trains$/)
    const section = page.locator(`${sheet} section[aria-labelledby="customise-rail-lines"]`)
    const lines = section.getByRole("list", { name: "Lines, in board order" })
    const zone = section.locator("[data-hide-zone]")
    await expect(lines.locator(":scope > li").last()).toBeVisible({ timeout: 30_000 })
    await expect(zone).toHaveText("Drag a line here to hide it")
    // Both the line list and its hide zone are contained in the same section.
    await expect(section.locator('ol[aria-label="Lines, in board order"] ~ div [data-hide-zone]')).toHaveCount(1)
  })
})

test("Line status list reserves no scrollbar gutter and fades where more lines continue", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openPart(page, /^(Edit )?Line status$/)
  const lines = page.locator(`${sheet} [data-network-lines]`)
  await expect(lines.locator("[data-status-line]").first()).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => lines.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(1)
  const style = await lines.evaluate((element) => ({
    gutter: getComputedStyle(element).scrollbarGutter,
    bar: getComputedStyle(element).scrollbarWidth,
    inset: (element as HTMLElement).offsetWidth - element.clientWidth,
  }))
  expect(style.gutter).toBe("auto")
  expect(style.bar).toBe("none")
  expect(style.inset).toBe(0)
  await expect.poll(() => lines.evaluate((element) => parseFloat(getComputedStyle(element).getPropertyValue("--scroll-fade-b")) || 0)).toBeGreaterThan(0)

  const insets = await lines.evaluate((list) => {
    const box = list.getBoundingClientRect()
    return [...list.querySelectorAll("[data-status-line]")].map((row) => {
      const at = row.getBoundingClientRect()
      return { left: at.left - box.left, right: box.right - at.right }
    })
  })
  expect(insets.length).toBeGreaterThan(0)
  for (const { left, right } of insets) expect(Math.abs(left - right)).toBeLessThanOrEqual(1)
})
