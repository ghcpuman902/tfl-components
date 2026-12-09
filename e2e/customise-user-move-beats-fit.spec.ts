import { expect, test, type Page } from "@playwright/test"
import { revealEditor, waitForMapSettled } from "./support/customise"

/**
 * The Customise bus map opens on the board's stop, then fits once to the
 * nearby stops when they arrive. A pan or zoom made while they load wins:
 * the fit must not undo it. With no move, the fit still happens.
 */

const NEARBY_DELAY_MS = 4_000

/** Holds back the nearby-stops server action (a POST with two numbers). */
const delayNearbyStops = async (page: Page) => {
  const state = { held: 0, released: 0 }
  await page.route(
    (url) => url.pathname.startsWith("/board"),
    async (route) => {
      const request = route.request()
      const isLatLon = /^\[\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*\]$/.test(
        request.postData() ?? ""
      )
      if (
        request.method() !== "POST" ||
        !request.headers()["next-action"] ||
        !isLatLon
      ) {
        await route.fallback()
        return
      }
      state.held += 1
      await new Promise((resolve) => setTimeout(resolve, NEARBY_DELAY_MS))
      state.released += 1
      await route.continue()
    }
  )
  return state
}

const openBusEditor = async (page: Page) => {
  await page.goto("/board")
  const editor = page.getByRole("button", { name: /^(Edit )?Buses$/ }).first()
  await revealEditor(page, editor)
  await editor.click()
  await page.locator("[data-editor-sheet]").first().waitFor({ timeout: 30_000 })
  const map = page
    .locator("[data-editor-sheet] [data-customise-editor-map]")
    .first()
  await expect(map).toHaveAttribute("data-map-zoom", /\d/, { timeout: 30_000 })
  return map
}

const zoomOfMap = async (map: ReturnType<Page["locator"]>) =>
  Number(await map.getAttribute("data-map-zoom"))

/** The nearby stops have come back and the editor lists them. */
const nearbyArrived = async (
  page: Page,
  state: { held: number; released: number }
) => {
  await expect.poll(() => state.held, { timeout: 30_000 }).toBeGreaterThan(0)
  await expect
    .poll(() => state.released >= state.held, { timeout: 30_000 })
    .toBe(true)
  await expect(
    page.locator("[data-editor-sheet] [data-nearby-list] li").first()
  ).toBeVisible({ timeout: 30_000 })
}

test.describe("Customise bus map: the person's move beats the opening fit", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("a zoom out made while the nearby stops load holds after they arrive", async ({
    page,
  }) => {
    const state = await delayNearbyStops(page)
    const map = await openBusEditor(page)
    const zoomOut = page
      .locator("[data-editor-sheet] .maplibregl-ctrl-zoom-out")
      .first()
    await zoomOut.waitFor({ timeout: 30_000 })
    const start = await zoomOfMap(map)
    await zoomOut.click()
    // The click lands inside the delay: the stops have not come back yet.
    expect(state.released).toBe(0)
    await waitForMapSettled(map)
    const zoomedOut = await zoomOfMap(map)

    await nearbyArrived(page, state)
    // Long enough for the fit (it runs once, with no animation) to have happened.
    await page.waitForTimeout(1_500)
    await waitForMapSettled(map)
    const after = await zoomOfMap(map)
    expect(after).toBeLessThan(start - 0.5)
    expect(Math.abs(after - zoomedOut)).toBeLessThan(0.05)
  })

  test("with no move, the map still fits once to the nearby stops", async ({
    page,
  }) => {
    const state = await delayNearbyStops(page)
    const map = await openBusEditor(page)
    await page
      .locator("[data-editor-sheet] .maplibregl-ctrl-zoom-out")
      .first()
      .waitFor({
        timeout: 30_000,
      })
    const start = await zoomOfMap(map)
    expect(state.released).toBe(0)

    await nearbyArrived(page, state)
    await expect
      .poll(async () => Math.abs((await zoomOfMap(map)) - start), {
        timeout: 10_000,
      })
      .toBeGreaterThan(0.05)
  })
})
