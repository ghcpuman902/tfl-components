import { expect, test, type Page } from "@playwright/test"

const SHEET = "[data-editor-sheet]"
const MAP = `${SHEET} [data-customise-editor-map]`
const CHOSEN = `${SHEET} section[aria-labelledby="customise-cycle-docks"] li`
const ROW = `${SHEET} [data-nearby-list] li button`

// A click on Customise before hydration does nothing, so retry until the part list shows.
const openCycle = async (page: Page) => {
  await page.goto("/board")
  const editor = page.getByRole("button", { name: "Cycle hire", exact: true })
  await expect(async () => {
    if (!(await editor.isVisible())) {
      await page.getByRole("button", { name: "Customise", exact: true }).click()
    }
    await expect(editor).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
  await editor.click()
  await expect(page.locator(MAP)).toHaveAttribute("data-map-center", /\d/, {
    timeout: 60_000,
  })
  await expect(page.locator(ROW).first()).toBeVisible({ timeout: 20_000 })
  await expect(page.locator(`${MAP} [data-point-id]`).first()).toBeAttached({
    timeout: 20_000,
  })
}

/** The map's centre once it has stopped changing. */
const settledCentre = async (page: Page) => {
  let last = ""
  await expect
    .poll(
      async () => {
        const now = (await page.locator(MAP).getAttribute("data-map-center")) ?? ""
        const same = now !== "" && now === last
        last = now
        return same
      },
      { intervals: [1_000], timeout: 20_000 }
    )
    .toBe(true)
  return last
}

test.describe("editor map at 1440px", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("a pin opens a preview with Add or Remove; a row toggles", async ({
    page,
  }) => {
    await openCycle(page)
    const before = await page.locator(CHOSEN).count()

    // A pin click changes nothing until its card's button is used.
    await page.locator(`${MAP} [data-point-id] button`).first().dispatchEvent("click")
    const card = page.locator(`${MAP} [data-pin-preview]`)
    await expect(card).toBeVisible()
    expect(await page.locator(CHOSEN).count()).toBe(before)
    await card.getByRole("button", { name: "Close preview" }).click()
    await expect(card).toHaveCount(0)

    // A row adds on the first click and takes off on the second, with no card.
    const rows = page.locator(ROW)
    const pressed = await rows.evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("aria-pressed"))
    )
    const row = rows.nth(pressed.indexOf("false"))
    const name = (await row.innerText()).split("\n")[0]!.trim()
    await row.click()
    const selected = rows.filter({ hasText: name }).first()
    await expect(selected).toHaveAttribute("aria-pressed", "true")
    await selected.click()
    await expect(rows.filter({ hasText: name }).first()).toHaveAttribute("aria-pressed", "false")
    await expect(card).toHaveCount(0)
  })

  test("hover links a row to its pin and choosing does not move the camera", async ({
    page,
  }) => {
    await openCycle(page)
    const centre = await settledCentre(page)
    const row = page.locator(ROW).first()
    await row.hover()
    await expect(page.locator(`${MAP} [data-point-id][data-hovered]`)).toHaveCount(1)
    await row.click()
    expect(await settledCentre(page)).toBe(centre)
  })
})

test.describe("an older shared link", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("keeps its bus stops and its routes when opened for editing", async ({
    page,
  }) => {
    await page.goto(
      "/board#stop=940GZZLUOXC&b.stop=490000173RC,490000173RG&b.routes=15"
    )
    // The builder takes the link into its draft and clears the hash.
    await expect
      .poll(() =>
        page.evaluate(() =>
          JSON.parse(
            window.localStorage.getItem("tfl-board-setup-draft.v2") ?? "null"
          )
        )
      )
      .toMatchObject({
        busStopIds: ["490000173RC", "490000173RG"],
        busStopRoutes: { "490000173RC": ["15"], "490000173RG": ["15"] },
      })
  })
})
