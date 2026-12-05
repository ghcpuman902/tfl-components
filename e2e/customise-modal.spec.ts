import { expect, test, type Page } from "@playwright/test"
import { revealEditor } from "./support/customise"

// By the Tower of London: well away from the Board's default stop (Oxford Circus).
const USER = { latitude: 51.5081, longitude: -0.0759 }
const SHEET = "[data-editor-sheet]"

// A click on Customise before hydration does nothing, so retry until the part list shows.
const openCustomise = async (page: Page, part: string) => {
  await page.goto("/board")
  const editor = page.getByRole("button", { name: part, exact: true })
  await revealEditor(page, editor)
}

const openEditor = async (page: Page, part: string) => {
  // A part with something chosen reads "Edit <part>".
  await page
    .getByRole("button", { name: new RegExp(`^(Edit )?${part}$`) })
    .first()
    .click()
  await expect(page.locator(SHEET)).toHaveCount(1)
  // On a phone the map lives in the nested Add sheet, not the config sheet.
  if ((page.viewportSize()?.width ?? 0) < 768) return
  await expect(
    page.locator(`${SHEET} [data-customise-editor-map]`)
  ).toHaveAttribute("data-map-center", /\d/, { timeout: 60_000 })
}

/**
 * The nearby list may abbreviate a dock name ("Little Argyll St, West End") where the
 * configured list, with more room, shows it whole ("Little Argyll Street, West End").
 */
const sameDock = (name: string) =>
  new RegExp(
    name
      .split(/\bSt\b/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("(?:St|Street)")
  )

/** Adds the first unchosen dock in the nearby list and returns its name. */
const addNearestDock = async (page: Page) => {
  const unchosen = page
    .locator(`${SHEET} [data-nearby-list] li`)
    .filter({ has: page.locator('button[aria-pressed="false"]') })
    .first()
  await expect(unchosen).toBeVisible({ timeout: 20_000 })
  // Held by position: once chosen, the row no longer matches the filter.
  const index = await unchosen.evaluate((li) =>
    [...li.parentElement!.children].indexOf(li)
  )
  const row = page.locator(`${SHEET} [data-nearby-list] li`).nth(index)
  await expect(row).toBeVisible({ timeout: 20_000 })
  const name = (await row.innerText()).split("\n")[0]!.trim()
  await row.locator("button").first().click()
  await expect(
    page.locator(`${SHEET} section[aria-labelledby="customise-cycle-docks"]`)
  ).toContainText(sameDock(name))
  return name
}

const expectKept = async (page: Page, name: string) => {
  await expect(page.locator(SHEET)).toHaveCount(0)
  await openEditor(page, "Cycle hire")
  await expect(
    page.locator(`${SHEET} section[aria-labelledby="customise-cycle-docks"]`)
  ).toContainText(sameDock(name))
}

test.describe("editor modal at 1440px", () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    geolocation: USER,
    permissions: ["geolocation"],
  })

  test("keeps config on the left and puts the map in the right half at full height, the field over it", async ({
    page,
  }) => {
    await openCustomise(page, "Cycle hire")
    await openEditor(page, "Cycle hire")
    const sheet = page.locator(`${SHEET}[data-editor-sheet="modal"]`)
    await expect(sheet).toHaveAttribute("data-editor-columns", "2")
    const dialog = (await sheet.boundingBox())!
    const map = (await page.locator(`${SHEET} [data-customise-editor-map]`).boundingBox())!
    const field = (await page.locator(`${SHEET} [role=combobox]`).first().boundingBox())!
    expect(Math.abs(map.x + map.width - (dialog.x + dialog.width))).toBeLessThan(2)
    expect(Math.abs(map.width - dialog.width / 2)).toBeLessThan(4)
    expect(map.height).toBeGreaterThan(dialog.height - 4)
    // The field floats over the map, inside the right column.
    expect(field.x).toBeGreaterThanOrEqual(map.x)
    expect(field.x + field.width).toBeLessThanOrEqual(map.x + map.width)
    // No heading pushes the options down.
    await expect(page.locator(`${SHEET} [data-nearby-list] h2, ${SHEET} [data-nearby-list] h3`)).toHaveCount(0)
  })

  test("Esc clears the field, then closes and keeps the change", async ({ page }) => {
    await openCustomise(page, "Cycle hire")
    await openEditor(page, "Cycle hire")
    const name = await addNearestDock(page)
    const field = page.locator(`${SHEET} [role=combobox]`).first()
    await field.click()
    await field.fill("Water")
    await page.keyboard.press("Escape")
    await expect(field).toHaveValue("")
    await expect(page.locator(SHEET)).toHaveCount(1)
    await page.keyboard.press("Escape")
    await expectKept(page, name)
  })

  test("Near me draws the blue location dot and the walk ring", async ({ page }) => {
    await openCustomise(page, "Cycle hire")
    await openEditor(page, "Cycle hire")
    await page.getByRole("button", { name: "Near me" }).click()
    const marked = page.locator(`${SHEET} [data-customise-editor-map] [data-user-ring='shown']`)
    await expect(marked).toHaveCount(1, { timeout: 20_000 })
    const dot = (await marked.getAttribute("data-user-dot")) ?? ""
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(dot.slice(i, i + 2), 16))
    expect(dot).toMatch(/^#[0-9a-f]{6}$/i)
    // Blue, not bus-stop red.
    expect(b!).toBeGreaterThan(r! + 80)
    expect(b!).toBeGreaterThan(g!)
  })
})

test.describe("editor sheet at 390px", () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test("the overview is sheet 1; a tap outside or Back closes only the top sheet", async ({ page }) => {
    await openCustomise(page, "Cycle hire")
    const overview = page.locator('[data-customise-sheet="overview"]')
    await expect(overview).toHaveCount(1)
    await openEditor(page, "Cycle hire")
    await page.mouse.click(195, 40)
    await expect(page.locator(SHEET)).toHaveCount(0)
    await expect(overview).toHaveCount(1)
    await openEditor(page, "Cycle hire")
    await page.getByRole("button", { name: "Add docks", exact: true }).click()
    await expect(page.locator('[data-editor-sheet="add"]')).toHaveCount(1)
    await page.goBack()
    await expect(page.locator('[data-editor-sheet="add"]')).toHaveCount(0)
    await expect(page.locator('[data-editor-sheet="drawer"]')).toHaveCount(1)
    await page.goBack()
    await expect(page.locator(SHEET)).toHaveCount(0)
    await expect(overview).toHaveCount(1)
    await page.goBack()
    await expect(overview).toHaveCount(0)
  })

  test("a tap outside closes the bottom sheet and keeps the change", async ({ page }) => {
    await openCustomise(page, "Cycle hire")
    await openEditor(page, "Cycle hire")
    await expect(page.locator(SHEET)).toHaveAttribute("data-editor-sheet", "drawer")
    await page.getByRole("button", { name: "Add docks", exact: true }).click()
    const name = await addNearestDock(page)
    await page
      .locator('[data-editor-sheet="add"] [data-add-sheet-header]')
      .getByRole("button", { name: "Done" })
      .click()
    await expect(page.locator('[data-editor-sheet="add"]')).toHaveCount(0)
    await page.mouse.click(195, 40)
    await expectKept(page, name)
  })
})
