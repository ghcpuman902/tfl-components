import { expect, test, type Page } from "@playwright/test"

// Board list view with e-bike numbers in the 1-tile, 2-column layout.
// Docks and e-bikes are mocked so every state shows at once on one page:
// - 4-bike dock (<=4 -> up to 4 bikes, no "+N")
// - 6-bike dock (>4 -> max 3 bikes + "+3 low")
// - 12-bike 4-digit clash dock (>4 -> max 3 bikes + "+9 more")
// - 0-ebike dock, website range-only dock, counts-only dock

const dock = (
  id: string,
  name: string,
  standardBikes: number,
  eBikes: number,
  spaces: number
) => ({
  id,
  name,
  lat: 51.51,
  lon: -0.1,
  docks: standardBikes + eBikes + spaces,
  bikes: standardBikes + eBikes,
  standardBikes,
  eBikes,
  spaces,
  brokenDocks: 0,
  isInstalled: true,
  isLocked: false,
  isTemporary: false,
  additionalProperties: [],
})

const DOCKS = [
  dock("BikePoints_101", "Nesham Street, Wapping", 4, 4, 8),
  dock("BikePoints_14", "Stonecutter Street, Holborn", 2, 12, 6),
  dock("BikePoints_208", "Bishopsgate, City", 5, 6, 7),
  dock("BikePoints_1", "River Street, Clerkenwell", 9, 0, 11),
  dock("BikePoints_46", "Queen Street 1, Bank", 3, 2, 9),
  dock("BikePoints_303", "Albert Gate, Hyde Park", 7, 2, 5),
]

const bike = (id: string | null, rangeMiles: number) => ({
  id,
  rangeMiles,
  batteryPercent: null,
  low: rangeMiles < 5,
})

const EBIKES = [
  {
    bikePointId: "BikePoints_101",
    source: "lyft",
    eBikes: [
      bike("60163", 36.2),
      bike("62624", 24.4),
      bike("61509", 16.5),
      bike("60872", 11.2),
    ],
    fetchedAt: 1,
  },
  {
    bikePointId: "BikePoints_14",
    source: "lyft",
    eBikes: [
      bike("61116", 34.4),
      bike("63116", 26.7),
      bike("60512", 21.3),
      bike("61207", 17.6),
      bike("60841", 14.2),
      bike("61932", 12.9),
      bike("62305", 10.4),
      bike("61420", 9.1),
      bike("60765", 7.8),
      bike("61889", 6.2),
      bike("62480", 3.2),
      bike("60991", 1.5),
    ],
    fetchedAt: 1,
  },
  {
    bikePointId: "BikePoints_208",
    source: "lyft",
    eBikes: [
      bike("60411", 31.0),
      bike("62718", 22.5),
      bike("61329", 14.0),
      bike("60243", 3.1),
      bike("61904", 2.0),
      bike("60771", 1.4),
    ],
    fetchedAt: 1,
  },
  {
    bikePointId: "BikePoints_46",
    source: "website",
    eBikes: [bike(null, 30.2), bike(null, 12.4)],
    fetchedAt: 1,
  },
  { bikePointId: "BikePoints_303", source: "counts", eBikes: [], fetchedAt: 1 },
]

const HASH_MOBILE =
  "#p1=cycle&c.docks=" +
  DOCKS.map((d) => d.id).join(",") +
  "&c.surface=display&c.tiles=8"

const HASH_DESKTOP =
  "#p1=cycle&p2=status&c.docks=" +
  DOCKS.map((d) => d.id).join(",") +
  "&c.surface=display&c.tiles=8"

const mock = async (page: Page, eBikes: "ok" | "error") => {
  await page.route("**/api/board/v1/docks?**", (route) => {
    const ids =
      new URL(route.request().url()).searchParams.get("ids")?.split(",") ?? []
    return route.fulfill({
      json: { ok: true, data: DOCKS.filter((d) => ids.includes(d.id)) },
    })
  })
  await page.route("**/api/board/v1/status**", (route) =>
    route.fulfill({ json: { ok: true, data: [] } })
  )
  await page.route("**/api/board/v1/dock-ebikes?**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600))
    if (eBikes === "error") return route.fulfill({ status: 500, body: "" })
    return route.fulfill({ json: { ok: true, data: EBIKES } })
  })
}

