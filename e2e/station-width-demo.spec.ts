import { expect, test, type Page } from "@playwright/test"

test.use({ viewport: { width: 390, height: 844 } })

const TIER1_LINE = "Liverpool St"
const TIGHT_LINE = "Lvp St"
const FULL_LINE = "Liverpool Street"

const visiblePaint = async (page: Page, width: number) =>
  page.locator(`#width [data-station-width-box="${width}"]`).evaluate((box) => {
    const paint = box.querySelector("[aria-hidden='true']")
    if (!paint) return { text: "", lines: [] as string[], overflowX: 0, minInset: 0, ellipsis: "", fontSize: 0 }
    const boxRect = box.getBoundingClientRect()
    const lineSpans = [...paint.querySelectorAll(":scope > span.whitespace-nowrap, :scope span.whitespace-nowrap")]
    const unique = lineSpans.length
      ? lineSpans
      : [...paint.querySelectorAll("span")].filter((span) => {
          const cs = getComputedStyle(span)
          return (
            span.childElementCount === 0 &&
            Number.parseFloat(cs.fontSize) > 1 &&
            (span.textContent ?? "").trim()
          )
        })

    const lines = (unique.length ? unique : []).map((span) => {
      const parts = [...span.childNodes].flatMap((node) => {
        if (node.nodeType === Node.TEXT_NODE) return [node.textContent ?? ""]
        if (node instanceof HTMLElement) {
          const size = Number.parseFloat(getComputedStyle(node).fontSize)
          if (size <= 1) return []
          return [node.textContent ?? ""]
        }
        return []
      })
      // When the line is a single nowrap span whose children include tokens
      // and zero-size find expanders, join only visible tokens.
      if (parts.length) return parts.join("")
      const cs = getComputedStyle(span)
      if (Number.parseFloat(cs.fontSize) <= 1) return ""
      return span.textContent ?? ""
    }).filter(Boolean)

    const textRects = (unique.length ? unique : []).map((el) => el.getBoundingClientRect())
    const insets = textRects.flatMap((r) => [
      r.left - boxRect.left,
      boxRect.right - r.right,
    ])
    const [firstText] = unique
    const fontSize = firstText
      ? Number.parseFloat(getComputedStyle(firstText).fontSize)
      : 0
    return {
      text: lines.join("\n"),
      lines,
      overflowX: box.scrollWidth - box.clientWidth,
      minInset: insets.length ? Math.min(...insets) : 0,
      ellipsis: getComputedStyle(paint).textOverflow,
      fontSize,
    }
  })

const openSection = async (page: Page, theme: "light" | "dark") => {
  await page.emulateMedia({ colorScheme: theme })
  await page.addInitScript((t) => {
    localStorage.setItem("theme", t)
  }, theme)
  await page.goto("/docs/station-name-labels")
  await page.evaluate((t) => {
    document.documentElement.classList.toggle("dark", t === "dark")
    document.documentElement.style.colorScheme = t
  }, theme)
  await page.evaluate(() => document.fonts.ready)
  // The section can be swapped in as the page finishes loading; scroll to whichever copy is attached.
  await expect(async () => {
    await page.locator("#width").scrollIntoViewIfNeeded({ timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
}

test("88 and 120 px boxes use typography short forms at full size with clearance", async ({
  page,
}) => {
  for (const theme of ["light", "dark"] as const) {
    await openSection(page, theme)

    const expected = {
      120: TIER1_LINE,
      88: TIGHT_LINE,
    } as const

    for (const width of [88, 120] as const) {
      const box = page.locator(`#width [data-station-width-box="${width}"]`)
      await expect(box).toBeVisible()

      await expect
        .poll(async () => (await visiblePaint(page, width)).text, {
          timeout: 8_000,
        })
        .toContain(expected[width])

      const paint = await visiblePaint(page, width)
      const joined = paint.lines.join(" ")
      expect(joined, `${theme} ${width}px lines`).not.toContain(FULL_LINE)
      if (width === 88) {
        expect(joined, `${theme} 88px still on Liverpool St`).not.toContain(
          TIER1_LINE
        )
      }
      if (width === 120) {
        expect(joined, `${theme} 120px jumped to Lvp`).not.toContain(TIGHT_LINE)
      }
      expect(paint.fontSize, `${theme} ${width}px should not shrink`).toBeCloseTo(
        16,
        0
      )
      expect(paint.overflowX, `${theme} ${width}px overflow`).toBeLessThanOrEqual(
        0.5
      )
      expect(paint.ellipsis, `${theme} ${width}px ellipsis`).not.toBe("ellipsis")
      // py-2.5 / px-2.5 = 10px; allow 1px of raster/subpixel slack.
      expect(paint.minInset, `${theme} ${width}px inset`).toBeGreaterThanOrEqual(
        9
      )
    }
  }
})

test("the 320px width label stays fully visible at a 390 px screen", async ({
  page,
}) => {
  await openSection(page, "light")
  const label = page.locator('#width [data-station-width-label="320"]')
  await expect(label).toBeVisible()
  await expect(label).toHaveText("320px")
  const box = await label.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return {
      text: el.textContent,
      left: r.left,
      right: r.right,
      overflow: el.scrollWidth - el.clientWidth,
    }
  })
  expect(box.text).toBe("320px")
  expect(box.left).toBeGreaterThanOrEqual(0)
  expect(box.right).toBeLessThanOrEqual(390)
  expect(box.overflow).toBeLessThanOrEqual(0.5)
})

test("qualifier captions stay TfL blue in light mode and use the foreground token in dark mode", async ({
  page,
}) => {
  const colourOf = async (label: string) =>
    page.evaluate((text) => {
      const nodes = [...document.querySelectorAll("#width span")].filter(
        (el) => el.textContent === text
      )
      const painted = nodes.find((el) => {
        const cs = getComputedStyle(el)
        return cs.position === "absolute" && Number.parseFloat(cs.fontSize) > 1
      })
      return painted ? getComputedStyle(painted).color : null
    }, label)

  await openSection(page, "light")
  for (const label of ["(for Maritime Greenwich)", "(for ExCeL)"]) {
    const color = await colourOf(label)
    expect(color, `light ${label}`).toBe("rgb(0, 25, 168)")
  }

  await openSection(page, "dark")
  const fg = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--foreground").trim())
  const fgRgb = await page.evaluate(() => {
    const probe = document.createElement("span")
    probe.style.color = "var(--foreground)"
    document.body.append(probe)
    const color = getComputedStyle(probe).color
    probe.remove()
    return color
  })
  for (const label of ["(for Maritime Greenwich)", "(for ExCeL)"]) {
    const color = await colourOf(label)
    expect(color, `dark ${label} (fg ${fg} / ${fgRgb})`).toBe(fgRgb)
  }
})
