import { expect, test, type Page } from "@playwright/test"

// A Board with three chosen docks, as a returning user has it in local storage.
const DRAFT_CHOSEN =
  '{"id":"cold-load-test","stage":2,"screenProfile":"large","stopName":null,"continueWithoutStop":false,"locationUsed":false,"lineIds":[],"nearbyModes":["bus","cycle"],"busStopsCustom":false,"busStopRoutes":{"490000173RC":null,"490000173RG":null},"cycleDockIds":["BikePoints_116","BikePoints_6","BikePoints_313"],"cycleDocksCustom":true,"statusLineIds":[],"statusOnlyThese":false,"keyMode":null,"setupStarted":true,"completedStages":[],"setupCompleted":false,"statusOrder":null,"statusOrderStopId":null,"layout":{"panels":[{"kind":"rail","column":"p1","on":true},{"kind":"bus","column":"p1","on":true},{"kind":"status","column":"p2","on":true},{"kind":"river","column":"p1","on":false},{"kind":"cycle","column":"p1","on":true}],"heights":{},"solo":null},"stopIds":[],"busStopIds":["490000173RC","490000173RG"],"riverStopIds":[]}'

// Cycle hire and River are on the board, but the nearest dock and pier have not been filled in yet.
const DRAFT_NEARBY =
  '{"id":"cold-load-nearby","stage":2,"screenProfile":"large","stopName":null,"continueWithoutStop":false,"locationUsed":false,"lineIds":[],"nearbyModes":["bus","cycle","river"],"busStopsCustom":false,"busStopRoutes":{"490000173RC":null,"490000173RG":null},"cycleDockIds":[],"cycleDocksCustom":false,"statusLineIds":[],"statusOnlyThese":false,"keyMode":null,"setupStarted":true,"completedStages":[],"setupCompleted":false,"statusOrder":null,"statusOrderStopId":null,"layout":{"panels":[{"kind":"rail","column":"p1","on":true},{"kind":"bus","column":"p1","on":true},{"kind":"status","column":"p2","on":true},{"kind":"river","column":"p1","on":true},{"kind":"cycle","column":"p1","on":true}],"heights":{},"solo":null},"stopIds":[],"busStopIds":["490000173RC","490000173RG"],"riverStopIds":[]}'

const DOCKS = ["Little Argyll Street", "Broadcasting House"]
const CONFIG = "[data-editor-sheet] [data-editor-config]"

const seedBoard = async (page: Page, draft: string) => {
  await page.addInitScript((stored) => {
    if (window.top !== window) return
    if (!localStorage.getItem("tfl-board-setup-draft.v2"))
      localStorage.setItem("tfl-board-setup-draft.v2", stored)
    const loads = Number(sessionStorage.getItem("coldLoads") ?? 0) + 1
    sessionStorage.setItem("coldLoads", String(loads))
    const note = (key: string, match: () => boolean) => {
      if (match()) sessionStorage.setItem(key, "1")
    }
    const watch = () => {
      note("sawEmpty", () => Boolean(document.querySelector("[data-cycle-empty]")))
      note("sawRiverEmpty", () => Boolean(document.querySelector("[data-river-empty]")))
    }
    watch()
    new MutationObserver(watch).observe(document.documentElement, {
      childList: true,
      subtree: true,
    })
  }, draft)
}

// Fresh context per test: the first navigation goes straight to /board and into Customise.
const coldOpen = async (page: Page, mode: string, draft = DRAFT_CHOSEN) => {
  await seedBoard(page, draft)
  await page.goto("/board")
  const editor = page.getByRole("button", { name: new RegExp(`^(Edit )?${mode}$`) }).first()
  await expect(async () => {
    if (!(await editor.isVisible())) {
      await page.getByRole("button", { name: "Customise", exact: true }).click()
    }
    await expect(editor).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 60_000 })
  const add = page.getByRole("button", { name: new RegExp(`(Add|Show) ${mode}`, "i") }).first()
  if (await add.isVisible()) await add.click()
  await editor.click()
  await expect(page.locator(CONFIG)).toBeVisible()
}

const documentLoads = (page: Page) =>
  page.evaluate(() => Number(sessionStorage.getItem("coldLoads")))

/** Hold every Board server action until `release` is called (or 20 s as a safety). */
const holdBoardActions = async (page: Page, pred?: (post: string) => boolean) => {
  let release: () => void = () => undefined
  const opened = new Promise<void>((done) => {
    release = done
  })
  const safety = new Promise<void>((done) => setTimeout(done, 20_000))
  await page.route("**/board", async (route) => {
    const request = route.request()
    const post = request.postData() ?? ""
    if (
      request.method() === "POST" &&
      request.headers()["next-action"] &&
      (!pred || pred(post))
    ) {
      await Promise.race([opened, safety])
    }
    return route.fallback()
  })
  return { release: () => release() }
}

