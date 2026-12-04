import { expect, test, type Page } from "@playwright/test"
import { revealEditor } from "./support/customise"

const SHEET = "[data-editor-sheet]"
const RIVER = /^(Edit )?River boats$/

// A click on Customise before hydration does nothing, so retry until the part list shows.
const openRiver = async (page: Page, hash = "") => {
  await page.goto(`/board${hash}`)
  // River boats is listed whether or not it is on the board yet.
  const buses = page.getByRole("button", { name: /River boats/i }).first()
  await revealEditor(page, buses)
  const editor = page.getByRole("button", { name: RIVER }).first()
  const add = page.getByRole("button", { name: /(Add|Show) River boats/i }).first()
  await expect(editor.or(add).first()).toBeVisible({ timeout: 15_000 })
  if (!(await editor.isVisible())) await add.click()
  await page.getByRole("button", { name: RIVER }).first().click()
}

const sameBox = async (page: Page, selector: string, act: () => Promise<void>) => {
  const field = page.locator(selector).first()
  const before = (await field.boundingBox())!
  await act()
  const after = (await field.boundingBox())!
  for (const key of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(after[key] - before[key])).toBeLessThanOrEqual(1)
  }
}

// The map opens centred on the Thames box, then fits it below the panel: wait for the fit.
const OPEN_CENTRE = "51.49550,-0.06650"
const fitted = (map: ReturnType<Page["locator"]>) =>
  expect.poll(() => map.getAttribute("data-map-center"), { timeout: 60_000 }).not.toBe(OPEN_CENTRE)

const settled = async (page: Page, map: ReturnType<Page["locator"]>) =>
  expect
    .poll(async () => {
      const first = await map.getAttribute("data-map-center")
      await page.waitForTimeout(400)
      return first === (await map.getAttribute("data-map-center"))
    }, { timeout: 15_000 })
    .toBe(true)

test.describe("River boats at 1440px", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("pier search over the map; results frame once, clear returns; rows toggle several piers", async ({
    page,
  }) => {
    await openRiver(page)
    await expect(page.locator(SHEET)).toHaveAttribute("data-editor-columns", "2")
    const map = page.locator(`${SHEET} [data-customise-editor-map]`)
    await expect(map).toHaveAttribute("data-map-center", /\d/, { timeout: 60_000 })
    await fitted(map)
    await settled(page, map)
    const home = await map.getAttribute("data-map-center")
    const config = (await page.locator("[data-editor-config]").boundingBox())!

    const combobox = `${SHEET} [role=combobox]`
    await sameBox(page, combobox, async () => {
      await page.locator(combobox).first().click()
      await page.locator(combobox).first().fill("Tower")
      await expect(page.locator("[data-search-results=contained] [role=option]").first()).toBeVisible({ timeout: 20_000 })
    })
    const list = (await page.locator("[data-search-results=contained]").boundingBox())!
    expect(list.x).toBeGreaterThanOrEqual(config.x + config.width - 1)
    await expect(page.locator(`${SHEET} [data-search-map]`)).toHaveCount(0)
    await expect.poll(() => map.getAttribute("data-map-center"), { timeout: 10_000 }).not.toBe(home)
    await settled(page, map)
    await page.locator(combobox).first().fill("")
    // Cleared: back to the Thames view it opened on.
    await expect.poll(() => map.getAttribute("data-map-center"), { timeout: 15_000 }).toBe(home)
    // Hover never moves the camera.
    const frame = (await map.boundingBox())!
    await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height - 60)
    await page.waitForTimeout(800)
    expect(await map.getAttribute("data-map-center")).toBe(home)
    await page.keyboard.press("Escape")

    // Two piers from the nearest list: both ticked, both on the Board link in order.
    const rows = page.locator(`${SHEET} [data-nearby-list] li button`)
    await expect(rows.first()).toBeVisible({ timeout: 20_000 })
    await rows.nth(0).click()
    await rows.nth(1).click()
    await expect(page.locator(`${SHEET} [data-nearby-list] [data-chosen-mark] svg`)).toHaveCount(2)
    await expect(page.locator('[aria-label="Piers, in board order"] li')).toHaveCount(2)
    // The builder draft keeps both piers, in the order chosen.
    await expect
      .poll(() =>
        page.evaluate(
          () => JSON.parse(localStorage.getItem("tfl-board-setup-draft.v2") ?? "{}").riverStopIds?.length ?? 0
        )
      )
      .toBe(2)
    // A second click takes the pier off.
    await rows.nth(0).click()
    await expect(page.locator('[aria-label="Piers, in board order"] li')).toHaveCount(1)
  })

  test("a pier added from the list shows in the config at once, with the network held back", async ({
    page,
  }) => {
    await openRiver(page)
    const rows = page.locator(`${SHEET} [data-nearby-list] li button`)
    await expect(rows.first()).toBeVisible({ timeout: 30_000 })
    // The pier catalogue is in; from here nothing may be waited for from the server.
    await page.route("**/*", async (route) => {
      if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 4_000))
      await route.continue()
    })
    const name = (await rows.first().locator("span").first().innerText()).split("\n")[0]!.trim()
    const started = Date.now()
    await rows.first().click()
    const row = page.locator('[aria-label="Piers, in board order"] li').first()
    await expect(row).toContainText(name, { timeout: 1_000 })
    expect(Date.now() - started).toBeLessThan(1_000)
  })

  test("an old single-pier link still opens with that pier chosen", async ({ page }) => {
    await openRiver(page, "#p1=river&r.stop=930GCAW")
    await expect(page.locator('[aria-label="Piers, in board order"] li')).toHaveCount(1)
  })
})

