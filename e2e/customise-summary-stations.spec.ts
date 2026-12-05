import { expect, test } from "@playwright/test"
import { revealEditor } from "./support/customise"

const cases = [
  {
    mode: "Trains",
    panel: "rail",
    hash: "#stop=940GZZLUOXC&p1=rail&a.more=940GZZLUGPK,940GZZLUBST",
    names: ["Oxford Circus", "Green Park", "Baker Street"],
  },
  {
    mode: "River boats",
    panel: "river",
    hash: "#p1=river&r.stop=930GTMP,930GBSE,930GNEL",
    names: ["Tower Pier", "Cadogan Pier", "Rotherhithe Pier"],
  },
]

for (const width of [390, 1440]) {
  for (const { mode, panel, hash, names } of cases) {
    test(`${mode} summary names all three selections at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`/board${hash}`)
      const editor = page.getByRole("button", { name: new RegExp(`^(Edit )?${mode}$`) }).first()
      await revealEditor(page, editor)
      const summary = page.locator(`[data-panel="${panel}"]`)
      for (const name of names) {
        await expect(summary).toContainText(name, { timeout: 30_000 })
      }
    })
  }
}
