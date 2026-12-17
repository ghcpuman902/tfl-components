import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { LOW_RANGE_MILES } from "@/lib/tfl/santander-ebikes"
import {
  CycleHireEBikeLine,
  EBikeBattery,
} from "@/components/tfl/cycle-hire/cycle-hire-ebike-line"
import { CycleHireDockRow } from "@/components/tfl/cycle-hire/cycle-hire-docks-detail"
import {
  CycleHireDockTile,
  CycleHireDocksDisplay,
} from "@/components/tfl/cycle-hire/cycle-hire-docks-display"
import type { CycleHireDock } from "@/lib/tfl/cycle-hire-types"
import {
  EBIKE_FORMAT_HYSTERESIS_PX,
  EBIKE_LOW_RANGE_MILES,
  dockSuffixLengths,
  eBikeBatteryLevel,
  eBikeLineLabel,
  fitEBikeCount,
  fitEBikeLayout,
  hiddenEBikesLabel,
  pickCycleHireEBikes,
  splitEBikeNumber,
  type CycleHireDockEBikeMap,
  type CycleHireEBike,
} from "./cycle-hire-ebike-picks"

const bike = (
  id: string | null,
  rangeMiles: number | null
): CycleHireEBike => ({ id, rangeMiles })
const lyft = (...eBikes: CycleHireEBike[]) => ({
  source: "lyft" as const,
  eBikes,
})
const labels = (data: CycleHireDockEBikeMap, dockId: string, options = {}) =>
  pickCycleHireEBikes(data, {}, options).docks[dockId]?.picks.map(
    (pick) => pick.label
  )

