import { expect, test, type Locator, type Page } from "@playwright/test"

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

const inspector = (page: Page) =>
  page
    .locator("article")
    .filter({ has: page.getByRole("heading", { level: 2 }) })

for (const { width, colorScheme } of [
  { width: 1440, colorScheme: "light" },
  { width: 390, colorScheme: "dark" },
] as const) {
  test.describe(`${width}px ${colorScheme}`, () => {
    test.use({ viewport: { width, height: 900 }, colorScheme })

    test("station selections preserve the finder and tabs", async ({
      page,
    }) => {
      await page.goto("/docs/explorer/points/tube-rail")
      const list = page.getByRole("listbox")
      const tabs = page.getByRole("tablist", { name: "Explorer kind" })
      await expect(list).toBeVisible()
      await list.evaluate((node) => {
        node.scrollTop = 600
      })
      const scrollTop = await list.evaluate((node) => node.scrollTop)
      expect(scrollTop).toBeGreaterThan(0)
      await tag(list)
      await tag(tabs)
      const options = list.getByRole("option")
      const visible = await options.evaluateAll((nodes) => {
        const parent = nodes[0]?.parentElement?.getBoundingClientRect()
        return nodes
          .flatMap((node, index) => {
            const rect = node.getBoundingClientRect()
            return parent &&
              rect.top >= parent.top &&
              rect.bottom <= parent.bottom
              ? [index]
              : []
          })
          .slice(0, 2)
      })
      expect(visible).toHaveLength(2)
      const chosen = visible.map((index) => options.nth(index))
      for (const option of chosen) await tag(option)
      for (const option of chosen) {
        const name = await option.getAttribute("aria-label")
        const id = await option.locator("code").first().innerText()
        await option.click()
        await expect(page).toHaveURL(
          new RegExp(`/points/tube-rail/${id}(?:[/?#]|$)`)
        )
        await expect(
          inspector(page).getByRole("heading", { level: 2 }).first()
        ).toHaveText(name!)
        await expect(page.locator("[role=listbox]")).toHaveCount(1)
        await expectTagged(list)
        await expectTagged(tabs)
        for (const node of chosen) await expectTagged(node)
        expect(
          Math.abs((await list.evaluate((node) => node.scrollTop)) - scrollTop)
        ).toBeLessThanOrEqual(1)
      }
    })

    test("line selections and direction preserve the list and tabs", async ({
      page,
    }) => {
      await page.goto("/docs/explorer/lines/tube-rail")
      const list = page
        .locator("ul")
        .filter({ has: page.getByRole("button", { name: "Bakerloo" }) })
        .first()
      const tabs = page.getByRole("tablist", { name: "Explorer kind" })
      await expect(list).toBeVisible()
      await tag(list)
      await tag(tabs)
      const buttons = list.getByRole("button")
      const chosen = [buttons.nth(0), buttons.nth(1)]
      for (const button of chosen) await tag(button)
      for (const button of chosen) {
        const name = await button.getAttribute("aria-label")
        const id = await button.locator("code").innerText()
        await button.click()
        await expect(page).toHaveURL(
          new RegExp(`/lines/tube-rail/${id}(?:[/?#]|$)`)
        )
        await expect(
          inspector(page).getByRole("heading", { level: 2 }).first()
        ).toHaveText(name!)
        await expectTagged(list)
        await expectTagged(tabs)
        for (const node of chosen) await expectTagged(node)
      }
      // The toggle shifts while the inspector's skeleton resolves; retry the tap.
      await expect(async () => {
        await inspector(page)
          .getByRole("link", { name: "outbound" })
          .click({ timeout: 2_000 })
        await expect(page).toHaveURL(/\/outbound(?:[?#]|$)/, { timeout: 2_000 })
      }).toPass({ timeout: 15_000 })
      await expectTagged(list)
      await expectTagged(tabs)
      for (const node of chosen) await expectTagged(node)
    })

    test("a station deep link renders its identity", async ({ page }) => {
      await page.goto("/docs/explorer/points/tube-rail")
      const option = page.getByRole("listbox").getByRole("option").nth(1)
      const name = await option.getAttribute("aria-label")
      const id = await option.locator("code").first().innerText()
      await page.goto(`/docs/explorer/points/tube-rail/${id}`)
      await expect(
        inspector(page).getByRole("heading", { level: 2 }).first()
      ).toHaveText(name!)
    })

    for (const domain of ["bus", "river", "cycle"] as const) {
      test(`${domain} point selections preserve the finder and history`, async ({
        page,
      }) => {
        await page.goto(`/docs/explorer/points/${domain}`)
        const list = page.getByRole("listbox", { name: "Point results" })
        const tabs = page.getByRole("tablist", { name: "Explorer kind" })
        const domains = page.getByRole("tablist", { name: "Explorer domain" })
        const input = page.locator("article input:not([type=hidden])").first()
        const options = list.getByRole("option")
        await expect(options.nth(1)).toBeVisible()
        for (const node of [list, tabs, domains, input]) await tag(node)
        const firstId = await options.nth(0).locator("code").first().innerText()
        const secondId = await options
          .nth(1)
          .locator("code")
          .first()
          .innerText()
        await options.nth(0).click()
        await options.nth(1).click()
        await expect(page).toHaveURL(
          new RegExp(`/points/${domain}/${secondId}(?:[/?#]|$)`)
        )
        await page.goBack()
        await expect(page).toHaveURL(
          new RegExp(`/points/${domain}/${firstId}(?:[/?#]|$)`)
        )
        await page.goForward()
        await expect(page).toHaveURL(
          new RegExp(`/points/${domain}/${secondId}(?:[/?#]|$)`)
        )
        for (const node of [list, tabs, domains, input])
          await expectTagged(node)
      })
    }

    for (const domain of ["bus", "river"] as const) {
      test(`${domain} line selection and direction preserve the finder`, async ({
        page,
      }) => {
        await page.goto(`/docs/explorer/lines/${domain}`)
        const list = page.getByRole("list", {
          name: domain === "bus" ? "Bus routes" : "River bus routes",
        })
        const tabs = page.getByRole("tablist", { name: "Explorer kind" })
        const domains = page.getByRole("tablist", { name: "Explorer domain" })
        const input = page.getByRole("textbox").first()
        await expect(list.getByRole("button").nth(1)).toBeVisible()
        for (const node of [list, tabs, domains, input]) await tag(node)
        await list.getByRole("button").nth(1).click()
        await expect(async () => {
          await inspector(page)
            .getByRole("link", { name: "outbound" })
            .click({ timeout: 2_000 })
          await expect(page).toHaveURL(/\/outbound(?:[?#]|$)/, {
            timeout: 2_000,
          })
        }).toPass({ timeout: 15_000 })
        for (const node of [list, tabs, domains, input])
          await expectTagged(node)
      })
    }
  })
}
