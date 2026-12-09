import { expect, test, type Page } from "@playwright/test"
import { revealEditor, waitForMapSettled } from "./support/customise"

/**
 * Edge cases found by trying to break Customise and the Board with old links,
 * busy stops, twin names and hours with nothing due. Each reads live TfL data
 * like the rest of this suite.
 */

const openEditor = async (page: Page, name: string, url: string) => {
  await page.goto(url)
  const editor = page
    .getByRole("button", { name: new RegExp(`^(Edit )?${name}$`) })
    .first()
  await revealEditor(page, editor)
  await editor.click()
  await page.locator("[data-editor-sheet]").first().waitFor({ timeout: 30_000 })
}

/** Text a person can see cut off with an ellipsis (CSS or typed). */
const ellipsised = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      if (!el.offsetParent) continue
      const style = getComputedStyle(el)
      const own = [...el.childNodes].some(
        (node) =>
          node.nodeType === 3 && (node.textContent ?? "").trim().length > 1
      )
      if (!own) continue
      if (
        style.textOverflow === "ellipsis" &&
        el.scrollWidth > el.clientWidth + 1
      )
        found.push((el.textContent ?? "").trim().slice(0, 60))
    }
    return found
  })

const board = (page: Page, hash: string) => page.goto(`/board/view${hash}`)

test.describe("Trains: the Board's own station is chosen", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("a board with no chosen station counts its own station as chosen, in the config and in the search list", async ({
    page,
  }) => {
    await openEditor(page, "Trains", "/board")
    const list = page.getByRole("list", { name: "Stations, in board order" })
    await expect(list.getByRole("listitem")).toHaveCount(1)
    await expect(list.getByRole("listitem").first()).toContainText(
      "Oxford Circus"
    )
    const first = page
      .locator("[data-editor-sheet] [data-nearby-list] li")
      .first()
    await expect(first).toContainText("Oxford Circus")
    await expect(first.locator("[data-chosen-mark]")).toBeVisible()
  })
})

test.describe("Board headings with nothing due", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("a stop with no routes in TfL data still names the stop", async ({
    page,
  }) => {
    await board(page, "#p1=bus&b.stop=490000003DS")
    await expect(page.locator("main")).toContainText("Aldgate", {
      timeout: 30_000,
    })
  })

  // Night buses run through the small hours, so the "nothing due" board only exists by day.
  const londonHour = () =>
    Number(
      new Intl.DateTimeFormat("en-GB", {
        hour: "numeric",
        hour12: false,
        timeZone: "Europe/London",
      }).format(new Date())
    )

  test("a night-only stop by day names the stop and says only night buses run", async ({
    page,
  }) => {
    test.skip(
      londonHour() >= 23 || londonHour() < 6,
      "night buses are due at this hour, so the stop is not empty"
    )
    await board(page, "#p1=bus&b.stop=490000077B")
    await expect(page.locator("main")).toContainText("Euston", {
      timeout: 30_000,
    })
    await expect(page.locator("main [data-night-only]")).toContainText(
      /Night buses only/,
      {
        timeout: 30_000,
      }
    )
  })

  test("piers are named whether or not a boat is due, and an unknown pier is dropped", async ({
    page,
  }) => {
    await board(page, "#p1=river&r.stop=930GBSE,930GNEL,930GPLW,930GXXX")
    const main = page.locator("main")
    for (const name of ["Cadogan", "Rotherhithe", "Wandsworth"])
      await expect(main).toContainText(name, { timeout: 30_000 })
    await expect(main).not.toContainText("930GXXX")
  })

  test("Overground and Elizabeth line stations do not wear the Underground roundel", async ({
    page,
  }) => {
    await board(page, "#stop=910GRDNGSTN&a.more=910GBTHNLGR,910GCLDNNRB")
    const heads = page.locator("[data-slot=arrivals-board]")
    await expect(heads).toHaveCount(3, { timeout: 30_000 })
    const texts = await heads.evaluateAll((els) =>
      els.map((el) =>
        (el as HTMLElement).innerText.split("\n").slice(0, 2).join(" ")
      )
    )
    expect(texts.filter((text) => /UNDERGROUND/.test(text))).toEqual([])
  })
})