const tileGeometry = (page: Page) =>
  page.evaluate(() => {
    const tiles = [
      ...document.querySelectorAll(
        '[aria-label="Cycle hire docks"] [data-dock-tile]'
      ),
    ]
    return tiles.map((tile) => {
      const r = tile.getBoundingClientRect()
      const bar = tile
        .querySelector("[data-dock-slot-bar]")
        ?.getBoundingClientRect()
      const line = tile
        .querySelector("[data-ebike-line]")
        ?.getBoundingClientRect()
      return {
        top: Math.round(r.top),
        height: Math.round(r.height),
        barLeft: bar ? Math.round(bar.left) : null,
        barRight: bar ? Math.round(bar.right) : null,
        lineRight: line ? Math.round(line.right) : null,
      }
    })
  })

test("Desktop keeps uniform 1-tile height, aligns slot bars, and applies the 4-slot cap", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await mock(page, "ok")
  await page.goto("/board/view" + HASH_DESKTOP)
  const card = page.locator('[aria-label="Cycle hire docks"]').first()
  await expect(card.getByText("Nesham Street, Wapping")).toBeVisible({
    timeout: 60_000,
  })
  const before = await tileGeometry(page)

  const lines = card.locator("[data-ebike-line]")
  await expect(lines).toHaveCount(4)

  // <= 4 bikes: all 4 full 5-digit numbers, no "+N".
  await expect(lines.nth(0)).toContainText("60163")
  await expect(lines.nth(0)).toContainText("60872")
  await expect(lines.nth(0)).not.toContainText("+")

  // > 4 bikes (12 bikes, 4-digit clash): capped at 3 full bikes + "+9 more".
  await expect(lines.nth(1)).toContainText("61116")
  await expect(lines.nth(1)).toContainText("60512")
  await expect(lines.nth(1)).not.toContainText("61207")
  await expect(lines.nth(1)).toContainText("+9 more")

  // > 4 bikes (6 bikes, 3 hidden all low): capped at 3 full bikes + "+3 low".
  await expect(lines.nth(2)).toContainText("60411")
  await expect(lines.nth(2)).toContainText("+3 low")

  // Website range-only fallback.
  await expect(lines.nth(3)).toHaveText("30 mi12 mi")

  // E-bikes appear before Bikes in counts.
  const firstDock = card.locator('div[aria-label^="Nesham Street"]').first()
  await expect(firstDock).toHaveAttribute(
    "aria-label",
    /4 e-bikes, 4 bikes, 8 spaces/
  )

  // Strictly 1-tile (48px) height, zero shift on load, aligned slot bars, no overlap.
  const after = await tileGeometry(page)
  expect(after.map((t) => t.top)).toEqual(before.map((t) => t.top))
  expect(after.map((t) => t.height)).toEqual([48, 48, 48, 48, 48, 48])
  const barLefts = new Set(after.map((t) => t.barLeft))
  const barRights = new Set(after.map((t) => t.barRight))
  expect(barLefts.size).toBe(1)
  expect(barRights.size).toBe(1)
  for (const t of after) {
    // Right slot bar grows to fill remaining width on desktop (505px on 817px card).
    expect((t.barRight ?? 0) - (t.barLeft ?? 0)).toBeGreaterThan(400)
    if (t.lineRight !== null && t.barLeft !== null) {
      expect(t.lineRight).toBeLessThan(t.barLeft)
    }
  }
})

