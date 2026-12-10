import { expect, test, type Page } from "@playwright/test"
import { LINE_ORDER } from "tfl-ts"
import { revealEditor } from "./support/customise"

const BOARD = "/board#stop=940GZZLUOXC&p1=rail,status"
const KINGS_CROSS = "/board#stop=940GZZLUKSX&p1=rail,status"
const STORAGE_KEY = "tfl-board-status-order.v1"
const OXFORD_LINES = ["bakerloo", "central", "victoria"]
const KINGS_CROSS_LINES = [
  "circle",
  "hammersmith-city",
  "metropolitan",
  "northern",
  "piccadilly",
  "victoria",
]

const openLineStatus = async (page: Page, url = BOARD) => {
  await page.goto("about:blank")
  await page.goto(url)
  const editor = page
    .getByRole("button", { name: /^(Edit )?Line status$/ })
    .first()
  await revealEditor(page, editor)
  await editor.click()
}

const order = (page: Page) =>
  page
    .getByRole("list", { name: "Line status order" })
    .locator(":scope > li[data-search-id]")
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("data-search-id") ?? "")
    )

const tab = (page: Page, name: "My stations" | "All lines") =>
  page.getByRole("tab", { name, exact: true })
const reset = (page: Page) =>
  page.getByRole("button", { name: "Reset to default", exact: true })
const row = (page: Page, id: string) =>
  page
    .getByRole("list", { name: "Line status order" })
    .locator(`:scope > li[data-search-id="${id}"]`)
const previewUrl = (page: Page) =>
  page
    .frames()
    .find((frame) => frame !== page.mainFrame())
    ?.url() ?? ""
const savedOrder = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)

const rowAction = async (
  page: Page,
  id: string,
  action: "Move to top" | "Move down" | "Remove"
) => {
  await row(page, id)
    .getByRole("button", { name: / options$/ })
    .click()
  await page.getByRole("menuitem", { name: action, exact: true }).click()
}

const addLine = async (page: Page, id: string, width: number) => {
  if (width === 390)
    await page.getByRole("button", { name: "Add lines", exact: true }).click()
  const network =
    width === 390 ? page.locator('[data-editor-sheet="add"]') : page
  await network
    .locator(`[data-network-lines] [data-status-line="${id}"]`)
    .getByRole("button")
    .click()
  if (width === 390)
    await page
      .locator('[data-editor-sheet="add"]')
      .getByRole("button", { name: "Done" })
      .click()
  await expect.poll(() => order(page)).toContain(id)
}

const expectTabTaps = async (page: Page) => {
  for (const name of ["My stations", "All lines"] as const) {
    const target = tab(page, name)
    const box = (await target.boundingBox())!
    const hit = await target.evaluate(
      (el, at) => el.contains(document.elementFromPoint(at.x, at.y)),
      { x: box.x + box.width / 2, y: box.y + 43.5 }
    )
    expect(hit).toBe(true)
  }
}

const listTop = async (page: Page) => {
  const list = await page
    .getByRole("list", { name: "Line status order" })
    .boundingBox()
  const modes = await page
    .getByRole("tablist", { name: "Line status mode" })
    .boundingBox()
  return list!.y - modes!.y
}

const settledListTop = async (page: Page) => {
  let last = Number.NaN
  await expect
    .poll(async () => {
      const now = await listTop(page)
      const still = Math.abs(now - last) <= 0.5
      last = now
      return still
    })
    .toBe(true)
  return last
}

const expectPreview = async (page: Page, mode: string, lines: string[]) => {
  await expect
    .poll(() => {
      const url = previewUrl(page)
      if (!url) return null
      const params = new URLSearchParams(new URL(url).hash.slice(1))
      return { mode: params.get("s.list"), lines: params.get("s.lines") }
    })
    .toEqual({ mode, lines: lines.join(",") })
}