test.describe("Customise rows never cut text with an ellipsis", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("seven stations, then Done: every summary line wraps", async ({
    page,
  }) => {
    await page.goto(
      "/board#stop=HUBKGX&a.more=910GBTHNLGR,940GZZLUBLG,910GRDNGSTN,HUBBAN,940GZZLUMMT,910GCLDNNRB"
    )
    await revealEditor(page, page.getByText("On the board").first())
    await page.waitForTimeout(2_500)
    expect(await ellipsised(page)).toEqual([])
  })
})

test.describe("Buses", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("a stop on 21 routes says how many more than the six chips it shows", async ({
    page,
  }) => {
    await openEditor(page, "Buses", "/board#p1=bus&b.stop=490003112J")
    const more = page.locator("[data-editor-config] [data-more-routes]").first()
    await expect(more).toContainText(/\+\d+/, { timeout: 30_000 })
  })

  test("zoomed in, the stops in view become lettered markers; zoomed out they stay dots", async ({
    page,
  }) => {
    // Opens a map, loads stops, zooms nine times and opens a card: about 22 s on a quiet machine,
    // 20-26 s under two workers against the 30 s default, and its own waits add up to over 75 s.
    test.setTimeout(90_000)
    await openEditor(page, "Buses", "/board")
    const map = page
      .locator("[data-editor-sheet] [data-customise-editor-map]")
      .first()
    const markers = page.locator(
      "[data-editor-sheet] [data-customise-editor-map] .maplibregl-marker"
    )
    const zoomOf = async () => Number(await map.getAttribute("data-map-zoom"))
    const zoomIn = page
      .locator("[data-editor-sheet] .maplibregl-ctrl-zoom-in")
      .first()
    const zoomOut = page
      .locator("[data-editor-sheet] .maplibregl-ctrl-zoom-out")
      .first()
    await expect(markers.first()).toBeVisible({ timeout: 30_000 })
    // The opening camera move is the map fitting the chosen and the nearby stops
    // once both are in. A zoom made before it is overridden by it, so wait for a
    // nearby stop that is not already chosen (it lands with the fit), then for
    // the camera to stop.
    await expect(
      page
        .locator(
          "[data-editor-sheet] [data-nearby-list] li[data-search-id]:not(:has([data-chosen-mark]))"
        )
        .first()
    ).toBeVisible({ timeout: 30_000 })
    await waitForMapSettled(map)
    // Out: past the threshold's far side, only the nearby stops are markers.
    // Each click is one level, so wait for the zoom it asks for before the next.
    let zoom = await zoomOf()
    for (let i = 0; i < 3; i += 1) {
      await zoomOut.click()
      zoom -= 1
      await expect.poll(zoomOf, { timeout: 15_000 }).toBe(zoom)
    }
    await page.waitForTimeout(2_000)
    const out = await markers.count()
    expect(await zoomOf()).toBeLessThan(15)
    // In: the stops in view are loaded as markers, and one opens the card with Add.
    for (let i = 0; i < 6 && (await zoomOf()) < 17; i += 1) {
      await zoomIn.click()
      zoom += 1
      await expect.poll(zoomOf, { timeout: 15_000 }).toBe(zoom)
    }
    await expect
      .poll(() => markers.count(), { timeout: 15_000 })
      .toBeGreaterThanOrEqual(out)
    // An unchosen stop's marker opens its card with Add.
    const card = page.locator("[data-editor-sheet] [data-pin-preview]")
    const add = card.getByRole("button", { name: "Add", exact: true })
    await expect(async () => {
      await waitForMapSettled(map)
      const spot = await map.evaluate((mapEl) => {
        const selected = new Set(
          [...document.querySelectorAll(
            "[data-editor-sheet] section[aria-labelledby=customise-bus-stops] [data-search-id]"
          )].map((el) => el.getAttribute("data-search-id"))
        )
        const mapBox = mapEl.getBoundingClientRect()
        for (const marker of mapEl.querySelectorAll(".maplibregl-marker")) {
          const point = marker.matches("[data-point-id]")
            ? marker
            : marker.querySelector("[data-point-id]")
          const id = point?.getAttribute("data-point-id")
          if (!id || selected.has(id)) continue
          const box = marker.getBoundingClientRect()
          const x = box.x + box.width / 2
          const y = box.y + box.height / 2
          if (
            box.width && box.height &&
            x >= mapBox.left && x <= mapBox.right &&
            y >= mapBox.top && y <= mapBox.bottom &&
            marker.contains(document.elementFromPoint(x, y))
          )
            return { x, y }
        }
        return null
      })
      try {
        if (!spot) throw new Error("No unchosen marker in view")
        await page.mouse.click(spot.x, spot.y)
        await expect(card).toBeVisible({ timeout: 3_000 })
        await expect(add).toBeVisible({ timeout: 3_000 })
      } catch (error) {
        const close = card.getByRole("button", { name: "Close preview" })
        if (await close.isVisible()) await close.click()
        throw error
      }
    }).toPass({ timeout: 30_000 })
  })
})