describe("e-bike picks", () => {
  it("shows the two best-range bikes by default, best first", () => {
    const data = {
      A: lyft(
        bike("60412", 12),
        bike("60163", 36),
        bike("62624", 24),
        bike("60243", 3)
      ),
    }
    assert.deepEqual(labels(data, "A"), ["163", "624"])
  })

  it("never ranks a low bike above a usable one, and unknown range last", () => {
    const data = {
      A: lyft(bike("60001", null), bike("60002", 4.9), bike("60003", 5)),
    }
    assert.deepEqual(
      pickCycleHireEBikes(data).docks.A?.all.map((pick) => pick.label),
      ["003", "002", "001"]
    )
  })

  it("uses 4 digits for the whole dock when two of its bikes share the last 3", () => {
    const data = {
      A: lyft(bike("61116", 30), bike("63116", 20), bike("60500", 10)),
    }
    const picks = pickCycleHireEBikes(data).docks.A
    assert.equal(picks?.digits, 4)
    assert.deepEqual(
      picks?.all.map((pick) => pick.label),
      ["1116", "3116", "0500"]
    )
  })

  it("checks collisions against every bike before picking visible bikes", () => {
    // The clashing bike is hidden (third by range) but still forces 4 digits.
    const data = {
      A: lyft(bike("60163", 36), bike("62624", 24), bike("64163", 2)),
    }
    assert.deepEqual(labels(data, "A"), ["0163", "2624"])
  })

  it("escalates only the docks involved in a clash across docks", () => {
    const data = {
      A: lyft(bike("60163", 36), bike("62624", 24)),
      B: lyft(bike("61163", 20)),
      C: lyft(bike("60777", 30)),
    }
    assert.deepEqual(dockSuffixLengths(data), { A: 4, B: 4, C: 3 })
    assert.deepEqual(labels(data, "B"), ["1163"])
    assert.deepEqual(labels(data, "C"), ["777"])
  })

  it("falls back to the full number when 4 digits still clash", () => {
    const data = {
      A: lyft(bike("61116", 30), bike("71116", 20), bike("60200", 10)),
    }
    const picks = pickCycleHireEBikes(data).docks.A
    assert.equal(picks?.digits, "full")
    assert.deepEqual(
      picks?.picks.map((pick) => pick.label),
      ["61116", "71116"]
    )
  })

  it("shows a number that is not 5 digits in full, without escalating the dock", () => {
    const data = {
      A: lyft(bike("A1163", 30), bike("60163", 20), bike("123", 10)),
    }
    const picks = pickCycleHireEBikes(data).docks.A
    assert.equal(picks?.digits, 3)
    assert.deepEqual(
      picks?.all.map((pick) => pick.label),
      ["A1163", "163", "123"]
    )
  })

  it("maps range to battery level with documented thresholds", () => {
    assert.equal(EBIKE_LOW_RANGE_MILES, LOW_RANGE_MILES)
    assert.equal(eBikeBatteryLevel(0), "low")
    assert.equal(eBikeBatteryLevel(4.9), "low")
    assert.equal(eBikeBatteryLevel(5), "mid")
    assert.equal(eBikeBatteryLevel(19.9), "mid")
    assert.equal(eBikeBatteryLevel(20), "high")
    assert.equal(eBikeBatteryLevel(null), "unknown")
  })

  it("caps at 4 total slots (<=4 bikes -> max 4, >4 bikes -> max 3 + +N) and fits fewer when narrow", () => {
    const fourData = {
      A: lyft(
        bike("60001", 36),
        bike("60002", 28),
        bike("60003", 17),
        bike("60004", 12)
      ),
    }
    const fourWide = pickCycleHireEBikes(fourData, {}, { rowWidthPx: 545 })
      .docks.A
    const fourMobile = pickCycleHireEBikes(fourData, {}, { rowWidthPx: 238 })
      .docks.A
    const fourTiny = pickCycleHireEBikes(fourData, {}, { rowWidthPx: 180 })
      .docks.A
    assert.ok(fourWide && fourMobile && fourTiny)
    assert.equal(fourWide.picks.length, 4)
    assert.equal(fourWide.format, "full")
    assert.equal(hiddenEBikesLabel(fourWide), null)
    assert.equal(fourMobile.picks.length, 4)
    assert.equal(fourMobile.format, "suffix")
    assert.equal(hiddenEBikesLabel(fourMobile), null)
    assert.equal(fourTiny.picks.length, 2)
    assert.equal(hiddenEBikesLabel(fourTiny), "+2 more")

    const sixData = {
      A: lyft(
        bike("60001", 36),
        bike("60002", 28),
        bike("60003", 17),
        bike("60004", 3),
        bike("60005", 2),
        bike("60006", 1)
      ),
    }
    const sixWide = pickCycleHireEBikes(sixData, {}, { rowWidthPx: 900 }).docks
      .A
    const sixNarrow = pickCycleHireEBikes(sixData, {}, { rowWidthPx: 180 })
      .docks.A
    assert.ok(sixWide && sixNarrow)
    assert.equal(sixWide.picks.length, 3)
    assert.equal(sixWide.format, "full")
    assert.equal(hiddenEBikesLabel(sixWide), "+3 low")
    assert.equal(sixNarrow.picks.length, 2)
    assert.equal(hiddenEBikesLabel(sixNarrow), "+4 more")
  })

  it("always fits at least one bike even in a very narrow container", () => {
    const data = { A: lyft(bike("60001", 30), bike("60002", 20)) }
    const all = pickCycleHireEBikes(data).docks.A!.all
    assert.equal(fitEBikeCount(all, 40), 1)
    assert.equal(fitEBikeCount(all, undefined), 2)
  })

  it("says +N low only when every hidden bike is low, otherwise +N more", () => {
    const allLow = pickCycleHireEBikes({
      A: lyft(
        bike("60001", 30),
        bike("60002", 20),
        bike("60003", 3),
        bike("60004", 1)
      ),
    }).docks.A
    const mixed = pickCycleHireEBikes({
      A: lyft(
        bike("60001", 30),
        bike("60002", 20),
        bike("60003", 3),
        bike("60004", 8)
      ),
    }).docks.A
    const unknown = pickCycleHireEBikes({
      A: lyft(bike("60001", 30), bike("60002", 20), bike("60003", null)),
    }).docks.A
    const none = pickCycleHireEBikes({ A: lyft(bike("60001", 30)) }).docks.A
    assert.ok(allLow && mixed && unknown && none)
    assert.equal(hiddenEBikesLabel(allLow), "+2 low")
    assert.equal(hiddenEBikesLabel(mixed), "+2 more")
    assert.equal(hiddenEBikesLabel(unknown), "+1 more")
    assert.equal(hiddenEBikesLabel(none), null)
  })

  it("shows range for website-only data and nothing for counts-only or empty docks", () => {
    const result = pickCycleHireEBikes({
      W: {
        source: "website",
        eBikes: [bike(null, 12.4), bike(null, 30), bike(null, null)],
      },
      C: { source: "counts", eBikes: [] },
      E: lyft(),
    })
    assert.deepEqual(
      result.docks.W?.picks.map((pick) => pick.label),
      ["30 mi", "12 mi"]
    )
    assert.equal(result.docks.W?.hidden, 0)
    assert.equal(result.docks.C, undefined)
    assert.equal(result.docks.E, undefined)
  })
})

