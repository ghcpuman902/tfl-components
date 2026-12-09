import { BodsProvider, parseBodsXml } from "tfl-ts/providers/bods"
import type { VehicleFix } from "tfl-ts/providers"
import type { BusRouteGeometry } from "@/lib/tfl/bus-geography-types"
import type { VehiclePosition } from "@/lib/tfl/map-vehicles"

/** TfL’s National Operator Code on BODS. */
export const TFLO_OPERATOR_REF = "TFLO"

export const BODS_DATAFEED_URL =
  "https://data.bus-data.dft.gov.uk/api/v1/datafeed/"

/** Drop GPS older than this — BODS keeps stale VehicleActivity rows. */
export const BODS_STALE_MS = 120_000

const BBOX_PAD_DEG = 0.01

export type BodsVehicleActivity = {
  vehicleRef: string
  lineRef: string
  publishedLineName: string
  destinationName: string
  recordedAtTime: string
  latitude: number
  longitude: number
  bearing?: number
}

export type BusPositionSource = "auto" | "gps" | "dead-reckoning"

export type BodsBoundingBox = readonly [number, number, number, number]

export const isBodsConfigured = (): boolean =>
  Boolean(process.env.BODS_API_KEY?.trim())

export const resolveBusPositionSource = (
  requested: BusPositionSource,
  bodsConfigured: boolean
): "gps" | "dead-reckoning" => {
  if (requested === "dead-reckoning") return "dead-reckoning"
  if (requested === "gps") return bodsConfigured ? "gps" : "dead-reckoning"
  return bodsConfigured ? "gps" : "dead-reckoning"
}

export const matchBodsLine = (
  activity: BodsVehicleActivity,
  routeId: string
): boolean => {
  const want = routeId.trim().toLowerCase()
  if (!want) return false
  return (
    activity.publishedLineName.trim().toLowerCase() === want ||
    activity.lineRef.trim().toLowerCase() === want
  )
}

export const boundingBoxFromGeometries = (
  geometries: readonly BusRouteGeometry[],
  padDeg = BBOX_PAD_DEG
): BodsBoundingBox | null => {
  let minLon = Infinity
  let minLat = Infinity
  let maxLon = -Infinity
  let maxLat = -Infinity
  const consider = (lon: number | undefined, lat: number | undefined) => {
    if (lon === undefined || lat === undefined) return
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return
    minLon = Math.min(minLon, lon)
    minLat = Math.min(minLat, lat)
    maxLon = Math.max(maxLon, lon)
    maxLat = Math.max(maxLat, lat)
  }
  for (const geometry of geometries) {
    for (const stop of geometry.stops) consider(stop.lon, stop.lat)
    for (const segment of geometry.segments) {
      for (const coord of segment.line.coordinates) {
        consider(coord[0], coord[1])
      }
    }
  }
  if (!Number.isFinite(minLon)) return null
  return [minLon - padDeg, minLat - padDeg, maxLon + padDeg, maxLat + padDeg]
}

export const buildBodsDatafeedUrl = ({
  apiKey,
  boundingBox,
  operatorRef = TFLO_OPERATOR_REF,
}: {
  apiKey: string
  boundingBox?: BodsBoundingBox
  operatorRef?: string
}): URL => {
  const url = new URL(BODS_DATAFEED_URL)
  url.searchParams.set("api_key", apiKey)
  if (operatorRef) url.searchParams.set("operatorRef", operatorRef)
  if (boundingBox) {
    url.searchParams.set(
      "boundingBox",
      boundingBox.map((value) => value.toFixed(6)).join(",")
    )
  }
  return url
}

export const bodsActivitiesToVehicles = (
  activities: readonly BodsVehicleActivity[],
  routeIds: readonly string[],
  asOf: number
): VehiclePosition[] => {
  const routes = routeIds.map((id) => id.trim()).filter(Boolean)
  const out: VehiclePosition[] = []
  for (const activity of activities) {
    const recorded = Date.parse(activity.recordedAtTime)
    if (Number.isFinite(recorded) && asOf - recorded > BODS_STALE_MS) continue
    const lineId = routes.find((id) => matchBodsLine(activity, id))
    if (!lineId) continue
    out.push({
      vehicleId: activity.vehicleRef,
      lineId,
      lat: activity.latitude,
      lon: activity.longitude,
      bearingDeg: activity.bearing ?? 0,
      destinationName: activity.destinationName,
      timeToNextStationSec: 0,
      asOf: Number.isFinite(recorded) ? recorded : asOf,
    })
  }
  return out
}

const toActivity = (fix: VehicleFix): BodsVehicleActivity => ({
  vehicleRef: fix.vehicleId,
  lineRef: fix.lineId,
  publishedLineName: fix.lineId,
  destinationName: fix.destinationName ?? "",
  recordedAtTime: new Date(fix.recordedAt).toISOString(),
  latitude: fix.lat,
  longitude: fix.lon,
  bearing: fix.bearingDeg,
})

/**
 * Parse a SIRI-VM document. Accepts the usual BODS wrapping
 * (`Siri > ServiceDelivery > VehicleMonitoringDelivery > VehicleActivity`).
 */
export const parseSiriVm = (xml: string): BodsVehicleActivity[] =>
  parseBodsXml(xml).map(toActivity)

const providers = new Map<string, Map<string, BodsProvider>>()

const getProvider = (key: string, operatorRef: string): BodsProvider => {
  let byOperator = providers.get(key)
  if (!byOperator) {
    byOperator = new Map()
    providers.set(key, byOperator)
  }
  let provider = byOperator.get(operatorRef)
  if (!provider) {
    provider = new BodsProvider({
      apiKey: key,
      staleAfterMs: Number.POSITIVE_INFINITY,
      fetch: (input, init) => {
        const url = new URL(input.toString())
        if (operatorRef) url.searchParams.set("operatorRef", operatorRef)
        else url.searchParams.delete("operatorRef")
        return fetch(url, { ...init, cache: "no-store" })
      },
    })
    byOperator.set(operatorRef, provider)
  }
  return provider
}

export const fetchBodsVehicleActivities = async ({
  apiKey = process.env.BODS_API_KEY ?? "",
  boundingBox,
  operatorRef = TFLO_OPERATOR_REF,
}: {
  apiKey?: string
  boundingBox?: BodsBoundingBox
  operatorRef?: string
} = {}): Promise<BodsVehicleActivity[]> => {
  const key = apiKey.trim()
  if (!key) {
    throw new Error("Missing BODS_API_KEY.")
  }
  const result = await getProvider(key, operatorRef).vehiclePositions({
    mode: "bus",
    boundingBox: boundingBox ? [...boundingBox] : undefined,
  })
  if (!result.ok) throw new Error(`BODS datafeed failed (${result.issue.kind}).`)
  return result.data.map(toActivity)
}
