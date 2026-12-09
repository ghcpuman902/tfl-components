import { expect, test } from "@playwright/test"

// An open board polls these from an older deploy, so keys may be added, never removed or renamed.
const ARRIVAL = ["destinationName", "expectedArrival", "id", "lineId", "lineName", "modeName", "naptanId", "platformName", "stationName", "timeToStation", "towards", "vehicleId"]
const CONTRACT = [
  { path: "arrivals?stop=940GZZLUOXC", body: ["ok", "data"], row: ARRIVAL, rows: "data" },
  { path: "line-arrivals?lines=circle,district,hammersmith-city", body: ["ok", "arrivals"], row: ARRIVAL, rows: "arrivals" },
  { path: "status", body: ["ok", "data", "fetchedAt", "rateLimited"], row: ["id", "lineStatuses", "modeName", "name"], rows: "data" },
  { path: "docks?ids=BikePoints_1", body: ["ok", "data"], row: ["bikes", "docks", "eBikes", "id", "lat", "lon", "name", "spaces", "standardBikes"], rows: "data" },
] as const

test.describe("board api v1 contract", () => {
  for (const { path, body, row, rows } of CONTRACT) {
    test(path.replace(/\?.*$/, ""), async ({ request }) => {
      const response = await request.get(`/api/board/v1/${path}`)
      expect(response.status()).toBe(200)
      expect(response.headers()["cache-control"]).toMatch(/^public, max-age=0, s-maxage=\d+, stale-while-revalidate=\d+$/)
      const json = await response.json()
      expect(Object.keys(json)).toEqual(expect.arrayContaining([...body]))
      expect(json.ok).toBe(true)
      expect(json[rows].length).toBeGreaterThan(0)
      expect(Object.keys(json[rows][0])).toEqual(expect.arrayContaining([...row]))
    })
  }

  test("a refused request is never cached", async ({ request }) => {
    const response = await request.get("/api/board/v1/arrivals?stop=not%20a%20stop")
    expect(response.status()).toBe(400)
    expect(response.headers()["cache-control"]).toBe("no-store")
    expect(Object.keys(await response.json())).toEqual(expect.arrayContaining(["ok", "kind", "error"]))
  })
})
