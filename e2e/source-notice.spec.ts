import { expect, test, type Page } from "@playwright/test"

const TYPES = [
  "missing-credentials",
  "invalid-credentials",
  "unsupported-runtime",
  "relay-unreachable",
  "stale",
] as const

const collectErrors = (page: Page) => {
  const errors: string[] = []
  page.on("response", (response) => {
    if (
      response.status() >= 400 &&
      !response.url().includes("/_vercel/insights/")
    )
      errors.push(`${response.status()} ${response.url()}`)
  })
  page.on("console", (message) => {
    if (message.type() === "error" && !/status of 404/.test(message.text()))
      errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  return errors
}

for (const theme of ["light", "dark"] as const) {
  for (const width of [390, 1440] as const) {
    test(`Source notice showcase is clean in ${theme} at ${width}px`, async ({
      page,
    }) => {
      const errors = collectErrors(page)
      await page.emulateMedia({ colorScheme: theme })
      await page.addInitScript((value) => {
        if (window.top === window) localStorage.setItem("theme", value)
      }, theme)
      await page.setViewportSize({ width, height: 900 })
      await page.goto("/drafts/source-notice")
      await expect(
        page.getByRole("heading", { name: "Source notice" })
      ).toBeVisible({ timeout: 20_000 })
      await expect
        .poll(() =>
          page.evaluate(() =>
            document.documentElement.classList.contains("dark")
          )
        )
        .toBe(theme === "dark")

      for (const audience of ["developer", "visitor"] as const) {
        const section = page.locator(`[data-audience-section="${audience}"]`)
        for (const type of TYPES) {
          await expect(
            section
              .locator(`[data-slot="source-notice"] [data-issue="${type}"]`)
              .first()
          ).toBeVisible()
        }
        const notices = section.locator('[data-slot="source-notice"]')
        const count = await notices.count()
        for (let i = 0; i < count; i++) {
          const notice = notices.nth(i)
          await expect(notice).toHaveAttribute("role", "status")
          const box = await notice.evaluate((el) => ({
            scroll: el.scrollWidth,
            client: el.clientWidth,
            radius: parseFloat(getComputedStyle(el).borderTopLeftRadius),
            bg: getComputedStyle(el).backgroundColor,
            padLeft: parseFloat(getComputedStyle(el).paddingLeft),
            padRight: parseFloat(getComputedStyle(el).paddingRight),
          }))
          expect(box.scroll).toBeLessThanOrEqual(box.client + 1)
          expect(box.radius).toBeGreaterThan(0)
          expect(box.bg).toMatch(/rgba\(0, 0, 0, 0\)|transparent/)
          expect(box.padLeft).toBeGreaterThanOrEqual(12)
          expect(box.padRight).toBe(box.padLeft)
          const clipped = await notice.evaluate((el) =>
            [...el.querySelectorAll("p, a, code")].some(
              (node) => node.scrollWidth > node.clientWidth + 1
            )
          )
          expect(clipped).toBe(false)
        }
      }

      const visitor = page.locator('[data-audience-section="visitor"]')
      const visitorText = await visitor.innerText()
      expect(visitorText).not.toMatch(
        /BODS_API_KEY|TFL_RELAY_URL|providers:|Get a key|Check it|Docs/
      )
      expect(await visitor.locator("a").count()).toBe(0)

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      )
      expect(overflow).toBeLessThanOrEqual(0)
      expect(errors).toEqual([])
    })
  }
}

const stubBodsConfigured = async (page: Page, bodsConfigured: boolean) => {
  await page.route("**/api/live-vehicles?**", async (route) => {
    const response = await route.fetch()
    const body = (await response.json()) as {
      ok?: boolean
      data?: { bodsConfigured?: boolean }
    }
    if (body.ok && body.data) body.data.bodsConfigured = bodsConfigured
    await route.fulfill({ response, json: body })
  })
}

test("live bus vehicles demo hides the notice when bus GPS is configured", async ({
  page,
}) => {
  const errors = collectErrors(page)
  await stubBodsConfigured(page, true)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/docs/live-bus-vehicles")
  await expect(page.locator(".maplibregl-canvas").first()).toBeVisible({
    timeout: 30_000,
  })
  await expect(
    page.locator('[data-slot="source-notice-empty"][role="status"]')
  ).toBeAttached()
  await expect(page.locator('[data-slot="source-notice"]')).toHaveCount(0)
  expect(errors).toEqual([])
})

test("live bus vehicles demo shows the developer notice when bus GPS is off, until Arrivals is picked", async ({
  page,
}) => {
  const errors = collectErrors(page)
  await stubBodsConfigured(page, false)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/docs/live-bus-vehicles")
  const notice = page.locator('[data-slot="source-notice"]')
  await expect(notice).toBeVisible({ timeout: 30_000 })
  await expect(notice).toHaveAttribute("data-audience", "developer")
  await expect(notice).toContainText("Bus GPS is off.")
  await expect(notice).toContainText(
    "providers: [new BodsProvider({ apiKey })]"
  )

  await page.getByRole("button", { name: "Arrivals", exact: true }).click()
  await expect(notice).toHaveCount(0)
  await expect(
    page.locator('[data-slot="source-notice-empty"][role="status"]')
  ).toBeAttached()
  expect(errors).toEqual([])
})

test("live bus vehicles demo keeps one status region when loading turns into the map", async ({
  page,
}) => {
  const errors = collectErrors(page)
  await stubBodsConfigured(page, false)
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route("**/api/live-vehicles?**", async (route) => {
    await held
    await route.fallback()
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/docs/live-bus-vehicles")
  const empty = page.locator('[role="status"][data-slot^="source-notice"]')
  await expect(empty).toBeAttached({ timeout: 30_000 })
  await empty.evaluate((node) => {
    ;(window as unknown as { __noticeRegion?: Element }).__noticeRegion = node
  })
  release()
  const notice = page.locator('[data-slot="source-notice"]')
  await expect(notice).toBeVisible({ timeout: 30_000 })
  await expect(page.locator(".maplibregl-canvas").first()).toBeVisible({
    timeout: 30_000,
  })
  expect(
    await notice.evaluate(
      (node) =>
        node ===
        (window as unknown as { __noticeRegion?: Element }).__noticeRegion
    )
  ).toBe(true)
  expect(errors).toEqual([])
})

test("live bus vehicles demo shows no missing-credentials notice when the personal-key snapshot fails", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "tfl-user-api-key.v1",
      JSON.stringify({
        v: 1,
        appKey: "0123456789abcdef0123456789abcdef",
        persist: "local",
        savedAt: 1,
      })
    )
  })
  let tflCalls = 0
  await page.route("https://api.tfl.gov.uk/**", async (route) => {
    tflCalls += 1
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: "[]",
    })
  })
  let snapshotCalls = 0
  await page.route("**/api/live-vehicles?**", async (route) => {
    snapshotCalls += 1
    await route.fulfill({
      status: 502,
      contentType: "application/json",
      body: JSON.stringify({
        ok: false,
        error: "Failed to load live vehicles.",
      }),
    })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/docs/live-bus-vehicles")
  await expect.poll(() => tflCalls, { timeout: 30_000 }).toBeGreaterThan(0)
  await expect.poll(() => snapshotCalls, { timeout: 30_000 }).toBeGreaterThan(0)
  // The provenance pill reads "fetched …" only once a fetch has succeeded.
  await expect(page.getByText(/^fetched /).first()).toBeVisible({
    timeout: 30_000,
  })
  await expect(page.locator('[data-slot="source-notice"]')).toHaveCount(0)
  await expect(page.getByText("Bus GPS is off.")).toHaveCount(0)
  await expect(
    page.locator('[data-slot="source-notice-empty"][role="status"]')
  ).toBeAttached()
})
