import { expect, test } from "@playwright/test"

/**
 * TfL data drifts ahead of the bundled station list. A Board set to a stop id
 * the bundle has never seen still shows TfL's rows, under TfL's name. Board
 * reads are answered here, so the check needs no TfL key and no live data.
 */

const STOP = "940GZZLUNEW1"

const prediction = (etaSec: number, vehicleId: string) => ({
  id: `p-${vehicleId}`,
  naptanId: STOP,
  stationName: "Brand New Underground Station",
  lineId: "victoria",
  lineName: "Victoria",
  modeName: "tube",
  platformName: "Northbound - Platform 1",
  destinationName: "Walthamstow Central Underground Station",
  towards: "Walthamstow Central",
  vehicleId,
  timeToStation: etaSec,
  expectedArrival: new Date(Date.now() + etaSec * 1000).toISOString(),
  brandNewField: { nested: true },
})

test.describe("board with a stop id the bundle does not know", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("shows the live rows instead of dropping them", async ({ page }) => {
    await page.route(/\/api\/board\/v1\/arrivals\?/, (route) =>
      route.fulfill({
        json: { ok: true, data: [prediction(120, "201"), prediction(420, "202")] },
        headers: { "cache-control": "no-store" },
      })
    )
    await page.route(/api\.tfl\.gov\.uk/, (route) => route.abort("failed"))

    await page.goto(`/board/view#stop=${STOP}&stopName=Brand+New&p1=rail`)
    const board = page.locator("[data-slot=arrivals-board]").first()
    await expect(board).toContainText("Walthamstow Central", { timeout: 30_000 })
  })
})
