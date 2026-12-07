import { expect, test, type Page } from "@playwright/test"
import { LINE_ORDER } from "tfl-ts"
import { revealEditor } from "./support/customise"

// Oxford Circus on Trains, Line status By station (no s.lines in the link).
const BOARD = "/board#stop=940GZZLUOXC&p1=rail,status"
const HELP = "Shows the lines at the stations on your board."

const openLineStatus = async (page: Page) => {
  await page.goto("about:blank")
  await page.goto(BOARD)
  const editor = page
    .getByRole("button", { name: /^(Edit )?Line status$/ })
    .first()
  await revealEditor(page, editor)
  await editor.click()
}

const order = (page: Page) =>
  page
    .getByRole("list", { name: "Line status order" })
    .locator(":scope > li")
    .evaluateAll((rows) =>
      rows.map((row) => (row as HTMLElement).dataset.searchId ?? "")
    )

const mode = (page: Page) => ({
  byStation: page.getByRole("tab", { name: "By station", exact: true }),
  byLine: page.getByRole("tab", { name: "By line", exact: true }),
  follow: page.getByRole("button", {
    name: "Follow my board's stations",
    exact: true,
  }),
  following: page.getByText(
    "Following your board's stations: their lines come first.",
    { exact: true }
  ),
  help: page.getByText(HELP, { exact: true }),
})

const expectByStation = async (page: Page) => {
  const { byStation, byLine, follow, following, help } = mode(page)
  await expect(byStation).toHaveAttribute("aria-selected", "true")
  await expect(byLine).toHaveAttribute("aria-selected", "false")
  // One quiet line in the slot, never a button; the helper is folded into it.
  await expect(following).toBeVisible()
  await expect(help).toBeHidden()
  await expect(follow).toHaveCount(0)
}

/** Each tab takes a tap 44 px tall: its last pixel row, over the strip's border, still hits the tab. */
const expectTabTaps = async (page: Page) => {
  for (const name of ["By station", "By line"]) {
    const tab = page.getByRole("tab", { name, exact: true })
    const box = (await tab.boundingBox())!
    const hit = await tab.evaluate(
      (el, at) => el.contains(document.elementFromPoint(at.x, at.y)),
      { x: box.x + box.width / 2, y: box.y + 43.5 }
    )
    expect(hit).toBe(true)
  }
}

/** The list's top measured from the mode switch, so a scroll between reads never counts as a shift. */
const listTop = async (page: Page) => {
  const list = await page
    .getByRole("list", { name: "Line status order" })
    .boundingBox()
  const modes = await page
    .getByRole("tablist", { name: "Line status mode" })
    .boundingBox()
  return list!.y - modes!.y
}

/** The list top once the sheet has finished opening: two reads a frame apart agree. */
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

/** Zero layout shift: the list starts at the same y in both modes, on switching and after a first edit. */
const expectNoShift = async (page: Page) => {
  const { byStation, byLine, follow } = mode(page)
  await startsByStation(page)
  const top = await settledListTop(page)

  await byLine.click()
  await expectByLine(page)
  await expect
    .poll(async () => Math.abs((await listTop(page)) - top))
    .toBeLessThanOrEqual(0.5)

  await byStation.click()
  await expectByStation(page)
  await expect
    .poll(async () => Math.abs((await listTop(page)) - top))
    .toBeLessThanOrEqual(0.5)

  // First edit: move the first line down from its ⋯ menu (no line goes missing).
  const first = (await order(page))[0]!
  await page
    .getByRole("list", { name: "Line status order" })
    .locator(`:scope > li[data-search-id="${first}"]`)
    .getByRole("button", { name: / options$/ })
    .click()
  await page.getByRole("menuitem", { name: "Move down", exact: true }).click()
  await expectByLine(page)
  await expect.poll(async () => (await order(page))[1]).toBe(first)
  await expect
    .poll(async () => Math.abs((await listTop(page)) - top))
    .toBeLessThanOrEqual(0.5)

  await follow.click()
  await expectByStation(page)
  await expect
    .poll(async () => Math.abs((await listTop(page)) - top))
    .toBeLessThanOrEqual(0.5)
}