describe("e-bike picks across refreshes", () => {
  it("keeps the shown bikes and their order through small range jitter", () => {
    const first = pickCycleHireEBikes({
      A: lyft(bike("60163", 30), bike("62624", 29), bike("60500", 28)),
    })
    const next = pickCycleHireEBikes(
      { A: lyft(bike("60163", 29), bike("62624", 30.5), bike("60500", 31)) },
      first.memory
    )
    assert.deepEqual(
      next.docks.A?.picks.map((pick) => pick.label),
      ["163", "624"]
    )
  })

  it("preserves stability for all visible bikes when more than two are shown", () => {
    const first = pickCycleHireEBikes(
      {
        A: lyft(
          bike("60101", 34),
          bike("60102", 33),
          bike("60103", 32),
          bike("60104", 31),
          bike("60105", 30)
        ),
      },
      {},
      { maxVisible: 4 }
    )
    const next = pickCycleHireEBikes(
      {
        A: lyft(
          bike("60101", 33),
          bike("60102", 34.5),
          bike("60103", 31),
          bike("60104", 32.5),
          bike("60105", 32.8)
        ),
      },
      first.memory,
      { maxVisible: 4 }
    )
    assert.deepEqual(
      next.docks.A?.picks.map((pick) => pick.label),
      ["101", "102", "103", "104"]
    )
  })

  it("lets a clearly better bike in", () => {
    const first = pickCycleHireEBikes({
      A: lyft(bike("60163", 30), bike("62624", 20), bike("60500", 10)),
    })
    const next = pickCycleHireEBikes(
      { A: lyft(bike("60163", 30), bike("62624", 20), bike("60500", 25)) },
      first.memory
    )
    assert.deepEqual(
      next.docks.A?.picks.map((pick) => pick.label),
      ["163", "500"]
    )
  })

  it("keeps 4 digits while a bike it showed is still there, then drops back", () => {
    const first = pickCycleHireEBikes({
      A: lyft(bike("61116", 30), bike("63116", 20)),
    })
    assert.equal(first.docks.A?.digits, 4)
    const clashGone = pickCycleHireEBikes(
      { A: lyft(bike("61116", 30), bike("60200", 10)) },
      first.memory
    )
    assert.deepEqual(
      clashGone.docks.A?.picks.map((pick) => pick.label),
      ["1116", "0200"]
    )
    const allNew = pickCycleHireEBikes(
      { A: lyft(bike("60300", 30), bike("60400", 10)) },
      clashGone.memory
    )
    assert.deepEqual(
      allNew.docks.A?.picks.map((pick) => pick.label),
      ["300", "400"]
    )
  })

  it("remembers a dock through a refresh that left it out", () => {
    const first = pickCycleHireEBikes({
      A: lyft(bike("61116", 30), bike("63116", 20)),
    })
    const gap = pickCycleHireEBikes({}, first.memory)
    const back = pickCycleHireEBikes(
      { A: lyft(bike("61116", 30), bike("60200", 10)) },
      gap.memory
    )
    assert.equal(back.docks.A?.digits, 4)
  })
})

describe("dock e-bike line label", () => {
  it("speaks the picks and what is hidden", () => {
    const picks = pickCycleHireEBikes({
      A: lyft(bike("60163", 36), bike("62624", 24), bike("60243", 3)),
    }).docks.A
    assert.ok(picks)
    assert.equal(
      eBikeLineLabel("Nesham Street", picks),
      "E-bikes at Nesham Street: bike 163, 36 mi; bike 624, 24 mi; +1 low. Show all"
    )
  })
})

describe("two-tone mid battery icon", () => {
  it("renders a muted outer shell and green inner bars matching Lucide BatteryMedium", () => {
    const html = renderToStaticMarkup(
      createElement(EBikeBattery, { level: "mid" })
    )
    assert.match(html, /viewBox="0 0 24 24"/)
    assert.match(html, /stroke-width="2"/)
    assert.match(html, /text-muted-foreground/)
    assert.match(html, /text-emerald-600 dark:text-emerald-400/)
    assert.match(html, /d="M6 14v-4"/)
    assert.match(html, /d="M10 14v-4"/)
  })
})