for (const width of [390, 1440]) {
  test.describe(`Line status list at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    test("tabs keep their lists and preview settings", async ({ page }) => {
      test.setTimeout(120_000)
      await openLineStatus(page)
      await tab(page, "My stations").click()
      await expect
        .poll(async () => (await order(page)).slice().sort())
        .toEqual(OXFORD_LINES)
      await addLine(page, "northern", width)
      const stations = await order(page)
      await expectPreview(page, "stations", stations)
      await tab(page, "All lines").click()
      const all = await order(page)
      await rowAction(page, all[1]!, "Move to top")
      const reordered = [all[1]!, all[0]!, ...all.slice(2)]
      await expect.poll(() => order(page)).toEqual(reordered)
      await expectPreview(page, "all", reordered)
      await tab(page, "My stations").click()
      await expect.poll(() => order(page)).toEqual(stations)
      await expectPreview(page, "stations", stations)
      await tab(page, "All lines").click()
      await expect.poll(() => order(page)).toEqual(reordered)
      await expectPreview(page, "all", reordered)
    })

    test("reset and remove My stations lines without shifting the list", async ({
      page,
    }) => {
      test.setTimeout(120_000)
      await openLineStatus(page)
      await tab(page, "My stations").click()
      await expect
        .poll(async () => (await order(page)).slice().sort())
        .toEqual(OXFORD_LINES)
      const defaults = await order(page)
      await expect(reset(page)).toBeDisabled()
      await expect(
        page
          .locator("[data-status-follow]")
          .getByText("Your stations' lines, plus any you add.")
      ).toBeVisible()
      const top = await settledListTop(page)
      await expectTabTaps(page)
      await addLine(page, "northern", width)
      await expect(reset(page)).toBeEnabled()
      await expect.poll(async () => (await order(page)).at(-1)).toBe("northern")
      const badge = row(page, "northern").getByText("added", { exact: true })
      await expect(badge).toBeVisible()
      const badgeBox = (await badge.boundingBox())!
      const menuBox = (await row(page, "northern")
        .getByRole("button", { name: / options$/ })
        .boundingBox())!
      expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(menuBox.x)
      await expect
        .poll(async () => Math.abs((await listTop(page)) - top))
        .toBeLessThanOrEqual(0.5)
      await reset(page).click()
      await expect.poll(() => order(page)).toEqual(defaults)
      await expect(reset(page)).toBeDisabled()
      await rowAction(page, defaults[0]!, "Remove")
      await expect(tab(page, "My stations")).toHaveAttribute(
        "aria-selected",
        "true"
      )
      await expect.poll(() => order(page)).not.toContain(defaults[0])
      await expect
        .poll(async () => Math.abs((await listTop(page)) - top))
        .toBeLessThanOrEqual(0.5)
    })

    test("All lines reset, hidden lines and list position", async ({
      page,
    }) => {
      test.setTimeout(120_000)
      await openLineStatus(page)
      await tab(page, "My stations").click()
      const top = await settledListTop(page)
      await tab(page, "All lines").click()
      await expect(reset(page)).toBeDisabled()
      await expect(
        page
          .locator("[data-status-follow]")
          .getByText("Every line, in your order. Saved in this browser.")
      ).toBeVisible()
      const defaults = await order(page)
      expect(defaults).toHaveLength(LINE_ORDER.length)
      await expect
        .poll(async () => Math.abs((await listTop(page)) - top))
        .toBeLessThanOrEqual(0.5)
      await rowAction(page, defaults[1]!, "Move to top")
      await expect(reset(page)).toBeEnabled()
      await expect
        .poll(async () => JSON.parse((await savedOrder(page)) ?? "null"))
        .toEqual(await order(page))
      await expect
        .poll(async () => Math.abs((await listTop(page)) - top))
        .toBeLessThanOrEqual(0.5)
      await rowAction(page, defaults[1]!, "Remove")
      await page
        .getByRole("list", { name: "Hidden" })
        .getByRole("button", { name: /^Show .* again$/ })
        .click()
      await expect
        .poll(async () => (await order(page)).at(-1))
        .toBe(defaults[1])
      await reset(page).click()
      await expect.poll(() => order(page)).toEqual(defaults)
      await expect(reset(page)).toBeDisabled()
      await expect.poll(() => savedOrder(page)).toBeNull()
      await expect
        .poll(async () => Math.abs((await listTop(page)) - top))
        .toBeLessThanOrEqual(0.5)
      await tab(page, "My stations").click()
      await expect
        .poll(async () => Math.abs((await listTop(page)) - top))
        .toBeLessThanOrEqual(0.5)
    })
  })
}

test("All lines persists across station and My stations changes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  test.setTimeout(120_000)
  await openLineStatus(page)
  await tab(page, "All lines").click()
  const initial = await order(page)
  await rowAction(page, initial[1]!, "Move to top")
  const saved = [initial[1]!, initial[0]!, ...initial.slice(2)]
  await expect.poll(() => order(page)).toEqual(saved)
  await expect
    .poll(async () => JSON.parse((await savedOrder(page)) ?? "null"))
    .toEqual(saved)
  const stored = await savedOrder(page)
  await tab(page, "My stations").click()
  await addLine(page, "northern", 1440)
  expect(await savedOrder(page)).toBe(stored)
  await openLineStatus(page, KINGS_CROSS)
  await tab(page, "All lines").click()
  await expect.poll(() => order(page)).toEqual(saved)
  await tab(page, "My stations").click()
  await expect
    .poll(async () => (await order(page)).slice().sort())
    .toEqual(KINGS_CROSS_LINES)
})

test("All lines highlights the current station's lines", async ({ page }) => {
  test.setTimeout(120_000)
  for (const [url, lines] of [
    [BOARD, OXFORD_LINES],
    [KINGS_CROSS, KINGS_CROSS_LINES],
  ] as const) {
    await openLineStatus(page, url)
    await tab(page, "All lines").click()
    await expect.poll(() => order(page)).toHaveLength(LINE_ORDER.length)
    await expect
      .poll(() =>
        page
          .getByRole("list", { name: "Line status order" })
          .locator("li[data-at-station]")
          .evaluateAll((rows) =>
            rows.map((item) => item.getAttribute("data-search-id")).sort()
          )
      )
      .toEqual([...lines].sort())
    // The visible "at station" pill marks the same rows, and only those.
    const list = page.getByRole("list", { name: "Line status order" })
    await expect(
      list.locator("li[data-at-station]").filter({ hasText: "at station" })
    ).toHaveCount(lines.length)
    await expect(list.getByText("at station", { exact: true })).toHaveCount(
      lines.length
    )
  }
})

test("board keeps the URL order after loading", async ({ page }) => {
  test.setTimeout(150_000)
  const view =
    "/board/view?stop=940GZZLUOXC&embed=1#stop=940GZZLUOXC&p1=rail,status&s.lines=victoria,central&s.overview=selection&s.list=all"
  const headers = page.locator('header[class*="status-line"][data-line]')
  const statusOrder = () =>
    headers.evaluateAll((items) =>
      items.map((item) => item.getAttribute("data-line"))
    )
  // The board groups disrupted lines first, so live statuses decide the
  // order across groups. Take the order with nothing saved as the baseline.
  await page.goto(view)
  await expect.poll(statusOrder, { timeout: 60_000 }).toHaveLength(2)
  const baseline = await statusOrder()
  expect([...baseline].sort()).toEqual(["central", "victoria"])
  // A saved All lines order in the opposite direction must not change it.
  await page.goto("about:blank")
  await page.addInitScript(
    ({ key, value }) => localStorage.setItem(key, value),
    { key: STORAGE_KEY, value: JSON.stringify([...baseline].reverse()) }
  )
  await page.goto(view)
  await expect.poll(statusOrder, { timeout: 60_000 }).toEqual(baseline)
  await page.waitForTimeout(3_000)
  expect(await statusOrder()).toEqual(baseline)
})

test("station selection filters the live Line status board", async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.goto(`${BOARD}&s.overview=selection&s.list=stations`)
  const board = page.frameLocator("iframe").first()
  const central = board.locator('header[data-line="central"]').first()
  const farLine = board.getByText("Waterloo & City", { exact: true })
  const statusLoaded = board.getByText(/^(Service Disruptions|Good Service)$/)
  await expect(statusLoaded.first()).toBeVisible({ timeout: 60_000 })
  await expect(central).toBeVisible()
  await expect(farLine).toHaveCount(0)
  await page.goto("about:blank")
  await page.goto(BOARD)
  await expect(central).toBeVisible({ timeout: 60_000 })
  await expect(farLine).not.toHaveCount(0, { timeout: 60_000 })
})