test.describe("Desktop editor keyboard", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("while the editor is open, Tab never lands on the page behind it, and closing frees the page again", async ({
    page,
  }) => {
    await openEditor(page, "Buses", "/board")
    const inDialog = () =>
      page.evaluate(() => {
        const active = document.activeElement
        return (
          !active ||
          active === document.body ||
          Boolean(active.closest('[data-editor-sheet="modal"]'))
        )
      })
    for (let i = 0; i < 20; i += 1) {
      await page.keyboard.press("Tab")
      expect(await inDialog()).toBe(true)
    }
    await page.keyboard.press("Escape")
    // A focused search field consumes the first Escape.
    if (await page.locator('[data-editor-sheet="modal"]').count()) {
      await page.keyboard.press("Escape")
    }
    await expect(page.locator('[data-editor-sheet="modal"]')).toHaveCount(0)
    expect(await page.locator("[inert]").count()).toBe(0)
  })
})

test.describe("Trains: the list follows the map", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("after a pan, the nearby stations are the ones nearest the map's new centre", async ({
    page,
  }) => {
    // Passing runs took 25-32 s under two workers, against the 30 s default; its own waits add up to 85 s.
    test.setTimeout(90_000)
    await openEditor(page, "Trains", "/board")
    const map = page
      .locator("[data-editor-sheet] [data-customise-editor-map]")
      .first()
    const rows = page.locator("[data-editor-sheet] [data-nearby-list] li")
    await expect(rows.first()).toBeVisible({ timeout: 30_000 })
    const before = await rows.allInnerTexts()
    const box = (await map.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height * 0.75
    // MapLibre pans on a held button that then moves in steps (kept inside the map); the list follows once the move ends.
    await expect(map).toHaveAttribute("data-map-center", /\d/, {
      timeout: 15_000,
    })
    // The opening fit has settled: the centre holds still.
    let last: string | null = null
    await expect
      .poll(
        async () => {
          const now = await map.getAttribute("data-map-center")
          const still = now === last
          last = now
          return still
        },
        { intervals: [700], timeout: 15_000 }
      )
      .toBe(true)
    const centre = await map.getAttribute("data-map-center")
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.waitForTimeout(100)
    for (let i = 1; i <= 20; i += 1) {
      await page.mouse.move(x - 10 * i, y - 8 * i)
      await page.waitForTimeout(20)
    }
    await page.mouse.up()
    await expect(map).not.toHaveAttribute("data-map-center", centre!, {
      timeout: 10_000,
    })
    await expect
      .poll(async () => (await rows.allInnerTexts()).join("|"), {
        timeout: 15_000,
      })
      .not.toBe(before.join("|"))
  })
})

test.describe("Old links with unknown or junk ids", () => {
  test.use({ viewport: { width: 1440, height: 900 } })
  const sheet = (page: Page) => page.locator("[data-editor-sheet]").first()

  test("Buses: an unknown stop and a junk id leave the selection, the real stop stays", async ({
    page,
  }) => {
    await openEditor(
      page,
      "Buses",
      "/board#p1=bus&b.stop=490003112J,490999999Z,garbage%3Cb%3E,490003112J"
    )
    await expect(sheet(page)).toContainText("Bedford Street", {
      timeout: 30_000,
    })
    await expect(sheet(page)).not.toContainText("garbage")
    await expect(sheet(page)).not.toContainText("490999999Z", {
      timeout: 30_000,
    })
  })

  test("Trains: an unknown station in a.more has no row", async ({ page }) => {
    await openEditor(
      page,
      "Trains",
      "/board#stop=940GZZLUOXC&a.more=940GZZLUXXX"
    )
    const list = page.getByRole("list", { name: "Stations, in board order" })
    await expect(list.getByRole("listitem")).toHaveCount(1)
    await expect(sheet(page)).not.toContainText("940GZZLUXXX")
  })

  test("Board: an unknown station in a.more draws no section", async ({
    page,
  }) => {
    await board(page, "#stop=940GZZLUOXC&a.more=940GZZLUXXX")
    await expect(page.locator("main")).toContainText("Oxford Circus", {
      timeout: 30_000,
    })
    await expect(page.locator("main")).not.toContainText("940GZZLUXXX")
    await expect(page.locator("main")).not.toContainText(
      "Couldn't load arrivals"
    )
  })

  test("Cycle hire: an unknown dock leaves the selection, the real dock stays", async ({
    page,
  }) => {
    await openEditor(
      page,
      "Cycle hire",
      "/board#p1=cycle&c.docks=BikePoints_1,BikePoints_99999"
    )
    await expect(sheet(page)).toContainText(/bikes/, { timeout: 30_000 })
    await expect(sheet(page)).not.toContainText("99999", { timeout: 30_000 })
  })
})