describe("full numbers vs suffix-only and hysteresis", () => {
  const sixBikes = pickCycleHireEBikes({
    A: lyft(
      bike("60163", 36),
      bike("62624", 24),
      bike("61509", 16),
      bike("60872", 11),
      bike("60243", 3),
      bike("61904", 2)
    ),
  }).docks.A!.all

  it("uses full numbers whenever they show at least as many bikes as suffix-only", () => {
    // At 545px (desktop left column), 3 bikes + "+3" fit in full (277px) -> capped at 3 full.
    const wide = fitEBikeLayout(sixBikes, 545)
    assert.deepEqual(wide, { format: "full", count: 3 })

    // At 238px (mobile left column), full fits 2 while suffix fits 3 -> drops to suffix-only.
    const tight = fitEBikeLayout(sixBikes, 238)
    assert.deepEqual(tight, { format: "suffix", count: 3 })

    // With 2 bikes on mobile (238px), full fits both (140px) -> stays full.
    const twoBikes = sixBikes.slice(0, 2)
    assert.deepEqual(fitEBikeLayout(twoBikes, 238), {
      format: "full",
      count: 2,
    })
  })

  it("does not flicker between full and suffix-only on small width changes near the threshold", () => {
    // 3 full 5-digit bikes + "+3 low" need 3*64 + 2*12 + 12 + 49 = 277px.
    const atThreshold = fitEBikeLayout(sixBikes, 277)
    assert.equal(atThreshold.format, "full")
    const slightDip = fitEBikeLayout(sixBikes, 267, atThreshold.format)
    assert.equal(slightDip.format, "full")
    // Drop well past hysteresis (e.g. 240px) -> flips to suffix-only.
    const pastDip = fitEBikeLayout(sixBikes, 240, slightDip.format)
    assert.equal(pastDip.format, "suffix")

    // Coming back up to 285px (< 277 + 20px hysteresis): stays suffix-only.
    const slightRise = fitEBikeLayout(sixBikes, 285, pastDip.format)
    assert.equal(slightRise.format, "suffix")
    // Past 277 + 20px -> flips cleanly back to full.
    const pastRise = fitEBikeLayout(
      sixBikes,
      277 + EBIKE_FORMAT_HYSTERESIS_PX + 2,
      slightRise.format
    )
    assert.equal(pastRise.format, "full")
  })

  it("splits 3-digit, 4-digit, full, short, and null bike numbers cleanly", () => {
    assert.deepEqual(splitEBikeNumber({ id: "60163", label: "163" }), {
      prefix: "60",
      suffix: "163",
    })
    assert.deepEqual(splitEBikeNumber({ id: "61116", label: "1116" }), {
      prefix: "6",
      suffix: "1116",
    })
    assert.deepEqual(splitEBikeNumber({ id: "61116", label: "61116" }), {
      prefix: "",
      suffix: "61116",
    })
    assert.deepEqual(splitEBikeNumber({ id: "123", label: "123" }), {
      prefix: "",
      suffix: "123",
    })
    assert.deepEqual(splitEBikeNumber({ id: null, label: "30 mi" }), {
      prefix: "",
      suffix: "30 mi",
    })
  })
})

describe("shared cycle dock tile ordering, container counts, and header", () => {
  const sampleDock = {
    id: "BikePoints_101",
    name: "Nesham Street, Wapping",
    lat: 51.51,
    lon: -0.1,
    docks: 14,
    bikes: 7,
    standardBikes: 4,
    eBikes: 3,
    spaces: 7,
    brokenDocks: 0,
    isInstalled: true,
    isLocked: false,
    isTemporary: false,
    additionalProperties: [],
  } as unknown as CycleHireDock

  it("puts e-bikes first in counts and slot bars on both Display and Detail tiles", () => {
    const tileHtml = renderToStaticMarkup(
      createElement(CycleHireDockTile, { dock: sampleDock })
    )
    assert.ok(tileHtml.indexOf("E-bikes") < tileHtml.indexOf("Bikes"))
    assert.ok(tileHtml.indexOf("Bikes") < tileHtml.indexOf("Spaces"))
    assert.ok(tileHtml.indexOf("bg-cyan-400") < tileHtml.indexOf("bg-red-500"))
    // Counts shorten via container query (@container / @[36rem]), not viewport sm:
    assert.match(tileHtml, /@container/)
    assert.ok(tileHtml.includes("@[36rem]:inline"))
    assert.doesNotMatch(tileHtml, /sm:inline/)

    const detailHtml = renderToStaticMarkup(
      createElement(CycleHireDockRow, { dock: sampleDock })
    )
    const detailText = detailHtml.replaceAll("<!-- -->", "")
    assert.ok(
      detailText.indexOf(">3 ebikes<") > 0 &&
        detailText.indexOf(">3 ebikes<") < detailText.indexOf(">4 bikes<")
    )
    assert.ok(
      detailHtml.indexOf("bg-cyan-400") < detailHtml.indexOf("bg-red-500")
    )
  })

  it("renders Cycle hire docks header without a bottom grey rule", () => {
    const html = renderToStaticMarkup(
      createElement(CycleHireDocksDisplay, {
        data: [
          sampleDock,
          { ...sampleDock, id: "BikePoints_102", name: "Stonecutter Street" },
        ],
        tiles: 4,
      })
    )
    const headerChunk = html.slice(0, html.indexOf("Nesham Street"))
    assert.doesNotMatch(headerChunk, /after:bg-border/)
  })
})