const scrollers = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const sheet = document.querySelector(selector)
    if (!sheet) return -1
    return [...sheet.querySelectorAll("*")].filter((element) => {
      const overflow = getComputedStyle(element).overflowY
      return (
        (overflow === "auto" || overflow === "scroll") &&
        element.scrollHeight > element.clientHeight + 1
      )
    }).length
  }, selector)

test.describe("River boats at 390px", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("Add piers sheet: the field never moves, one scroller, the framed pier opens its card", async ({
    page,
  }) => {
    await openRiver(page)
    const config = '[data-editor-sheet="drawer"]'
    await expect(page.locator(config)).toBeVisible()
    await expect(page.locator(`${config} [data-customise-editor-map]`)).toHaveCount(0)
    expect(await scrollers(page, config)).toBeLessThanOrEqual(1)

    await page.getByRole("button", { name: "Add piers", exact: true }).click()
    const add = '[data-editor-sheet="add"]'
    const map = page.locator(`${add} [data-customise-editor-map]`)
    await expect(map).toHaveAttribute("data-map-center", /\d/, { timeout: 90_000 })
    await settled(page, map)
    const home = await map.getAttribute("data-map-center")
    const combobox = `${add} [role=combobox]`
    await sameBox(page, combobox, async () => {
      await page.locator(combobox).first().click()
      await page.locator(combobox).first().fill("Tower")
      await expect(page.locator(`${add} [data-search-results=contained] [role=option]`).first()).toBeVisible({ timeout: 20_000 })
    })
    expect(await scrollers(page, add)).toBeLessThanOrEqual(1)
    await expect(page.locator(`${add} [data-search-map]`)).toHaveCount(0)
    await expect.poll(() => map.getAttribute("data-map-center"), { timeout: 10_000 }).not.toBe(home)
    await settled(page, map)
    // The one result sits in the middle of the framed map: tap it.
    const frame = (await map.boundingBox())!
    await page.touchscreen.tap(frame.x + frame.width / 2, frame.y + frame.height / 2)
    await expect(page.locator(`${add} [data-pin-preview]`)).toBeVisible()
    await expect(page.locator(`${add} [data-pin-preview]`)).toContainText("Tower")
  })
})

for (const width of [1440, 390]) {
  test(`configured Tower Pier has a name and direction at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await openRiver(page, "#p1=river&r.stop=930GTMP")
    const row = page.getByRole("list", { name: "Piers, in board order" }).locator("li").first()
    await expect(row).toContainText("Tower Pier", { timeout: 30_000 })
    await expect(row).toContainText(/towards /i)
    await page.goto("/board/view#p1=river&r.stop=930GTMP")
    await expect(page.getByRole("heading", { name: /Tower Pier/i }).first()).toBeVisible({ timeout: 30_000 })
  })
}

for (const width of [390, 1440]) {
  test(`configured pier matches its selected discovery row at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await openRiver(page, "#p1=river&r.stop=930GTMP")
    const configured = page.getByRole("list", { name: "Piers, in board order" }).locator('[data-search-id="930GTMP"]')
    await expect(configured).toContainText("Tower Pier", { timeout: 30_000 })
    await expect(configured.locator("[data-route-chip-area]")).toBeVisible()
    await expect(configured.getByRole("button", { name: /Take Tower Pier out/i })).toBeVisible()
    const name = await configured.locator("[data-search-row-name]").innerText()
    const chips = await configured.locator("[data-route-chip-area]").innerText()
    if (width === 390) await page.getByRole("button", { name: "Add piers", exact: true }).click()
    const discovery = page.locator('[data-nearby-list] [data-search-id="930GTMP"]')
    await expect(discovery).toBeVisible({ timeout: 30_000 })
    await expect(discovery.locator("[data-chosen-mark]")).toBeVisible()
    await expect(discovery.locator("[data-search-row-name]")).toHaveText(name)
    await expect(discovery.locator("[data-route-chip-area]")).toHaveText(chips, { useInnerText: true })
  })
}