test.describe("Twin names and double-clicks", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("Trains: two chosen stations called Bethnal Green each say their mode and lines", async ({
    page,
  }) => {
    await openEditor(
      page,
      "Trains",
      "/board#stop=910GBTHNLGR&a.more=940GZZLUBLG"
    )
    const rows = page
      .getByRole("list", { name: "Stations, in board order" })
      .getByRole("listitem")
    await expect(rows).toHaveCount(2)
    const contexts = rows.locator("[data-station-context]")
    await expect(contexts).toHaveCount(2)
    const [a, b] = await contexts.allTextContents()
    expect(a).not.toBe(b)
    // The nearby list under the field tells its two Bethnal Greens apart too.
    const nearby = page
      .locator("[data-nearby-list] li")
      .filter({ hasText: "Bethnal Green" })
    await expect(nearby).toHaveCount(2, { timeout: 30_000 })
    const [x, y] = await nearby.allTextContents()
    expect(x).not.toBe(y)
  })

  test("Buses: double-clicking a search result adds that stop once, and nothing under the pointer", async ({
    page,
  }) => {
    await openEditor(page, "Buses", "/board#p1=bus&b.stop=490003112J")
    const removes = page
      .locator("[data-editor-sheet]")
      .first()
      .getByRole("button", { name: /^Remove / })
    await expect(removes).toHaveCount(1, { timeout: 30_000 })
    const input = page
      .locator("[data-editor-sheet] input[role=combobox]")
      .first()
    await input.click()
    await input.pressSequentially("Savoy Street", { delay: 60 })
    const result = page.getByRole("option", { name: /Savoy Street/ }).first()
    await expect(result).toBeVisible({ timeout: 30_000 })
    await result.dblclick()
    await page.waitForTimeout(1_500)
    await expect(removes).toHaveCount(2)
  })
})

test.describe("Phone: the Add stops map pans with one finger", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })

  test("a one-finger drag moves the map, with no two-finger hint", async ({
    page,
  }) => {
    await page.goto("/board")
    const editor = page.getByRole("button", { name: /^(Edit )?Buses$/ }).first()
    await revealEditor(page, editor)
    await editor.click()
    await page.getByRole("button", { name: "Add stops", exact: true }).click()
    const map = page.locator(
      '[data-editor-sheet="add"] [data-customise-editor-map]'
    )
    await expect(map).toHaveAttribute("data-map-center", /\d/, {
      timeout: 60_000,
    })
    // Let the opening fit settle before the drag.
    let settled = ""
    await expect(async () => {
      const now = (await map.getAttribute("data-map-center")) ?? ""
      const same = now === settled
      settled = now
      expect(same).toBe(true)
    }).toPass({ timeout: 20_000, intervals: [700] })
    const box = await map.boundingBox()
    if (!box) throw new Error("no map box")
    const cdp = await page.context().newCDPSession(page)
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      dx: number,
      dy: number
    ) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints:
          type === "touchEnd" ? [] : [{ x: x + dx, y: y + dy, id: 1 }],
      })
    // Under a loaded machine a fast drag can land before the map listens: drag again until it moves.
    await expect(async () => {
      await touch("touchStart", 0, 0)
      for (let step = 1; step <= 12; step++) {
        await touch("touchMove", -step * 8, step * 4)
        await page.waitForTimeout(16)
      }
      await touch("touchEnd", 0, 0)
      await expect(map).not.toHaveAttribute("data-map-center", settled, {
        timeout: 2_000,
      })
    }).toPass({ timeout: 20_000 })
    await expect(page.getByText(/two fingers/i)).toHaveCount(0)
  })
})
