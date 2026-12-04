import { expect, test, type Page } from "@playwright/test"
import { revealEditor } from "./support/customise"

const open = async (page: Page, mode: string, hash: string) => {
  await page.goto(`/board${hash}`)
  const editor = page.getByRole("button", { name: new RegExp(`^(Edit )?${mode}$`) }).first()
  await revealEditor(page, editor)
  await editor.click()
}

for (const mode of ["Buses", "River boats"] as const) {
  test(`${mode} marks nearby and search selections`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await open(page, mode, mode === "Buses" ? "#p1=bus" : "#p1=river")
    const nearby = page.locator("[data-nearby-list] [data-search-id]")
    const candidate = nearby.filter({ has: page.locator("[data-add-mark]") }).first()
    await expect(candidate).toBeVisible({ timeout: 30_000 })
    const id = await candidate.getAttribute("data-search-id")
    await candidate.locator("button").first().click()
    await expect(page.locator(`[data-nearby-list] [data-search-id="${id}"] [data-chosen-mark]`)).toBeVisible()
    const configured = mode === "Buses" ? page.locator('section[aria-labelledby="customise-bus-stops"]') : page.getByRole("list", { name: "Piers, in board order" })
    await expect(configured.locator(`[data-search-id="${id}"]`).getByRole("button", { name: /^(Remove|Take) / })).toBeVisible()

    const field = page.getByRole("combobox").last()
    await field.fill(mode === "Buses" ? "Oxford Circus" : "Tower")
    const results = page.locator('[data-search-results="contained"] [role="option"]')
    const unchosen = results.filter({ has: page.locator("[data-add-mark]") }).first()
    await expect(unchosen).toBeVisible({ timeout: 30_000 })
    const searchId = await unchosen.getAttribute("data-search-id")
    await unchosen.click()
    if (mode === "River boats") await field.fill("Tower")
    await expect(page.locator(`[data-search-results="contained"] [role="option"][data-search-id="${searchId}"] [data-chosen-mark]`)).toBeVisible({ timeout: 30_000 })
  })
}

test("Line status marks network selections", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, "Line status", "#p1=status&s.lines=victoria,northern")
  const row = page.locator("[data-network-lines] [data-status-line]").first()
  await expect(row).toBeVisible({ timeout: 30_000 })
  const id = await row.getAttribute("data-status-line")
  await expect(row.locator("[data-chosen-mark]")).toBeVisible()
  await row.getByRole("button").click()
  await expect(row.locator("[data-add-mark]")).toBeVisible()
  await row.getByRole("button").click()
  await expect(page.locator(`[data-network-lines] [data-status-line="${id}"] [data-chosen-mark]`)).toBeVisible()
  await page.getByRole("button", { name: /^Show all \d+$/ }).click()
  await expect(page.getByRole("list", { name: "Line status order" }).locator(`[data-search-id="${id}"]`)).toBeAttached()
})

test("Line status marks the selected station in search", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, "Line status", "#p1=status&s.lines=victoria,northern")
  const field = page.getByRole("combobox").last()
  await field.fill("Oxford Circus")
  const results = page.locator('[data-search-results="contained"] [role="option"]')
  const candidate = results.filter({ has: page.locator("[data-add-mark]") }).first()
  await expect(candidate).toBeVisible({ timeout: 30_000 })
  const id = await candidate.getAttribute("data-search-id")
  await candidate.click()
  await field.fill("Oxford Circus")
  await expect(page.locator(`[data-search-results="contained"] [role="option"][data-search-id="${id}"] [data-chosen-mark]`)).toBeVisible({ timeout: 30_000 })
})
