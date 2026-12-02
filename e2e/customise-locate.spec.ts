import { expect, test, type Page } from "@playwright/test"

// A click on Customise before hydration does nothing, so retry until the editor list shows.
const openEditor = async (page: Page, part: string) => {
  await page.goto("/board")
  const editor = page.getByRole("button", { name: part, exact: true })
  await expect(async () => {
    if (!(await editor.isVisible())) {
      await page.getByRole("button", { name: "Customise", exact: true }).click()
    }
    await expect(editor).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
  await editor.click()
}


// By the Tower of London: well away from the Board's default stop (Oxford Circus).
const USER = { latitude: 51.5081, longitude: -0.0759 }

const box = async (page: Page, selector: string) => {
  const rect = await page.locator(selector).first().boundingBox()
  if (!rect) throw new Error(`${selector} is not on screen`)
  return rect
}

const mapCentre = async (page: Page) => {
  const value = await page
    .locator("[data-customise-editor-map]")
    .getAttribute("data-map-center")
  const [lat, lon] = (value ?? "").split(",").map(Number)
  return { lat: lat!, lon: lon! }
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({
      viewport,
      geolocation: USER,
      permissions: ["geolocation"],
    })

    for (const part of ["Cycle hire", "Buses"]) {
      test(`Near me in ${part} flies the editor map to you and moves nothing else`, async ({
        page,
      }) => {
        await openEditor(page, part)
        const phone = viewport.width < 768
        // On a phone the map and the field live in the nested Add sheet.
        if (phone) {
          await page
            .getByRole("button", { name: part === "Buses" ? "Add stops" : "Add docks", exact: true })
            .click()
        }
        const map = page.locator("[data-customise-editor-map]")
        await expect(map).toHaveAttribute("data-map-center", /\d/, {
          timeout: 60_000,
        })
        // The editor's top and width; its height follows the nearby list.
        const frame = async () => {
          const { x, y, width } = await box(
            page,
            phone ? '[data-editor-sheet="add"]' : "[data-editor-sheet] [data-customise]"
          )
          return { x, y, width }
        }
        const shell = await frame()
        const mapBox = await box(page, "[data-customise-editor-map]")
        const start = await mapCentre(page)
        expect(Math.abs(start.lon - USER.longitude)).toBeGreaterThan(0.01)

        await page.getByRole("button", { name: "Near me" }).click()

        // Framed on you and the nearest few, not a fixed zoom: the centre lands close by.
        await expect
          .poll(async () => {
            const centre = await mapCentre(page)
            return (
              Math.abs(centre.lat - USER.latitude) < 0.004 &&
              Math.abs(centre.lon - USER.longitude) < 0.006
            )
          }, { timeout: 20_000 })
          .toBe(true)
        // You are marked: the location dot and the 10-minute walk ring are drawn.
        await expect(
          page.locator("[data-customise-editor-map] [data-user-ring='shown']")
        ).toHaveCount(1)
        // The search view does not open over the page, and nothing moves.
        await expect(page.locator("[data-search-map]")).toHaveCount(0)
        expect(await frame()).toEqual(shell)
        expect(await box(page, "[data-customise-editor-map]")).toEqual(mapBox)
      })
    }
  })
}

test.describe("Esc in an editor's search field", () => {
  test.use({ viewport: { width: 1440, height: 900 } })
  test("clears the field first and marks the key handled", async ({ page }) => {
    await openEditor(page, "Cycle hire")
    await page.evaluate(() => {
      const w = window as Window & { __escHandled?: boolean[] }
      w.__escHandled = []
      window.addEventListener("keydown", (event) => {
        if (event.key === "Escape") w.__escHandled?.push(event.defaultPrevented)
      })
    })
    const field = page.locator("[data-editor-sheet] [role=combobox]").first()
    await field.click()
    await field.fill("Water")
    await page.keyboard.press("Escape")
    await expect(field).toHaveValue("")
    await expect(page.locator("[data-search-map]")).toHaveCount(0)
    // The editor is still open, so a dialog around it can close on the next Esc.
    await expect(page.locator("[data-customise-editor-map]")).toHaveCount(1)
    expect(
      await page.evaluate(
        () => (window as Window & { __escHandled?: boolean[] }).__escHandled
      )
    ).toEqual([true])
  })
})
