import { expect, test, type Locator, type Page } from "@playwright/test"

/**
 * Kind and mode tabs: the selection flips on the click, before the route's
 * data arrives. Only the panel shows a loading state, and the tabs stay mounted.
 */

const tag = (locator: Locator) =>
  locator.evaluate((node) => {
    Reflect.set(node, "explorerTestTag", true)
  })

const expectTagged = async (locator: Locator) => {
  await expect(locator).toHaveCount(1)
  expect(
    await locator.evaluate(
      (node) =>
        node.isConnected && Reflect.get(node, "explorerTestTag") === true
    )
  ).toBe(true)
}

const kindTab = (page: Page, name: "Points" | "Lines") =>
  page
    .getByRole("tablist", { name: "Explorer kind" })
    .getByRole("tab", { name })
const domainTab = (page: Page, name: string) =>
  page
    .getByRole("tablist", { name: "Explorer domain" })
    .getByRole("tab", { name })

/** Holds every router (RSC) request for `ms`, so the data arrives well after the click. */
const slowRoutes = async (page: Page, delay: { ms: number }) => {
  await page.route(
    (url) => url.searchParams.has("_rsc"),
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, delay.ms))
      await route.continue().catch(() => {})
    }
  )
}

test.describe("Explorer tabs", () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test("a tab flips on the click while only the panel loads, and the tabs stay mounted", async ({
    page,
  }) => {
    const delay = { ms: 0 }
    await page.goto("/docs/explorer/points/tube-rail")
    await expect(page.getByRole("listbox")).toBeVisible({ timeout: 30_000 })
    const kinds = page.getByRole("tablist", { name: "Explorer kind" })
    const domains = page.getByRole("tablist", { name: "Explorer domain" })
    await tag(kinds)
    await tag(domains)
    await slowRoutes(page, delay)
    delay.ms = 2_500

    const shiftBefore = await kindTab(page, "Points").boundingBox()
    // Mode: Tube & rail → Bus. The selection flips well before the 2.5 s hold ends.
    await domainTab(page, "Bus").click()
    await expect(domainTab(page, "Bus")).toHaveAttribute("data-active", "", {
      timeout: 500,
    })
    await expect(page.getByRole("listbox")).toHaveCount(0)
    await expect(page.getByLabel("Loading modes")).toBeVisible()
    expect(await kindTab(page, "Points").boundingBox()).toEqual(shiftBefore)
    await expect(page).toHaveURL(/\/docs\/explorer\/points\/bus/, {
      timeout: 30_000,
    })
    await expect(page.getByRole("listbox")).toBeVisible({ timeout: 30_000 })
    await expect(page.getByLabel("Loading modes")).toHaveCount(0)
    await expectTagged(kinds)
    await expectTagged(domains)

    // Kind: Points → Lines, then Lines → Points.
    await kindTab(page, "Lines").click()
    await expect(kindTab(page, "Lines")).toHaveAttribute("data-active", "", {
      timeout: 500,
    })
    await expect(page.getByLabel("Loading modes")).toBeVisible()
    await expect(page).toHaveURL(/\/docs\/explorer\/lines\/bus/, {
      timeout: 30_000,
    })
    await expect(page.getByLabel("Loading modes")).toHaveCount(0, {
      timeout: 30_000,
    })
    await kindTab(page, "Points").click()
    await expect(kindTab(page, "Points")).toHaveAttribute("data-active", "", {
      timeout: 500,
    })
    await expect(page).toHaveURL(/\/docs\/explorer\/points\/bus/, {
      timeout: 30_000,
    })
    await expect(page.getByRole("listbox")).toBeVisible({ timeout: 30_000 })
    await expectTagged(kinds)
    await expectTagged(domains)
  })

  test("a slow panel offers Try again, and a failed request still lands on the chosen tab", async ({
    page,
  }) => {
    const delay = { ms: 0 }
    await page.goto("/docs/explorer/points/tube-rail")
    await expect(page.getByRole("listbox")).toBeVisible({ timeout: 30_000 })
    await slowRoutes(page, delay)

    // Timeout: the panel keeps its loading state, then says so and offers a retry.
    delay.ms = 15_000
    await domainTab(page, "River").click()
    await expect(domainTab(page, "River")).toHaveAttribute("data-active", "", {
      timeout: 500,
    })
    const alert = page.getByRole("alert").filter({ hasText: "longer than usual" })
    await expect(alert).toBeVisible({ timeout: 15_000 })
    await expect(domainTab(page, "River")).toHaveAttribute("data-active", "")
    delay.ms = 0
    await alert.getByRole("button", { name: "Try again" }).click()
    await expect(page).toHaveURL(/\/docs\/explorer\/points\/river/, {
      timeout: 30_000,
    })
    await expect(page.getByRole("listbox")).toBeVisible({ timeout: 30_000 })
    await expect(page.getByLabel("Loading modes")).toHaveCount(0)

    // Failure: the router request errors, the browser loads the page itself.
    await page.unroute((url) => url.searchParams.has("_rsc")).catch(() => {})
    await page.route(
      (url) => url.searchParams.has("_rsc"),
      (route) => route.abort()
    )
    await domainTab(page, "Bus").click()
    await expect(page).toHaveURL(/\/docs\/explorer\/points\/bus/, {
      timeout: 30_000,
    })
    await expect(domainTab(page, "Bus")).toHaveAttribute("data-active", "", {
      timeout: 30_000,
    })
    await expect(page.getByRole("listbox")).toBeVisible({ timeout: 30_000 })
  })
})
