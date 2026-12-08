import { expect, test, type Locator, type Page } from "@playwright/test"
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

/**
 * A fitted name first paints in full, then shortens once its box and fonts are
 * measured ("Oxford Circus Station / Regent Street" → "Oxford Circus Stn /
 * Regent St"). Read the names once RC and RG, the two Regent Street stops,
 * have both settled on the same text; a lasting mismatch still fails.
 */
const settledNames = async (names: Locator[]) => {
  let painted: string[] = []
  await expect.poll(async () => {
    painted = await Promise.all(names.map(paintedName))
    return painted[1] === painted[2]
  }, { timeout: 30_000 }).toBe(true)
  return painted
}

for (const width of [390, 1440]) {
  test(`Oxford Circus names agree across Customise and board at ${width}px`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width, height: 900 })
    await fixtureOxfordNames(page)
    await page.goto(`/board${hash}`)
    const editor = page.getByRole("button", { name: /^(Edit )?Buses$/ }).first()
    await revealEditor(page, editor)
    const part = page.locator('[data-panel="bus"]')
    const summary = await settledNames(stops.map(({ letter }) =>
      part.locator(`[aria-label$=", stop ${letter}"]`).locator('[aria-hidden="true"]').first()
    ))
    checkNames(summary)
    await editor.click()
    const configured = await settledNames(stops.map(({ id }) =>
      page.locator(`[data-editor-sheet] [data-search-id="${id}"] [data-search-row-name]`).first()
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
    for (const [index, { id }] of stops.entries()) {
      const row = page.locator(`[data-search-results=contained] [data-search-id="${id}"] [data-search-row-name]`).first()
      const label = page.locator(`[data-customise-editor-map] [data-map-label-id="${id}"]`).first()
      await expect(label).toHaveCount(1, { timeout: 30_000 })
      await expect.poll(async () => {
        const rowText = await row.innerText()
        let mapText = await label.getAttribute("data-map-label-text")
        if (!mapText && index > 0) {
          const other = stops[index === 1 ? 2 : 1]
          mapText = await page.locator(`[data-customise-editor-map] [data-map-label-id="${other.id}"]`).first().getAttribute("data-map-label-text")
        }
        if (!mapText || !/\b(?:Stn|Station)\b/.test(mapText)) return false
        return /\bStn\b/.test(rowText) === /\bStn\b/.test(mapText)
          && /\bStation\b/.test(rowText) === /\bStation\b/.test(mapText)
      }, { timeout: 30_000 }).toBe(true)
    }

    if (width === 390) {
      await expect.poll(async () => {
        const rows = await page.locator("[data-search-results=contained] [data-search-row-name]").evaluateAll((elements) =>
          elements.map((element) => ({ full: element.getAttribute("data-search-full-name"), text: element.getAttribute("data-search-painted") ?? "" }))
        )
        const labels = await page.locator("[data-customise-editor-map] [data-map-label-id]").evaluateAll((elements) =>
          elements.map((element) => ({ full: element.getAttribute("data-map-label-name"), text: element.getAttribute("data-map-label-text") }))
        )
        const normalise = (value: string | null) => (value ?? "").replace(/\s+/g, " ").trim().toLowerCase()
        const comparable = labels.flatMap((label) => {
          if (!label.text) return []
          const row = rows.find((item) => normalise(item.full) === normalise(label.full))
          return row ? [{ row: row.text, label: label.text }] : []
        })
        return comparable.length > 0 && comparable.every(({ row, label }) => normalise(row) === normalise(label))
      }, { timeout: 30_000 }).toBe(true)
    }

    await page.goto(`/board/view${hash}`)
    const cards = await settledNames(stops.map(({ id }) =>
      page.locator(`[data-bus-stop-card="${id}"]`).getByRole("heading").first()
    ))
    checkNames(cards)
  })
}

/**
 * The painted text of a name (`data-search-painted`): what is drawn, never the
 * invisible find-in-page completions that innerText would carry.
 */
const painted = async (name: Locator) => {
  let text = ""
  await expect.poll(async () => {
    text = ((await name.first().getAttribute("data-search-painted")) ?? "").replace(/\s+/g, " ").trim()
    return text
  }, { timeout: 30_000 }).not.toBe("")
  return text
}

/** Clears the search: its rows unmount (the phone's Add sheet closes). */
const closeSearch = async (page: Page, width: number) => {
  if (width === 390) await page.locator('[data-editor-sheet="add"]').getByRole("button", { name: "Done" }).click()
  else await page.getByRole("combobox").last().fill("")
  await expect(page.locator("[data-search-results=contained] [data-search-row-name]")).toHaveCount(0)
}