test("Mobile shortens counts via container query, fits left column without collision, and opens popover", async ({
  page,
}) => {
  await page.setViewportSize({ width: 405, height: 844 })
  await mock(page, "ok")
  await page.goto("/board/view" + HASH_MOBILE)
  const card = page.locator('[aria-label="Cycle hire docks"]').first()
  await expect(card.getByText("Nesham Street, Wapping")).toBeVisible({
    timeout: 60_000,
  })
  const before = await tileGeometry(page)

  const lines = card.locator("[data-ebike-line]")
  await expect(lines).toHaveCount(4)

  // 4-bike dock drops to 3-digit suffix-only so all 4 bikes fit with no "+N".
  await expect(lines.nth(0)).toContainText("163")
  await expect(lines.nth(0)).toContainText("872")
  await expect(lines.nth(0)).not.toContainText("60163")
  await expect(lines.nth(0)).not.toContainText("+")

  // 12-bike 4-digit dock fits 2 bikes + "+10 more" on tight mobile left column.
  await expect(lines.nth(1)).toContainText("+10 more")

  // 6-bike dock drops to 3-digit suffix-only to fit 3 bikes + "+3 low".
  await expect(lines.nth(2)).toContainText("411")
  await expect(lines.nth(2)).not.toContainText("60411")
  await expect(lines.nth(2)).toContainText("+3 low")

  // Uniform 48px height, zero shift, aligned bars, no collision.
  const after = await tileGeometry(page)
  expect(after.map((t) => t.top)).toEqual(before.map((t) => t.top))
  expect(after.map((t) => t.height)).toEqual([48, 48, 48, 48, 48, 48])
  expect(new Set(after.map((t) => t.barLeft)).size).toBe(1)
  expect(new Set(after.map((t) => t.barRight)).size).toBe(1)
  for (const t of after) {
    if (t.lineRight !== null && t.barLeft !== null) {
      expect(t.lineRight).toBeLessThan(t.barLeft)
    }
  }

  await lines.nth(1).getByRole("button").click()
  const detail = page.locator("[data-ebike-detail]")
  await expect(detail).toContainText("12 e-bikes, best range first")
  await expect(detail).toContainText("61116")
  await expect(detail).toContainText("60991")
})

test("Board docks stay uniform 1-tile height with zero shift when e-bike data fails", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mock(page, "error")
  const answered = page.waitForEvent("requestfinished", (r) =>
    r.url().includes("dock-ebikes")
  )
  await page.goto("/board/view" + HASH_MOBILE)
  const card = page.locator('[aria-label="Cycle hire docks"]').first()
  await expect(card.getByText("Nesham Street, Wapping")).toBeVisible({
    timeout: 60_000,
  })
  const before = await tileGeometry(page)
  await answered
  await expect(card.locator("[data-ebike-line]")).toHaveCount(0)
  await expect(card.getByRole("alert")).toHaveCount(0)
  const after = await tileGeometry(page)
  expect(after.map((t) => t.top)).toEqual(before.map((t) => t.top))
  expect(after.map((t) => t.height)).toEqual([48, 48, 48, 48, 48, 48])
})

test("Narrow 380px card on desktop uses narrow right column and shortens counts via container query", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await mock(page, "ok")
  await page.addInitScript(() => {
    const inject = () => {
      if (document.getElementById("__narrow380")) return
      const s = document.createElement("style")
      s.id = "__narrow380"
      s.textContent =
        '[aria-label="Cycle hire docks"] { width: 380px !important; max-width: 380px !important; }'
      ;(document.head || document.documentElement).appendChild(s)
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", inject)
    } else {
      inject()
    }
  })
  await page.goto("/board/view" + HASH_DESKTOP)
  const card = page.locator('[aria-label="Cycle hire docks"]').first()
  await expect(card.locator("[data-ebike-line]")).toHaveCount(4, {
    timeout: 60_000,
  })
  const geom = await tileGeometry(page)
  expect(geom.map((t) => t.height)).toEqual([48, 48, 48, 48, 48, 48])
  // Right column must be 108px (6.75rem), not 256px (16rem).
  for (const t of geom) {
    expect((t.barRight ?? 0) - (t.barLeft ?? 0)).toBe(108)
    if (t.lineRight !== null && t.barLeft !== null) {
      expect(t.lineRight).toBeLessThan(t.barLeft)
    }
  }
})