test.describe("Customise on a cold first load", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("Cycle hire: the chosen docks show their names and the nearby docks load, with no reload", async ({ page }) => {
    await coldOpen(page, "Cycle hire")
    const config = page.locator(CONFIG)
    for (const name of DOCKS) {
      await expect(config.getByText(name).first()).toBeVisible({ timeout: 15_000 })
    }
    await expect(config.locator("[data-dock-skeleton]")).toHaveCount(0)
    await expect(page.locator("[data-nearby-list] li").first()).toBeVisible({ timeout: 15_000 })
    expect(await documentLoads(page)).toBe(1)
    expect(await page.evaluate(() => sessionStorage.getItem("sawEmpty"))).toBeNull()
  })

  test("Cycle hire: a dock read that fails once (a server action lost in a recompile) is tried again", async ({ page }) => {
    // Every dock read in the first 400 ms fails, as after a recompile or a deploy; later ones work.
    let failedAt = 0
    await page.route("**/board", async (route) => {
      const request = route.request()
      const dockRead =
        request.method() === "POST" &&
        request.headers()["next-action"] &&
        (request.postData() ?? "").includes("BikePoints_116")
      if (dockRead && (!failedAt || Date.now() - failedAt < 400)) {
        failedAt ||= Date.now()
        return route.fulfill({ status: 404, body: "Server action not found." })
      }
      return route.fallback()
    })
    await coldOpen(page, "Cycle hire")
    const config = page.locator(CONFIG)
    for (const name of DOCKS) {
      await expect(config.getByText(name).first()).toBeVisible({ timeout: 15_000 })
    }
    expect(failedAt).toBeGreaterThan(0)
    expect(await documentLoads(page)).toBe(1)
  })

  test("Cycle hire: a delayed dock read shows placeholder rows, not blank numbers", async ({ page }) => {
    const hold = await holdBoardActions(page, (post) => post.includes("BikePoints_"))
    await coldOpen(page, "Cycle hire")
    const config = page.locator(CONFIG)
    await expect(config.locator("[data-dock-skeleton]").first()).toBeVisible({ timeout: 8_000 })
    await expect(config.getByText("Little Argyll Street")).toHaveCount(0)
    expect(await page.evaluate(() => sessionStorage.getItem("sawEmpty"))).toBeNull()
    hold.release()
    for (const name of DOCKS) {
      await expect(config.getByText(name).first()).toBeVisible({ timeout: 15_000 })
    }
    await expect(config.locator("[data-dock-skeleton]")).toHaveCount(0)
  })

  test("Cycle hire: a delayed nearby fill shows a placeholder, not 'No dock yet'", async ({ page }) => {
    const hold = await holdBoardActions(page)
    await coldOpen(page, "Cycle hire", DRAFT_NEARBY)
    const config = page.locator(CONFIG)
    await expect(config.locator("[data-saved-loading]")).toBeVisible({ timeout: 8_000 })
    await expect(config).not.toContainText("No dock yet")
    expect(await page.evaluate(() => sessionStorage.getItem("sawEmpty"))).toBeNull()
    hold.release()
    await expect(config.locator("[data-saved-loading]")).toHaveCount(0, { timeout: 20_000 })
    await expect(config).not.toContainText("No dock yet")
  })

  test("River boats: a delayed nearby fill shows a placeholder, not 'No pier yet'", async ({ page }) => {
    const hold = await holdBoardActions(page)
    await coldOpen(page, "River boats", DRAFT_NEARBY)
    const config = page.locator(CONFIG)
    await expect(config.locator("[data-saved-loading]")).toBeVisible({ timeout: 8_000 })
    await expect(config).not.toContainText("No pier yet")
    expect(await page.evaluate(() => sessionStorage.getItem("sawRiverEmpty"))).toBeNull()
    hold.release()
    await expect(config.locator("[data-saved-loading]")).toHaveCount(0, { timeout: 20_000 })
  })

  for (const [mode, expected] of [
    ["Trains", /Lines, in board order/],
    ["Buses", /Oxford Circus Station/],
    ["River boats", /pier/i],
    ["Line status", /On the board/],
  ] as const) {
    test(`${mode}: the panel has its content, with no reload`, async ({ page }) => {
      await coldOpen(page, mode)
      await expect(page.locator(CONFIG)).toContainText(expected, { timeout: 15_000 })
      await expect(page.locator(`${CONFIG} [data-stop-skeleton]`)).toHaveCount(0, { timeout: 15_000 })
      expect(await documentLoads(page)).toBe(1)
    })
  }
})
