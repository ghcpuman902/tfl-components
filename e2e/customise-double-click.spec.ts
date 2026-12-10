import { expect, test, type Page, type Request } from "@playwright/test"
import { revealEditor } from "./support/customise"

/** Counts the server actions still in flight: live results and each row's details arrive through them. */
const trackServerActions = (page: Page) => {
  const pending = new Set<Request>()
  page.on("request", (request) => {
    if (request.headers()["next-action"]) pending.add(request)
  })
  page.on("requestfinished", (request) => pending.delete(request))
  page.on("requestfailed", (request) => pending.delete(request))
  return () => pending.size
}

/** Waits until no server action is in flight and no search result has appeared, left or moved for a second. */
const waitForSettledResults = async (page: Page, pendingActions: () => number) => {
  const list = page.locator('[data-search-results="contained"]')
  let previous = ""
  let quietSince = 0
  await expect
    .poll(
      async () => {
        const current = await list.evaluate((element) =>
          JSON.stringify(
            Array.from(element.querySelectorAll('[role="option"]'), (option) => {
              const { x, y, width, height } = option.getBoundingClientRect()
              return [option.getAttribute("data-search-id"), x, y, width, height]
            })
          )
        )
        if (pendingActions() > 0 || current !== previous) {
          previous = current
          quietSince = Date.now()
        }
        return Date.now() - quietSince
      },
      { timeout: 45_000, intervals: [100] }
    )
    .toBeGreaterThanOrEqual(1_000)
}

for (const mode of ["Trains", "Buses"] as const) {
  for (const width of [1440, 390]) {
    test.describe(`${mode} at ${width}px`, () => {
      test.use({ viewport: { width, height: 900 }, hasTouch: width === 390, isMobile: width === 390 })

      test("a rapid double activation leaves one chosen stop", async ({ page }) => {
        test.setTimeout(120_000)
        const pendingActions = trackServerActions(page)
        await page.goto("/board")
        const editor = page.getByRole("button", { name: new RegExp(`^(Edit )?${mode}$`) }).first()
        await revealEditor(page, editor)
        await editor.click()
        const section = mode === "Trains" ? "customise-rail-stations" : "customise-bus-stops"
        const configured = page.locator(`[data-editor-sheet] section[aria-labelledby="${section}"] li[data-search-id]`)
        if (width === 390) await page.getByRole("button", { name: mode === "Trains" ? "Add stations" : "Add stops", exact: true }).click()
        const search = page.getByRole("combobox").last()
        await search.fill("Street")
        const results = page.locator('[data-search-results="contained"] [role="option"]')
        const candidate = results.filter({ has: page.locator("[data-add-mark]") }).first()
        await expect(candidate).toBeVisible({ timeout: 30_000 })
        await waitForSettledResults(page, pendingActions)
        // Counted once the chosen list has loaded too, and before anything is added.
        const before = await configured.count()
        const id = await candidate.getAttribute("data-search-id")
        expect(id).toBeTruthy()
        // Held by id: "the first addable result" becomes another row as soon as this one is chosen.
        const result = page.locator(`[data-search-results="contained"] [role="option"][data-search-id="${id}"]`)
        if (width === 390) {
          await result.scrollIntoViewIfNeeded()
          const box = await result.boundingBox()
          if (!box) throw new Error("Search result has no bounding box")
          const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
          // The taps go to a point, not an element: make sure this result is what lies there.
          expect(await result.evaluate((row, at) => row.contains(document.elementFromPoint(at.x, at.y)), point)).toBe(true)
          // Both taps are queued at once, so the gap between them is the browser's, not the test runner's:
          // awaiting each tap lets a busy machine stretch it past the app's half-second double-tap window.
          const cdp = await page.context().newCDPSession(page)
          const touch = (type: "touchStart" | "touchEnd") =>
            cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchStart" ? [point] : [] })
          await Promise.all([touch("touchStart"), touch("touchEnd"), touch("touchStart"), touch("touchEnd")])
          await page.locator('[data-editor-sheet="add"]').getByRole("button", { name: "Done" }).click()
        } else {
          await result.dblclick()
          await expect(result.locator("[data-chosen-mark]")).toBeVisible()
        }
        await expect(configured).toHaveCount(before + 1)
        await expect(page.locator(`[data-editor-sheet] section[aria-labelledby="${section}"] li[data-search-id="${id}"]`)).toHaveCount(1)
      })
    })
  }
}
