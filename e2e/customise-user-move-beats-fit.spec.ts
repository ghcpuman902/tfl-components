import { expect, test, type Page } from "@playwright/test"
import { revealEditor, waitForMapSettled } from "./support/customise"

/**
 * The Customise bus map opens on the board's stop, then fits once to the
 * nearby stops when they arrive. A pan or zoom made while they load wins:
 * the fit must not undo it. With no move, the fit still happens.
 */

/** A safety cap only: the test releases the stops itself, well before this. */
const NEARBY_CAP_MS = 4_000

type NearbyGate = {
  held: number
  released: number
  capped: boolean
  /** Lets the held nearby stops through. */
  release: () => void
  /** Starts the cap; it lets the stops through if the test never does. */
  startCap: () => void
}

/**
 * Holds the nearby-stops server action (a POST with two numbers) until the
 * test releases it, so the person's move always lands first.
 */
const holdNearbyStops = async (page: Page): Promise<NearbyGate> => {
  let open = () => {}
  const opened = new Promise<void>((resolve) => {
    open = resolve
  })
  let cap: ReturnType<typeof setTimeout> | undefined
  const gate: NearbyGate = {
    held: 0,
    released: 0,
    capped: false,
    release: () => {
      clearTimeout(cap)
      open()
    },
    startCap: () => {
      cap = setTimeout(() => {
        gate.capped = true
        open()
      }, NEARBY_CAP_MS)
    },
  }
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
      gate.held += 1
      await opened
      gate.released += 1
      await route.continue()
    }
  )
  return gate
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
const nearbyArrived = async (page: Page, state: NearbyGate) => {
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
    const gate = await holdNearbyStops(page)
    const map = await openBusEditor(page)
    gate.startCap()
    const zoomOut = page
      .locator("[data-editor-sheet] .maplibregl-ctrl-zoom-out")
      .first()
    const start = await zoomOfMap(map)
    await zoomOut.click()
    await waitForMapSettled(map)
    const zoomedOut = await zoomOfMap(map)
    expect(zoomedOut).toBeLessThan(start - 0.5)
    // The stops are still held: only now do they come back.
    await expect.poll(() => gate.held, { timeout: 30_000 }).toBeGreaterThan(0)
    expect(gate.capped).toBe(false)
    expect(gate.released).toBe(0)
    gate.release()

    await nearbyArrived(page, gate)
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
    const gate = await holdNearbyStops(page)
    const map = await openBusEditor(page)
    gate.startCap()
    await waitForMapSettled(map)
    const start = await zoomOfMap(map)
    await expect.poll(() => gate.held, { timeout: 30_000 }).toBeGreaterThan(0)
    expect(gate.capped).toBe(false)
    expect(gate.released).toBe(0)
    gate.release()

    await nearbyArrived(page, gate)
    await expect
      .poll(async () => Math.abs((await zoomOfMap(map)) - start), {
        timeout: 10_000,
      })
      .toBeGreaterThan(0.05)
  })
})
