import { expect, test, type Page } from "@playwright/test"

// A tab left open across a deploy heals itself: one quiet reload at a safe
// moment, at most two per 10 minutes, then a Reload toast.

const HASH = "#stop=940GZZLUOXC&p1=rail&p2=status"
const CYCLE_HASH = "#stop=940GZZLUOXC&p1=rail&p2=cycle&c.docks=BikePoints_1"
const BOARD_API = "**/api/board/v1/**"
const TOAST = "A newer version of this page is ready."
const MARKER = { key: "tfl-board-glance-pin.v1", value: '{"v":1,"probe":true}' }

declare global {
  interface Window {
    __shifts?: { value: number; startTime: number }[]
  }
}

const setup = async (page: Page, random?: number) => {
  await page.addInitScript((value) => {
    if (value !== null) Math.random = () => value
    window.__shifts = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & {
        value: number
        hadRecentInput: boolean
      })[]) {
        if (!entry.hadRecentInput) {
          window.__shifts?.push({ value: entry.value, startTime: entry.startTime })
        }
      }
    }).observe({ type: "layout-shift", buffered: true })
  }, random ?? null)
  const loads: string[] = []
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      loads.push(request.url())
    }
  })
  return loads
}

/** The Board routes answer as a newer deploy would if it had dropped them. */
const dropRoutes = (page: Page) =>
  page.route(BOARD_API, (route) =>
    route.fulfill({ status: 404, contentType: "text/html", body: "<h1>404</h1>" })
  )

const fullscreen = async (page: Page) => {
  await page.getByRole("button", { name: "Full screen" }).click()
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true)
}

/** Board route answers with data, counted from now. */
const countAnswers = (page: Page) => {
  let answers = 0
  page.on("response", (response) => {
    if (response.url().includes("/api/board/v1/") && response.ok()) answers++
  })
  return () => answers
}

const setHidden = (page: Page, hidden: boolean) =>
  page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (value ? "hidden" : "visible"),
    })
    Object.defineProperty(document, "hidden", { configurable: true, get: () => value })
    document.dispatchEvent(new Event("visibilitychange"))
  }, hidden)

const boardReady = (page: Page) =>
  expect(
    page.locator('[data-slot="arrivals-board"] [data-slot="arrivals-group"]').first()
  ).toBeVisible({ timeout: 30_000 })

/** Worst layout-shift session window on the current document, as board-cls measures it. */
const cls = (page: Page) =>
  page.evaluate(() => {
    let worst = 0
    let current = 0
    let first = 0
    let last = 0
    for (const shift of window.__shifts ?? []) {
      if (current > 0 && shift.startTime - last < 1_000 && shift.startTime - first < 5_000) {
        current += shift.value
      } else {
        current = shift.value
        first = shift.startTime
      }
      last = shift.startTime
      worst = Math.max(worst, current)
    }
    return worst
  })

const expectSettledCls = async (page: Page, name: string) => {
  await page.waitForTimeout(2_000)
  const value = await cls(page)
  console.log(`CLS ${name}: ${value.toFixed(4)}`)
  expect(value).toBeLessThan(0.1)
}

