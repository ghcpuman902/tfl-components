import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  CENTRAL_LONDON_VIEW,
  nearestPoint,
  pointForIds,
  resolveExplorerStartView,
} from "./explorer-start-view.ts"

const abbey = { id: "910GABRYRD", lat: 51.5309, lon: -0.0014 }
const oxford = {
  id: "940GZZLUOXC",
  aliasIds: ["HUBOXC"],
  lat: 51.5152,
  lon: -0.1415,
}
const brixton = { id: "940GZZLUBXN", lat: 51.4627, lon: -0.1145 }
const points = [abbey, oxford, brixton]

describe("resolveExplorerStartView", () => {
  it("opens on central London, not the first row, when nothing is known", () => {
    assert.deepEqual(resolveExplorerStartView({ points }), CENTRAL_LONDON_VIEW)
  })

  it("prefers the saved Board location over everything else", () => {
    const view = resolveExplorerStartView({
      points,
      boardIds: ["HUBOXC"],
      grantedLocation: { lat: 51.4627, lon: -0.1145 },
      chosenId: abbey.id,
    })
    assert.equal(view.lat, oxford.lat)
    assert.equal(view.zoom, 15)
  })

  it("then the nearest point to an already granted location", () => {
    const view = resolveExplorerStartView({
      points,
      grantedLocation: { lat: 51.463, lon: -0.113 },
      chosenId: abbey.id,
    })
    assert.equal(view.lat, brixton.lat)
  })

  it("then the point the user chose", () => {
    const view = resolveExplorerStartView({ points, chosenId: abbey.id })
    assert.equal(view.lon, abbey.lon)
  })

  it("ignores a granted location far from every point", () => {
    assert.deepEqual(
      resolveExplorerStartView({
        points,
        grantedLocation: { lat: 40.7, lon: -74 },
      }),
      CENTRAL_LONDON_VIEW
    )
  })

  it("skips ids that are not on the map and points without a position", () => {
    assert.equal(pointForIds([{ id: "x" }], ["x"]), undefined)
    assert.equal(pointForIds(points, ["nope"]), undefined)
    assert.equal(
      nearestPoint([{ id: "x" }], { lat: 51.5, lon: -0.1 }),
      undefined
    )
  })

  it("uses the given fallback", () => {
    const fallback = { lat: 1, lon: 2, zoom: 3 }
    assert.deepEqual(
      resolveExplorerStartView({ points: [], fallback }),
      fallback
    )
  })
})