describe("eBikeNumberDigits", () => {
  const data = {
    A: lyft(
      bike("60163", 36),
      bike("62624", 24),
      bike("61509", 16),
      bike("60872", 11),
      bike("60243", 3),
      bike("61904", 2)
    ),
  }

  it("keeps the current full or suffix behaviour in auto mode", () => {
    const auto = pickCycleHireEBikes(data, {}, { rowWidthPx: 296 }).docks.A
    const implicit = pickCycleHireEBikes(data, {}, {
      rowWidthPx: 296,
      numberDigits: "auto",
    }).docks.A
    assert.ok(auto && implicit)
    assert.deepEqual(implicit, auto)
    assert.equal(auto.format, "full")
    assert.deepEqual(
      auto.all.map((pick) => pick.label),
      ["163", "624", "509", "872", "243", "904"]
    )
  })

  for (const digits of [1, 2, 3, 4, 5] as const) {
    it(`shows the last ${digits} digit(s) in one colour and keeps the full id`, () => {
      const picks = pickCycleHireEBikes(data, {}, {
        rowWidthPx: 900,
        numberDigits: digits,
      }).docks.A
      assert.ok(picks)
      // Never switches to the full number, even on a wide row.
      assert.equal(picks.format, "suffix")
      assert.deepEqual(
        picks.all.map((pick) => pick.label),
        ["60163", "62624", "61509", "60872", "60243", "61904"].map((id) =>
          id.slice(-digits)
        )
      )
      // The popover renders FullNumber from pick.id, so it keeps all 5 digits.
      for (const pick of picks.all) {
        const { prefix, suffix } = splitEBikeNumber(pick)
        assert.equal(prefix + suffix, pick.id)
      }
      // 4-slot cap: more than 4 bikes shows at most 3 + "+N".
      assert.equal(picks.picks.length, 3)
      assert.equal(hiddenEBikesLabel(picks), "+3 more")
    })
  }

  it("caps fixed digits to the length of a short id", () => {
    const picks = pickCycleHireEBikes(
      { A: lyft(bike("123", 30), bike("7", 20)) },
      {},
      { numberDigits: 5 }
    ).docks.A
    assert.deepEqual(
      picks?.all.map((pick) => pick.label),
      ["123", "7"]
    )
  })

  it("fits fixed digits by the N-digit label width", () => {
    const oneDigit = pickCycleHireEBikes(data, {}, {
      rowWidthPx: 180,
      numberDigits: 1,
    }).docks.A
    const threeDigits = pickCycleHireEBikes(data, {}, {
      rowWidthPx: 180,
      numberDigits: 3,
    }).docks.A
    assert.ok(oneDigit && threeDigits)
    assert.equal(oneDigit.picks.length, 3)
    assert.ok(threeDigits.picks.length < oneDigit.picks.length)
  })
})

describe("eBikePrefixClassName", () => {
  const picks = {
    ...pickCycleHireEBikes(
      { A: lyft(bike("60163", 36), bike("62624", 24)) },
      {},
      { rowWidthPx: 900 }
    ).docks.A!,
  }

  it("merges caller classes over text-muted-foreground on the prefix", () => {
    assert.equal(picks.format, "full")
    const plain = renderToStaticMarkup(
      createElement(CycleHireEBikeLine, { dockName: "Nesham Street", picks })
    )
    assert.ok(plain.includes('class="text-muted-foreground">60<'))

    const custom = renderToStaticMarkup(
      createElement(CycleHireEBikeLine, {
        dockName: "Nesham Street",
        picks,
        prefixClassName: "font-normal text-foreground",
      })
    )
    assert.ok(custom.includes('class="font-normal text-foreground">60<'))
    assert.ok(!custom.includes("text-muted-foreground\">60<"))
  })
})
