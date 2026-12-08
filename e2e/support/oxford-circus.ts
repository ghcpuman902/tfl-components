import { expect, type Locator, type Page } from "@playwright/test"

export const oxfordStops = ["490000173RF", "490000173RC", "490000173RG"] as const
export const oxfordHash = `#stop=940GZZLUOXC&p1=bus&b.stop=${oxfordStops.join(",")}`

export const fixtureOxfordNames = async (page: Page) => {
  await page.route("**/board**", async (route) => {
    const request = route.request()
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback()
    // The test may end while a fetch is in flight; that is not a failure.
    const response = await route.fetch().catch(() => null)
    if (!response) return
    const text = await response.text().catch(() => null)
    if (text === null) return
    const body = text.replace(/\{[^{}]*"(?:id|naptanId)":"490000173R[FCG]"[^{}]*\}/g, (object) => {
      const street = object.includes("490000173RF") ? "Margaret" : "Regent"
      return object.replace(/"name":"(?:[^"\\]|\\.)*"/, `"name":"Oxford Circus Station / ${street} Street"`)
    })
    await route.fulfill({ response, body }).catch(() => {})
  })
}

export const oxfordNames = async (list: Locator) => Promise.all(oxfordStops.map(async (id) => {
  const name = list.locator(`[data-search-id="${id}"] [data-search-row-name]`).first()
  await expect(name).toBeVisible({ timeout: 30_000 })
  await expect(name).toContainText("/", { timeout: 30_000 })
  return (await name.innerText()).replace(/\s+/g, " ").trim()
}))

export const expectConsistentOxfordNames = (names: string[]) => {
  expect(names.some((name) => /\bStn\b/.test(name)) && names.some((name) => /\bStation\b/.test(name))).toBe(false)
}
