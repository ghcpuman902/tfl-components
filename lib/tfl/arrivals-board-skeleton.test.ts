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

  it("uses square bars and the loaded grid and whole rhythm tiles", () => {
    const bound = read("registry/tfl/arrivals/arrivals-bound-group.tsx")
    const skeleton = view.slice(view.indexOf("export const ArrivalsBoardSkeleton"), view.indexOf("\nconst HeldGroupBody"))
    assert.match(view, /const TYPICAL_BUS_ROUTE_GROUPS = 2/)
    assert.match(view, /const TYPICAL_BUS_ROWS_PER_GROUP = 3/)
    assert.match(skeleton, /pageSize \?\? TYPICAL_BUS_ROWS_PER_GROUP/)
    assert.match(skeleton, /cn\(GROUPS_GRID_CLASS, classNames\?\.groups\)/)
    assert.equal((view.match(/cn\(GROUPS_GRID_CLASS, classNames\?\.groups\)/g) ?? []).length, 3)
    assert.match(skeleton, /ARRIVALS_TILE_CLASS/)
    assert.match(view, /HeldRowTile[\s\S]*?ARRIVALS_TILE_CLASS[\s\S]*?h-6 w-full/)
    assert.match(skeleton, /h-7 w-28/)
    assert.match(bound, /text-xl leading-7 font-semibold/)
    assert.match(bound, /grid items-center gap-x-3 text-base/)
    assert.match(skeleton, /groupCount \?\? TYPICAL_BUS_ROUTE_GROUPS/)
    assert.match(skeleton, /h-7 w-28 rounded-none/)
    assert.match(view, /h-6 w-full rounded-none/)
    assert.match(bus, /pageSize=\{pageSize\}[\s\S]*groupCount=\{groupCount\}[\s\S]*classNames=\{classNames\}/)
  })
})
