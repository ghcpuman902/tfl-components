import { expect, test } from "@playwright/test"

for (const theme of ["light", "dark"] as const) {
  test(`Board fullscreen keeps the ${theme} theme background under its text`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.addInitScript((value) => {
      if (window.top === window) localStorage.setItem("theme", value)
    }, theme)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/board/view#stop=940GZZLUOXC")

    const title = page.locator('[data-slot="arrivals-board"] h2').first()
    await expect(title).toBeVisible({ timeout: 20_000 })
    await page.getByRole("button", { name: /full screen/i }).first().click()
    await expect
      .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
      .toBe(true)

    // The fullscreen element sits over the browser's black backdrop, so it
    // must paint the theme background itself and the text must read on it.
    const ratio = await page.evaluate(() => {
      const canvas = document.createElement("canvas")
      canvas.width = canvas.height = 1
      const ctx = canvas.getContext("2d", { willReadFrequently: true })
      if (!ctx) return 0
      const read = (css: string) => {
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillStyle = css
        ctx.fillRect(0, 0, 1, 1)
        return Array.from(ctx.getImageData(0, 0, 1, 1).data)
      }
      const root = document.fullscreenElement
      const heading = document.querySelector('[data-slot="arrivals-board"] h2')
      if (!root || !heading) return 0
      const bg = read(getComputedStyle(root).backgroundColor)
      if (bg[3] !== 255) return 0
      const fg = read(getComputedStyle(heading).color)
      const luminance = (c: number[]) =>
        0.2126 * Math.pow(c[0] / 255, 2.2) +
        0.7152 * Math.pow(c[1] / 255, 2.2) +
        0.0722 * Math.pow(c[2] / 255, 2.2)
      const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a)
      return (hi + 0.05) / (lo + 0.05)
    })
    expect(ratio).toBeGreaterThanOrEqual(4.5)
  })
}
