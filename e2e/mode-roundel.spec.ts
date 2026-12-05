import { expect, test } from "@playwright/test"
import { revealEditor } from "./support/customise"

const stations = [
  { id: "910GBTHNLGR", name: "Bethnal Green", label: "London Overground" },
  { id: "910GWOLWXR", name: "Woolwich", label: "Elizabeth line" },
]

for (const width of [390, 1440]) {
  for (const station of stations) {
    test(`${station.name} uses its mode roundel on the board and in Customise at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`/board/view#stop=${station.id}&p1=rail`)
      const board = page.locator('[data-slot="arrivals-board"]').first()
      await expect(board.getByRole("heading", { name: station.name })).toBeVisible({ timeout: 30_000 })
      await expect(board.locator(`svg[aria-label="${station.label} (placeholder)"]`).first()).toBeAttached()
      await page.goto(`/board#stop=${station.id}&p1=rail`)
      const editor = page.getByRole("button", { name: /^(Edit )?Line status$/ }).first()
      await revealEditor(page, editor)
      await editor.click()
      const sheet = page.locator('[data-editor-sheet]').last()
      await expect(sheet.locator(`svg[aria-label="${station.label} (placeholder)"]`).first()).toBeAttached()
    })
  }
}