for (const width of [390, 1440]) {
  test.describe(`one name per stop in every view at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, hasTouch: width === 390, isMobile: width === 390 })

    test("Buses: chosen row, nearby row, search row and summary agree, also after the search closes", async ({ page }) => {
      test.setTimeout(120_000)
      await fixtureOxfordNames(page)
      await page.goto(`/board${hash}`)
      const editor = page.getByRole("button", { name: /^(Edit )?Buses$/ }).first()
      await revealEditor(page, editor)
      await editor.click()
      const configured = (id: string) =>
        page.locator(`[data-editor-sheet] section[aria-labelledby="customise-bus-stops"] li[data-search-id="${id}"] [data-search-row-name]`)
      const summary = (id: string) => page.locator(`[data-panel="bus"] [data-stop-name="${id}"]`)
      // As first painted: the chosen row must not change its name after this.
      const first = await Promise.all(stops.map(({ id }) => painted(configured(id))))
      for (const name of first) expect(name).toMatch(/^Oxford Circus\b/i)

      if (width === 390) await page.getByRole("button", { name: "Add stops", exact: true }).click()
      const nearby = await Promise.all(stops.map(({ id }) =>
        painted(page.locator(`[data-nearby-list] [data-search-id="${id}"] [data-search-row-name]`))
      ))
      await page.getByRole("combobox").last().fill("Oxford Circus")
      const results = await Promise.all(stops.map(({ id }) =>
        painted(page.locator(`[data-search-results=contained] [data-search-id="${id}"] [data-search-row-name]`))
      ))
      const chosen = await Promise.all(stops.map(({ id }) => painted(configured(id))))
      const summaries = await Promise.all(stops.map(({ id }) => painted(summary(id))))
      for (const index of stops.keys()) {
        expect(chosen[index], `chosen row ${stops[index].id}`).toBe(first[index])
        expect(nearby[index], `nearby row ${stops[index].id}`).toBe(first[index])
        expect(results[index], `search row ${stops[index].id}`).toBe(first[index])
        expect(summaries[index], `summary ${stops[index].id}`).toBe(first[index])
      }

      await closeSearch(page, width)
      const after = await Promise.all(stops.map(({ id }) => painted(configured(id))))
      const summariesAfter = await Promise.all(stops.map(({ id }) => painted(summary(id))))
      expect(after).toEqual(first)
      expect(summariesAfter).toEqual(first)
    })

    test("Trains: Oxford Circus reads the same in its chosen row, nearby row, search row and summary", async ({ page }) => {
      test.setTimeout(120_000)
      // Trains on (its own hash), so the Trains part summary lists the station.
      await page.goto("/board#stop=940GZZLUOXC")
      const editor = page.getByRole("button", { name: /^(Edit )?Trains$/ }).first()
      await revealEditor(page, editor)
      await editor.click()
      // Chosen by its station id; search may list it under its hub id: matched by name.
      const configured = page.locator('[data-editor-sheet] section[aria-labelledby="customise-rail-stations"] li[data-search-id="940GZZLUOXC"] [data-stop-name]')
      const summary = page.locator('[data-panel="rail"] [data-stop-name]').first()
      const first = await painted(configured)
      expect(first).toMatch(/^Oxford Circus\b/)

      // A row's full name is its source's: nearby rows carry the explorer point's
      // "Oxford Circus Underground Station", search rows may carry "Oxford Circus".
      // The painted text is what must agree.
      const oxfordRow = (scope: string) => page.locator(
        `${scope} [data-search-row-name]:is([data-search-full-name="Oxford Circus"], [data-search-full-name="Oxford Circus Underground Station"])`
      )
      if (width === 390) await page.getByRole("button", { name: "Add stations", exact: true }).click()
      const nearby = await painted(oxfordRow("[data-nearby-list]"))
      await page.getByRole("combobox").last().fill("Oxford Circus")
      const result = await painted(oxfordRow("[data-search-results=contained]"))
      expect(await painted(configured)).toBe(first)
      expect(nearby).toBe(first)
      expect(result).toBe(first)
      expect(await painted(summary)).toBe(first)

      await closeSearch(page, width)
      expect(await painted(configured)).toBe(first)
      expect(await painted(summary)).toBe(first)
    })
  })
}