test.describe("Board after a deploy", () => {
  test.describe.configure({ timeout: 120_000 })
  test.use({ viewport: { width: 1280, height: 900 } })

  test("a dropped route while hidden reloads once and keeps the hash and storage", async ({ page }) => {
    const loads = await setup(page, 0.999)
    await page.goto(`/board/view${HASH}`)
    await boardReady(page)
    await page.evaluate(({ key, value }) => localStorage.setItem(key, value), MARKER)
    const hash = await page.evaluate(() => location.hash)
    await dropRoutes(page)
    await page.getByRole("button", { name: "Refresh" }).click()
    await expect(page.getByText("Failed to load arrivals.")).toBeVisible()
    await page.unroute(BOARD_API)
    expect(loads).toHaveLength(1)
    await setHidden(page, true)
    await expect.poll(() => loads.length).toBe(2)
    await boardReady(page)
    expect(await page.evaluate(() => location.hash)).toBe(hash)
    expect(await page.evaluate((key) => localStorage.getItem(key), MARKER.key)).toBe(MARKER.value)
    await expectSettledCls(page, "hidden-dropped-route")
    expect(loads).toHaveLength(2)
  })

  test("an open dialog holds the reload until it closes", async ({ page }) => {
    const loads = await setup(page, 0)
    await page.goto(`/board/view${HASH}`)
    await boardReady(page)
    await page.getByRole("button", { name: "Share" }).click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await dropRoutes(page)
    await expect(page.getByText("Failed to load arrivals.")).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(3_000)
    expect(loads).toHaveLength(1)
    await page.unroute(BOARD_API)
    await page.keyboard.press("Escape")
    await expect.poll(() => loads.length).toBe(2)
    await boardReady(page)
    await expectSettledCls(page, "dialog")
  })

  test("a focused field holds the reload until it blurs", async ({ page }) => {
    const loads = await setup(page, 0)
    await page.goto("/board")
    const field = page.getByRole("combobox").first()
    await expect(field).toBeVisible({ timeout: 30_000 })
    // Hydrated: the guard listens from the first effect.
    await page.waitForLoadState("networkidle")
    await field.focus()
    await page.evaluate(() => {
      const error = new Error("Failed to load chunk /_next/static/chunks/gone.js")
      error.name = "ChunkLoadError"
      void Promise.reject(error)
    })
    await page.waitForTimeout(3_000)
    expect(loads).toHaveLength(1)
    await field.blur()
    await expect.poll(() => loads.length).toBe(2)
    await expectSettledCls(page, "focused-field")
  })

  test("a newer deploy id reloads once", async ({ page }) => {
    const loads = await setup(page, 0)
    let id = "dpl_a"
    await page.route("**/api/version", (route) => route.fulfill({ json: { id } }))
    await page.goto(`/board/view${HASH}`)
    await boardReady(page)
    id = "dpl_b"
    await setHidden(page, true)
    await setHidden(page, false)
    await expect.poll(() => loads.length).toBe(2)
    await boardReady(page)
    await setHidden(page, true)
    await setHidden(page, false)
    await page.waitForTimeout(3_000)
    expect(loads).toHaveLength(2)
    await expectSettledCls(page, "new-version")
  })

  test("a deploy that keeps failing stops at two reloads and shows the toast", async ({ page }) => {
    const loads = await setup(page, 0)
    await dropRoutes(page)
    await page.goto(`/board/view${HASH}`)
    await expect(page.getByText(TOAST)).toBeVisible({ timeout: 60_000 })
    expect(loads).toHaveLength(3)
    await page.waitForTimeout(5_000)
    expect(loads).toHaveLength(3)
    await expect(page.getByRole("button", { name: "Reload" })).toBeVisible()
    await expectSettledCls(page, "permanent-skew")
  })

  test("a visible fullscreen board keeps its live data across a deploy, then reloads once hidden", async ({ page }) => {
    test.setTimeout(150_000)
    const loads = await setup(page, 0)
    let id = "dpl_a"
    await page.route("**/api/version", (route) => route.fulfill({ json: { id } }))
    await page.goto(`/board/view${HASH}`)
    await boardReady(page)
    await fullscreen(page)
    const answers = countAnswers(page)
    id = "dpl_b"
    // The version check runs on a timer; this event runs it now.
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
    await page.waitForTimeout(75_000)
    expect(loads).toHaveLength(1)
    await expect(page.getByText(TOAST)).toHaveCount(0)
    await expect(page.getByText("Failed to load arrivals.")).toHaveCount(0)
    expect(answers()).toBeGreaterThanOrEqual(3)
    await boardReady(page)
    await expectSettledCls(page, "fullscreen-live-across-deploy")
    await setHidden(page, true)
    await expect.poll(() => loads.length).toBe(2)
  })

  test("a Home Screen board keeps its live data across a deploy, then reloads once hidden", async ({ page }) => {
    const loads = await setup(page, 0)
    await page.addInitScript(() => {
      const matchMedia = window.matchMedia.bind(window)
      // Playwright cannot emulate display-mode; report standalone as a Home Screen app does.
      window.matchMedia = (query) =>
        new Proxy(matchMedia(query), {
          get: (list, key) => {
            if (key === "matches" && query.includes("display-mode: standalone")) return true
            const value = Reflect.get(list, key, list)
            return typeof value === "function" ? value.bind(list) : value
          },
        })
    })
    let id = "dpl_a"
    await page.route("**/api/version", (route) => route.fulfill({ json: { id } }))
    await page.goto(`/board/view${HASH}`)
    await boardReady(page)
    const answers = countAnswers(page)
    id = "dpl_b"
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
    await page.waitForTimeout(45_000)
    expect(loads).toHaveLength(1)
    await expect(page.getByText(TOAST)).toHaveCount(0)
    expect(answers()).toBeGreaterThanOrEqual(2)
    await boardReady(page)
    await expectSettledCls(page, "home-screen-live-across-deploy")
    await setHidden(page, true)
    await expect.poll(() => loads.length).toBe(2)
  })

  test("a visible fullscreen board whose data stopped for two minutes reloads once", async ({ page }) => {
    test.setTimeout(240_000)
    const loads = await setup(page, 0)
    await page.goto(`/board/view${HASH}`)
    await boardReady(page)
    await fullscreen(page)
    let stopped = true
    page.on("request", (request) => {
      if (request.isNavigationRequest()) stopped = false
    })
    await page.route(BOARD_API, (route) => (stopped ? route.abort() : route.fallback()))
    const stoppedAt = Date.now()
    await expect(page.getByText("Failed to load arrivals.")).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => loads.length, { timeout: 180_000, intervals: [1_000] }).toBe(2)
    expect(Date.now() - stoppedAt).toBeGreaterThan(120_000)
    await boardReady(page)
    await expect(page.getByText(TOAST)).toHaveCount(0)
    await expectSettledCls(page, "fullscreen-data-stopped")
    expect(loads).toHaveLength(2)
  })

  test("a tab hidden for days reloads when it is seen again", async ({ page }) => {
    const loads = await setup(page, 0)
    await page.goto(`/board/view${HASH}`)
    await boardReady(page)
    await setHidden(page, true)
    await page.evaluate(() => {
      const now = Date.now
      Date.now = () => now() + 2 * 24 * 60 * 60_000
    })
    expect(loads).toHaveLength(1)
    await setHidden(page, false)
    await expect.poll(() => loads.length).toBe(2)
    await boardReady(page)
    await expectSettledCls(page, "hidden-for-days")
  })

  test("a chunk from the old deploy that fails to load reloads once", async ({ page }) => {
    // Unpinned: the map draws no tiles when Math.random is a constant.
    const loads = await setup(page)
    await page.goto(`/board/view${HASH}`)
    await boardReady(page)
    let armed = true
    page.on("request", (request) => {
      if (request.isNavigationRequest()) armed = false
    })
    await page.route("**/_next/static/chunks/**", (route) =>
      armed ? route.abort() : route.fallback()
    )
    await page.evaluate((hash) => {
      location.hash = hash
    }, CYCLE_HASH)
    const docks = page.waitForResponse(
      (response) => response.url().includes("/api/board/v1/docks") && response.ok(),
      { timeout: 60_000 }
    )
    await expect.poll(() => loads.length, { timeout: 45_000 }).toBe(2)
    await boardReady(page)
    await docks
    await expect(page.getByRole("region", { name: /Cycle hire map/ })).toBeVisible()
    await expectSettledCls(page, "chunk")
    // Let the map paint its tiles for the closing still.
    await page.waitForTimeout(3_000)
    expect(loads).toHaveLength(2)
  })
})
