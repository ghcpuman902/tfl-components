import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  defaultLandingSelection,
  isDefaultLandingSelection,
  landingHashFromSelection,
  selectionFromLandingHash,
} from "@/lib/landing/landing-board-url"
import type { ExplorerTubeRailPoint } from "@/lib/tfl/explorer/common"
import type { PlaceHit } from "@/lib/tfl/homepage-live/search"

const KX_ID = "940GZZLUKSX"
const BH_ID = "940GZZLUBKH"

const stations: ExplorerTubeRailPoint[] = [
  {
    id: KX_ID,
    aliasIds: [],
    name: "King's Cross St. Pancras",
    displayName: "King's Cross St. Pancras",
    modes: ["tube"],
    lines: ["northern", "piccadilly", "victoria"],
  },
  {
    id: BH_ID,
    aliasIds: [],
    name: "Blackhorse Road",
    displayName: "Blackhorse Road",
    modes: ["tube"],
    lines: ["victoria"],
  },
]

describe("landing board URL", () => {
  it("leaves the default station off the URL", () => {
    const kx = defaultLandingSelection(stations, KX_ID)
    assert.equal(kx.kind, "station")
    assert.equal(kx.id, KX_ID)
    assert.equal(isDefaultLandingSelection(kx, KX_ID), true)
    assert.equal(landingHashFromSelection(kx, KX_ID), "")
    assert.equal(selectionFromLandingHash("", stations, KX_ID), null)
    assert.equal(selectionFromLandingHash("#space", stations, KX_ID), null)
  })

  it("writes and reads a Tube stop with the Board's stop and stopName params", () => {
    const blackhorse: PlaceHit = {
      kind: "station",
      id: BH_ID,
      name: "Blackhorse Road",
      lines: ["victoria"],
      stopIds: [BH_ID],
    }
    const hash = landingHashFromSelection(blackhorse, KX_ID)
    assert.equal(hash, "#stop=940GZZLUBKH&stopName=Blackhorse+Road")
    const read = selectionFromLandingHash(hash, stations, KX_ID)
    assert.ok(read)
    assert.equal(read.kind, "station")
    assert.equal(read.id, BH_ID)
    assert.equal(read.name, "Blackhorse Road")
  })

  it("writes and reads a bus stop with the Board's b.stop and p1 params", () => {
    const stop: PlaceHit = {
      kind: "bus",
      id: "490000129E",
      name: "Pentonville Road / Baron Street",
      routes: ["30"],
    }
    const hash = landingHashFromSelection(stop, KX_ID)
    assert.match(hash, /#/)
    assert.match(hash, /b\.stop=490000129E/)
    assert.match(hash, /p1=bus/)
    assert.match(hash, /stopName=Pentonville\+Road/)
    const read = selectionFromLandingHash(hash, stations, KX_ID)
    assert.ok(read)
    assert.equal(read.kind, "bus")
    assert.equal(read.id, "490000129E")
    assert.equal(read.name, "Pentonville Road / Baron Street")
  })

  it("round-trips a hash after a reload (parse of a written hash)", () => {
    const hash = landingHashFromSelection(
      {
        kind: "station",
        id: BH_ID,
        name: "Blackhorse Road",
        lines: ["victoria"],
        stopIds: [BH_ID],
      },
      KX_ID
    )
    const again = selectionFromLandingHash(hash, stations, KX_ID)
    assert.equal(again?.id, BH_ID)
    assert.equal(landingHashFromSelection(again!, KX_ID), hash)
  })
})