const expectByLine = async (page: Page) => {
  const { byStation, byLine, follow, help } = mode(page)
  await expect(byLine).toHaveAttribute("aria-selected", "true")
  await expect(byStation).toHaveAttribute("aria-selected", "false")
  await expect(follow).toBeVisible()
  await expect(help).toBeVisible()
  await expect(mode(page).following).toBeHidden()
}

/** By station, the Oxford Circus lines first; no station field in Line status. */
const startsByStation = async (page: Page) => {
  await expectByStation(page)
  await expect(page.locator("[data-editor-sheet] [role=combobox]")).toHaveCount(
    0
  )
  await expect
    .poll(async () => (await order(page)).slice(0, 3).sort())
    .toEqual(["bakerloo", "central", "victoria"])
  return order(page)
}

for (const width of [390, 1440]) {
  test.describe(`Line status list at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    test("station lines stay in place when other lines are toggled", async ({
      page,
    }) => {
      test.setTimeout(120_000)
      await openLineStatus(page)
      await startsByStation(page)
      expect((await order(page)).sort()).toEqual([
        "bakerloo",
        "central",
        "victoria",
      ])
      const top = await settledListTop(page)
      const list = page.getByRole("list", { name: "Line status order" })
      const firstRowOffset = async () => {
        const first = (await list.locator(":scope > li").first().boundingBox())!
        const tabs = (await page
          .getByRole("tablist", { name: "Line status mode" })
          .boundingBox())!
        return first.y - tabs.y
      }
      const firstY = await firstRowOffset()
      const show = page.getByRole("button", { name: "Show other lines" })
      await expect(show).toHaveAttribute("aria-expanded", "false")
      await show.click()
      const hide = page.getByRole("button", { name: "Hide other lines" })
      await expect(hide).toHaveAttribute("aria-expanded", "true")
      await expect
        .poll(async () => (await order(page)).length)
        .toBe(LINE_ORDER.length)
      await expect
        .poll(async () => Math.abs((await listTop(page)) - top))
        .toBeLessThanOrEqual(0.5)
      await expect
        .poll(async () => Math.abs((await firstRowOffset()) - firstY))
        .toBeLessThanOrEqual(0.5)
      await hide.click()
      await expect(show).toHaveAttribute("aria-expanded", "false")
      await expect.poll(async () => (await order(page)).length).toBe(3)
    })

    test("By line shows every board line without a toggle", async ({
      page,
    }) => {
      test.setTimeout(120_000)
      await openLineStatus(page)
      await startsByStation(page)
      await mode(page).byLine.click()
      await expectByLine(page)
      await expect
        .poll(async () => (await order(page)).length)
        .toBe(LINE_ORDER.length)
      await expect(
        page.getByRole("button", {
          name: /^(Show other lines|Hide other lines|Show all)/,
        })
      ).toHaveCount(0)
    })
  })
}

test.describe("Line status modes at 1440px", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("By station by default; removing a line picks By line; Follow my board's stations goes back", async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await openLineStatus(page)
    const before = await startsByStation(page)

    // Take one of the station's lines off from the network list.
    const central = page.locator(
      '[data-network-lines] [data-status-line="central"]'
    )
    await expect(central.locator("[data-chosen-mark]")).toBeVisible()
    await central.getByRole("button").click()
    await expect(central.locator("[data-chosen-mark]")).toHaveCount(0)
    await expectByLine(page)
    expect(await order(page)).not.toContain("central")

    await mode(page).follow.click()
    await expectByStation(page)
    await expect.poll(() => order(page)).toEqual(before)
  })

  test("the list starts at the same y in both modes", async ({ page }) => {
    test.setTimeout(120_000)
    await openLineStatus(page)
    await expectNoShift(page)
    await expectTabTaps(page)
  })

  test("removing a line keeps the list in place", async ({ page }) => {
    test.setTimeout(120_000)
    await openLineStatus(page)
    const before = await startsByStation(page)
    const top = await settledListTop(page)
    await page
      .getByRole("list", { name: "Line status order" })
      .locator(`:scope > li[data-search-id="${before[0]}"]`)
      .getByRole("button", { name: / options$/ })
      .click()
    await page.getByRole("menuitem", { name: "Remove", exact: true }).click()
    await expectByLine(page)
    await expect.poll(() => order(page)).not.toContain(before[0])
    await expect
      .poll(async () => Math.abs((await listTop(page)) - top))
      .toBeLessThanOrEqual(0.5)
  })
})

test.describe("Line status modes at 390px", () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test("By station by default, no Add lines with every line showing; hiding a line picks By line; Follow goes back", async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await openLineStatus(page)
    const before = await startsByStation(page)
    // Every line is on the board: nothing to add.
    await expect(
      page.getByRole("button", { name: "Add lines", exact: true })
    ).toHaveCount(0)

    // Drag the first line into Hidden.
    const first = before[0]!
    const grip = page
      .getByRole("list", { name: "Line status order" })
      .locator(`:scope > li[data-search-id="${first}"]`)
      .getByRole("button", { name: /^Drag .* to reorder/ })
    const zone = page.getByText("Drag a line here to leave it out")
    await zone.scrollIntoViewIfNeeded()
    const from = (await grip.boundingBox())!
    const to = (await zone.boundingBox())!
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
      steps: 16,
    })
    await page.mouse.up()
    await expect(
      page
        .getByRole("list", { name: "Hidden" })
        .locator(`[aria-label*="again"]`)
    ).toHaveCount(1)
    await expectByLine(page)
    expect(await order(page)).not.toContain(first)
    // A line is left out, so it can be added again.
    await expect(
      page.getByRole("button", { name: "Add lines", exact: true })
    ).toBeVisible()

    await mode(page).follow.click()
    await expectByStation(page)
    await expect.poll(() => order(page)).toEqual(before)
    await expect(
      page.getByRole("button", { name: "Add lines", exact: true })
    ).toHaveCount(0)
  })

  test("the list starts at the same y in both modes", async ({ page }) => {
    test.setTimeout(120_000)
    await openLineStatus(page)
    await expectNoShift(page)
    await expectTabTaps(page)
  })

  test("Remove in a row's ⋯ menu picks By line and offers Add lines; Follow brings it back", async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await openLineStatus(page)
    const before = await startsByStation(page)
    const top = await settledListTop(page)
    const first = before[0]!
    await page
      .getByRole("list", { name: "Line status order" })
      .locator(`:scope > li[data-search-id="${first}"]`)
      .getByRole("button", { name: / options$/ })
      .click()
    await page.getByRole("menuitem", { name: "Remove", exact: true }).click()
    await expectByLine(page)
    await expect.poll(() => order(page)).not.toContain(first)
    await expect(
      page.getByRole("button", { name: "Add lines", exact: true })
    ).toBeVisible()
    await expect
      .poll(async () => Math.abs((await listTop(page)) - top))
      .toBeLessThanOrEqual(0.5)
    const listBox = (await page
      .getByRole("list", { name: "Line status order" })
      .boundingBox())!
    const addBox = (await page
      .getByRole("button", { name: "Add lines", exact: true })
      .boundingBox())!
    expect(addBox.y).toBeGreaterThan(listBox.y + listBox.height)

    await mode(page).follow.click()
    await expectByStation(page)
    await expect.poll(() => order(page)).toEqual(before)
    await expect(
      page.getByRole("button", { name: "Add lines", exact: true })
    ).toHaveCount(0)
  })
})
