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

  test(`part rows space title and summary evenly at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/board#stop=940GZZLUOXC&p1=rail,bus,status,river,cycle&b.stop=490000173RC&r.stop=930GBSE&c.docks=BikePoints_116")
    const editor = page.getByRole("button", { name: /^(Edit )?Line status$/ }).first()
    await revealEditor(page, editor)
    await expect(page.locator('[data-panel="bus"] [data-part-summary] > :last-child')).toBeVisible({ timeout: 30_000 })
    const rows = await page.locator("li[data-panel]").evaluateAll((items) =>
      items.map((li) => {
        const title = li.querySelector("[data-part-title]")!.getBoundingClientRect()
        const button = li.querySelector("[data-part-title]")!.closest("button")!.getBoundingClientRect()
        const summary = li.querySelector<HTMLElement>("[data-part-summary]")
        const shown = summary && getComputedStyle(summary).display !== "none" ? summary : null
        const box = li.getBoundingClientRect()
        const border = parseFloat(getComputedStyle(li).borderBottomWidth) || 0
        return {
          kind: li.getAttribute("data-panel"),
          height: box.height,
          target: button.height,
          aboveTitle: title.top - box.top,
          titleToSummary: shown ? shown.firstElementChild!.getBoundingClientRect().top - title.bottom : null,
          belowSummary: shown ? box.bottom - border - shown.lastElementChild!.getBoundingClientRect().bottom : null,
        }
      })
    )
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row.target, `${row.kind} tap target`).toBeGreaterThanOrEqual(44)
      expect(row.aboveTitle, `${row.kind} divider to title`).toBeGreaterThanOrEqual(11)
      expect(row.aboveTitle, `${row.kind} divider to title`).toBeLessThanOrEqual(15)
      if (row.titleToSummary === null) {
        // A one-line row keeps its 48px.
        expect(row.height, `${row.kind} one-line row`).toBeGreaterThanOrEqual(48)
        continue
      }
      expect(row.titleToSummary, `${row.kind} title to summary`).toBeGreaterThanOrEqual(2)
      expect(row.titleToSummary, `${row.kind} title to summary`).toBeLessThanOrEqual(6)
      expect(row.belowSummary, `${row.kind} summary to divider`).toBeGreaterThanOrEqual(11)
      expect(row.belowSummary, `${row.kind} summary to divider`).toBeLessThanOrEqual(15)
      // Even: the space above the title matches the space below the summary.
      expect(Math.abs(row.aboveTitle - row.belowSummary!), `${row.kind} even`).toBeLessThanOrEqual(2)
    }
  })
}
