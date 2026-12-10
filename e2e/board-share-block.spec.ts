import { expect, test } from "@playwright/test"

for (const width of [390, 1440]) {
  test(`share controls align at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/board#stop=940GZZLUOXC")

    if (width === 390) {
      const dialog = page.getByRole("dialog", { name: "Customise" })
      await expect(dialog).toBeVisible({ timeout: 30_000 })
      await dialog.getByRole("button", { name: "Done" }).click()
    }

    const share = page.getByRole("region", { name: "Share" })
    const url = share.getByRole("textbox", { name: "Board URL" })
    const copy = share.getByRole("button", { name: "Copy link" })
    const qr = share.getByRole("button", { name: "Show QR code" })
    const shareButton = share.getByRole("button", { name: "Share", exact: true })
    await expect(copy).toBeVisible({ timeout: 30_000 })
    await expect(url).toHaveValue(/^http/)
    await expect(shareButton).toBeVisible({ timeout: 30_000 })

    const [urlBox, copyBox, qrBox, shareBox] = await Promise.all([
      url.boundingBox(),
      copy.boundingBox(),
      qr.boundingBox(),
      shareButton.boundingBox(),
    ])
    expect(urlBox).not.toBeNull()
    expect(copyBox).not.toBeNull()
    expect(qrBox).not.toBeNull()
    expect(shareBox).not.toBeNull()
    if (!urlBox || !copyBox || !qrBox || !shareBox) return

    const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1)
    for (const [left, right] of [[urlBox, copyBox], [qrBox, shareBox]] as const) {
      close(left.y, right.y)
      close(left.y + left.height, right.y + right.height)
      expect(left.x + left.width).toBeLessThanOrEqual(right.x)
    }
    for (const box of [copyBox, qrBox, shareBox]) close(urlBox.height, box.height)
    // The link keeps its wide field; Copy link is only as wide as its label.
    expect(urlBox.width).toBeGreaterThan(copyBox.width * 1.5)
    close(qrBox.width, shareBox.width)
  })
}
