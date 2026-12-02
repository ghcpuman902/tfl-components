import { expect, test, type Page } from "@playwright/test"

test.use({ viewport: { width: 390, height: 844 } })

const SHORT_LINE = "Liverpool St"
const FULL_LINE = "Liverpool Street"

const visiblePaint = async (page: Page, width: number) =>
  page.locator(`#width [data-station-width-box="${width}"]`).evaluate((box) => {
    const paint = box.querySelector("[aria-hidden='true']")
    if (!paint) return { text: "", lines: [] as string[], overflowX: 0, minInset: 0 }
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
    return {
      text: lines.join("\n"),
      lines,
      overflowX: box.scrollWidth - box.clientWidth,
      minInset: insets.length ? Math.min(...insets) : 0,
      ellipsis: getComputedStyle(paint).textOverflow,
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
  await page.locator("#width").scrollIntoViewIfNeeded()
}

test("88 and 120 px boxes use the short form with horizontal clearance, light and dark", async ({
  page,
}) => {
  for (const theme of ["light", "dark"] as const) {
    await openSection(page, theme)

    for (const width of [88, 120]) {
      const box = page.locator(`#width [data-station-width-box="${width}"]`)
      await expect(box).toBeVisible()

      await expect
        .poll(async () => (await visiblePaint(page, width)).text, {
          timeout: 8_000,
        })
        .toContain(SHORT_LINE)

      const paint = await visiblePaint(page, width)
      expect(paint.lines.join(" "), `${theme} ${width}px lines`).not.toContain(
        FULL_LINE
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
  for (const label of ["(for Maritime Greenwich)", "(for ExCel)"]) {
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
  for (const label of ["(for Maritime Greenwich)", "(for ExCel)"]) {
    const color = await colourOf(label)
    expect(color, `dark ${label} (fg ${fg} / ${fgRgb})`).toBe(fgRgb)
  }
})
