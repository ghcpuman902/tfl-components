import { expect, test, type Page } from "@playwright/test"

// A tab left open across a deploy heals itself: one quiet reload at a safe
// moment, at most two per 10 minutes, then a Reload toast.

const HASH = "#stop=940GZZLUOXC&p1=rail&p2=status"
const CYCLE_HASH = "#stop=940GZZLUOXC&p2=cycle&c.docks=BikePoints_1"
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

/** Server actions answer as a newer deploy does when it no longer has them. */
const failActions = (page: Page, path: string) =>
  page.route(`**${path}`, (route) =>
    route.request().method() === "POST" && route.request().headers()["next-action"]
      ? route.fulfill({
          status: 409,
          headers: { "x-nextjs-action-not-found": "1", "content-type": "text/plain" },
          body: "Server Action unavailable.",
        })
      : route.fallback()
  )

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

  test("a failed action while hidden reloads once and keeps the hash and storage", async ({ page }) => {
    const loads = await setup(page, 0.999)
    await page.goto(`/board/view${HASH}`)
    await boardReady(page)
    await page.evaluate(({ key, value }) => localStorage.setItem(key, value), MARKER)
    const hash = await page.evaluate(() => location.hash)
    await failActions(page, "/board/view")
    await page.getByRole("button", { name: "Refresh" }).click()
    await expect(page.getByText("Failed to load arrivals.")).toBeVisible()
    await page.unroute("**/board/view")
    expect(loads).toHaveLength(1)
    await setHidden(page, true)
    await expect.poll(() => loads.length).toBe(2)
    await boardReady(page)
    expect(await page.evaluate(() => location.hash)).toBe(hash)
    expect(await page.evaluate((key) => localStorage.getItem(key), MARKER.key)).toBe(MARKER.value)
    await expectSettledCls(page, "hidden-409")
    expect(loads).toHaveLength(2)
  })

  test("an open dialog holds the reload until it closes", async ({ page }) => {
    const loads = await setup(page, 0)
    await page.goto(`/board/view${HASH}`)
    await boardReady(page)
    await page.getByRole("button", { name: "Share" }).click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await failActions(page, "/board/view")
    await expect(page.getByText("Failed to load arrivals.")).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(3_000)
    expect(loads).toHaveLength(1)
    await page.unroute("**/board/view")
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
    await failActions(page, "/board/view")
    await page.goto(`/board/view${HASH}`)
    await expect(page.getByText(TOAST)).toBeVisible({ timeout: 60_000 })
    expect(loads).toHaveLength(3)
    await page.waitForTimeout(5_000)
    expect(loads).toHaveLength(3)
    await expect(page.getByRole("button", { name: "Reload" })).toBeVisible()
    await expectSettledCls(page, "permanent-409")
  })

  test("a visible fullscreen board retries quietly and shows the toast after a minute", async ({ page }) => {
    test.setTimeout(150_000)
    const loads = await setup(page, 0)
    await page.goto(`/board/view${HASH}`)
    await boardReady(page)
    await page.getByRole("button", { name: "Full screen" }).click()
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true)
    await failActions(page, "/board/view")
    await expect(page.getByText("Failed to load arrivals.")).toBeVisible({ timeout: 30_000 })
    const staleAt = Date.now()
    await page.waitForTimeout(40_000)
    await expect(page.getByText(TOAST)).toHaveCount(0)
    await expect(page.getByText(TOAST)).toBeVisible({ timeout: 30_000 })
    expect(Date.now() - staleAt).toBeGreaterThan(60_000)
    expect(loads).toHaveLength(1)
    await expectSettledCls(page, "fullscreen-toast")
    await setHidden(page, true)
    await expect.poll(() => loads.length).toBe(2)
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
    const loads = await setup(page, 0)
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
    await expect.poll(() => loads.length, { timeout: 30_000 }).toBe(2)
    await expect(page.locator('[data-slot="cycle-hire-docks"], main').first()).toBeVisible()
    await expectSettledCls(page, "chunk")
    expect(loads).toHaveLength(2)
  })
})
