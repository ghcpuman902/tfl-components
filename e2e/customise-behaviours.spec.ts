import { expect, test, type Page } from "@playwright/test"
import { revealEditor } from "./support/customise"

const sheet = "[data-editor-sheet]"
const map = `${sheet} [data-customise-editor-map]`

const openPart = async (page: Page, name: RegExp) => {
  await page.goto("/board")
  const editor = page.getByRole("button", { name }).first()
  await revealEditor(page, editor)
  await editor.click()
  await expect(page.locator(sheet)).toBeVisible()
}

const search = async (page: Page, query: string) => {
  await page.locator(`${sheet} [role=combobox]`).first().fill(query)
  const rows = page.locator(`${sheet} [data-search-results=contained] [role=option]`)
  await expect(rows.first()).toBeVisible({ timeout: 30_000 })
  return rows
}

test.describe("Customise desktop behaviours", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("Shift-click selects every station in the result range", async ({ page }) => {
    test.setTimeout(60_000)
    await openPart(page, /^(Edit )?Trains$/)
    const configured = page.locator(`${sheet} section[aria-labelledby="customise-rail-stations"] li[data-search-id]`)
    const before = await configured.evaluateAll((items) => items.map((item) => item.getAttribute("data-search-id")))
    const rows = await search(page, "Street")
    await expect(rows.nth(3)).toBeVisible({ timeout: 30_000 })
    const ids = await rows.evaluateAll((elements) => elements.slice(0, 4).map((row) => row.getAttribute("data-search-id")))
    expect(ids.every(Boolean)).toBe(true)
    await expect(rows.nth(0).locator("[data-add-mark]")).toBeVisible()
    const historyBefore = await page.evaluate(() => history.length)
    await rows.nth(0).click()
    const historyAfterPlain = await page.evaluate(() => history.length)
    await rows.nth(3).click({ modifiers: ["Shift"] })
    for (const id of ids) {
      await expect(page.locator(`${sheet} [data-search-results=contained] [role=option][data-search-id="${id}"] [data-chosen-mark]`)).toBeVisible()
    }
    await expect.poll(() => configured.evaluateAll((items) => items.map((item) => item.getAttribute("data-search-id")))).toEqual([...new Set([...before, ...ids])])
    // Editor changes replace the current history state; opening the editor is the Back step.
    expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(historyBefore + (historyAfterPlain - historyBefore) + 1)
  })

  test("Shift-click keeps an already chosen bus stop in the range", async ({ page }) => {
    await openPart(page, /^(Edit )?Buses$/)
    const configured = page.locator(`${sheet} section[aria-labelledby="customise-bus-stops"] li[data-search-id]`)
    const rows = await search(page, "Street")
    await expect(rows.nth(3)).toBeVisible({ timeout: 30_000 })
    const ids = await rows.evaluateAll((elements) => elements.slice(0, 4).map((row) => row.getAttribute("data-search-id")))
    expect(ids.every(Boolean)).toBe(true)
    if (await rows.nth(1).locator("[data-add-mark]").count()) await rows.nth(1).click()
    await expect(rows.nth(0).locator("[data-add-mark]")).toBeVisible()
    const before = await configured.evaluateAll((items) => items.map((item) => item.getAttribute("data-search-id")))
    await rows.nth(0).click()
    await rows.nth(3).click({ modifiers: ["Shift"] })
    for (const id of ids) {
      await expect(page.locator(`${sheet} [data-search-results=contained] [role=option][data-search-id="${id}"] [data-chosen-mark]`)).toBeVisible()
    }
    await expect.poll(() => configured.evaluateAll((items) => items.map((item) => item.getAttribute("data-search-id")))).toEqual([...new Set([...before, ...ids])])
  })

  test("Reset to nearest restores the original bus stops", async ({ page }) => {
    // Its waits for the stops (30 s each) cannot finish inside the 30 s default when the nearby lookup is slow.
    test.setTimeout(90_000)
    await openPart(page, /^(Edit )?Buses$/)
    const configured = page.locator(`${sheet} section[aria-labelledby="customise-bus-stops"] li[data-search-id]`)
    await expect(configured.first()).toBeVisible({ timeout: 30_000 })
    const initial = await configured.evaluateAll((rows) => rows.map((row) => row.getAttribute("data-search-id")))
    const rows = await search(page, "Street")
    const candidate = rows.filter({ has: page.locator("[data-add-mark]") }).first()
    await expect(candidate).toBeVisible({ timeout: 30_000 })
    const added = await candidate.getAttribute("data-search-id")
    expect(added).toBeTruthy()
    await candidate.click()
    await expect.poll(() => configured.evaluateAll((items) => items.map((item) => item.getAttribute("data-search-id")))).toContain(added)
    await page.getByRole("button", { name: "Reset to nearest" }).click()
    await expect.poll(() => configured.evaluateAll((items) => items.map((item) => item.getAttribute("data-search-id"))), { timeout: 30_000 }).toEqual(initial)
    await expect(page.getByRole("button", { name: "Reset to nearest" })).toHaveCount(0)
  })

  test("a part editor adds one history entry and Back closes it", async ({ page }) => {
    await page.goto("/board")
    const part = page.getByRole("button", { name: /^(Edit )?Trains$/ }).first()
    await revealEditor(page, part)
    const before = await page.evaluate(() => history.length)
    await part.click()
    await expect(page.locator(sheet)).toBeVisible()
    await expect.poll(() => page.evaluate(() => history.length)).toBe(before + 1)
    // Desktop search is part of the editor, so it adds no entry of its own.
    await page.locator(`${sheet} [role=combobox]`).first().fill("Street")
    await expect(page.locator(`${sheet} [data-search-results=contained] [role="option"]`).first()).toBeVisible({ timeout: 30_000 })
    expect(await page.evaluate(() => history.length)).toBe(before + 1)
    await page.goBack()
    await expect(page.locator(sheet)).toHaveCount(0)
  })

  test("on a phone each sheet level adds one entry and Back closes one level", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/board")
    const part = page.getByRole("button", { name: /^(Edit )?Trains$/ }).first()
    await revealEditor(page, part)
    const base = await page.evaluate(() => history.length)
    await part.click()
    await expect(page.locator(sheet)).toBeVisible()
    await expect.poll(() => page.evaluate(() => history.length)).toBe(base + 1)
    const add = page.getByRole("button", { name: "Add stations", exact: true })
    await add.click()
    const field = page.locator(`${sheet} [role=combobox]`).first()
    await expect(field).toBeVisible()
    await expect.poll(() => page.evaluate(() => history.length)).toBe(base + 2)
    await page.goBack()
    await expect(field).toBeHidden()
    await expect(page.locator(sheet)).toBeVisible()
    await expect(add).toBeVisible()
    await page.goBack()
    await expect(page.locator(sheet)).toHaveCount(0)
  })

  test("panning docks loads a bounded number of actions and caches the return", async ({ page }, testInfo) => {
    // Three pans each wait for the network to settle, and a loaded run needs the time.
    test.setTimeout(90_000)
    await openPart(page, /^(Edit )?Cycle hire$/)
    const editorMap = page.locator(map)
    await expect(editorMap).toHaveAttribute("data-map-center", /\d/, { timeout: 60_000 })
    await expect(editorMap.locator("[data-point-id]").first()).toBeAttached({ timeout: 30_000 })
    await page.waitForLoadState("networkidle")
    await page.waitForTimeout(1_500)
    const slot = await page.locator(`${sheet} [data-editor-map-slot]`).boundingBox()
    expect(slot).not.toBeNull()
    if (!slot) throw new Error("Map slot has no bounding box")
    const x = slot.x + slot.width * 0.3
    const y = slot.y + slot.height * 0.8
    let actions = 0
    const bodies: string[] = []
    page.on("request", (request) => {
      if (request.method() === "POST" && request.headers()["next-action"]) {
        actions++
        bodies.push(request.postData() ?? "")
      }
    })
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 300, y, { steps: 12 })
    await page.mouse.up()
    await page.waitForLoadState("networkidle")
    await page.waitForTimeout(1_500)
    const outbound = actions
    testInfo.annotations.push({ type: "server actions after pan", description: String(outbound) })
    expect(outbound).toBeGreaterThan(0)
    expect(outbound).toBeLessThanOrEqual(9)
    await expect(editorMap.locator("[data-point-id]").first()).toBeAttached()
    await page.mouse.move(x + 300, y)
    await page.mouse.down()
    await page.mouse.move(x, y, { steps: 12 })
    await page.mouse.up()
    await page.waitForLoadState("networkidle")
    await page.waitForTimeout(1_500)
    // The way back lands a little off the start (the map glides), so some cells may be new. What
    // must hold: no cell is ever read twice, and no pan reads more than 9 (a 3 by 3 block of cells).
    const back = actions - outbound
    testInfo.annotations.push({ type: "server actions after pan back", description: String(back) })
    expect(back).toBeLessThanOrEqual(9)
    expect(new Set(bodies).size).toBe(bodies.length)
    // A small nudge inside cells already read adds nothing.
    const settled = actions
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 20, y, { steps: 4 })
    await page.mouse.up()
    await page.waitForLoadState("networkidle")
    await page.waitForTimeout(1_500)
    expect(actions - settled).toBe(0)
  })
})
