import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, it } from "node:test"

const root = join(dirname(fileURLToPath(import.meta.url)), "../..")
const read = (relative: string) => readFileSync(join(root, relative), "utf8")

describe("bus board loading skeleton", () => {
  const view = read("registry/tfl/arrivals/arrivals-board-view.tsx")
  const bus = read("registry/tfl/arrivals/bus-arrivals-board.tsx")
  const rail = read("registry/tfl/arrivals/rail-arrivals-board.tsx")

  it("reuses the Tube ArrivalsBoardSkeleton, not a restyled copy", () => {
    assert.match(bus, /export const BusArrivalsBoardSkeleton/)
    assert.match(bus, /<ArrivalsBoardSkeleton\b/)
    assert.match(bus, /mode="bus"/)
    assert.match(bus, /shell="rail"/)
    assert.match(rail, /<ArrivalsBoardSkeleton\b/)
    assert.match(rail, /mode="rail"/)
    assert.match(view, /shell\?:\s*"rail"\s*\|\s*"route"/)
    // Bus opts into the Tube (rail) body; the route placeholder stays for river.
    const skeletonFn = view.slice(
      view.indexOf("export const ArrivalsBoardSkeleton"),
      view.indexOf("\nconst HeldGroupBody")
    )
    assert.match(skeletonFn, /const routeShell =/)
    assert.match(
      skeletonFn,
      /shell \?\? \(isRouteArrivalsMode\(mode\) \? "route" : "rail"\)/
    )
    assert.doesNotMatch(skeletonFn, /isRouteArrivalsMode\(mode\) \? \(/)
    assert.match(skeletonFn, /routeShell \? \(/)
  })

  it("paints held skeleton bars without rounded corners", () => {
    assert.match(view, /Skeleton className="h-5 w-full rounded-none"/)
    assert.match(view, /Skeleton className="h-6 w-28 rounded-none"/)
  })
})
