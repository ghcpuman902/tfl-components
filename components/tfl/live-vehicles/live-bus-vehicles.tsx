"use client"

import { SourceNotice } from "@/components/tfl/source-notice"
import { TflBusGeoMap } from "@/components/tfl/geography/tfl-bus-geo-map"
import { LiveVehicleChrome } from "@/components/tfl/live-vehicles/live-vehicle-chrome"
import { useLiveVehicleTracking } from "@/hooks/use-live-vehicle-tracking"
import { BODS_DESCRIPTOR } from "tfl-ts/providers"
import type { BusPositionSource } from "@/lib/tfl/bods-siri-vm"
import type { SourceNoticeAudience } from "@/lib/tfl/source-issue"
import type { LiveVehiclesSnapshot } from "@/lib/tfl/live-vehicles-payload"
import type { TargetRequestsPerMinute } from "@/lib/tfl/vehicle-poll-rate"
import { cn } from "@/lib/utils"

export type LiveBusVehiclesProps = {
  busRouteIds: readonly string[]
  targetRequestsPerMinute?: TargetRequestsPerMinute
  busPositionSource?: BusPositionSource
  initial?: LiveVehiclesSnapshot
  /**
   * Who reads the note shown when bus GPS is off. Docs demos are for
   * developers; pass `visitor` on public pages so no setup copy appears.
   */
  noticeAudience?: SourceNoticeAudience
  className?: string
}

export const LiveBusVehicles = ({
  busRouteIds,
  targetRequestsPerMinute = "max",
  busPositionSource = "auto",
  initial,
  noticeAudience = "developer",
  className,
}: LiveBusVehiclesProps) => {
  const tracking = useLiveVehicleTracking({
    busRouteIds,
    targetRequestsPerMinute,
    busPositionSource,
    initial,
  })

  // Say why positions come from countdowns instead of GPS, unless the
  // reader asked for countdowns. Wait until a site snapshot has said
  // whether GPS is configured, so the note neither flashes early nor
  // claims credentials are missing when that snapshot failed.
  const gpsOff =
    busPositionSource !== "dead-reckoning" &&
    tracking.bodsConfigKnown &&
    !tracking.bodsConfigured
  // Always mounted, so the status region exists before the snapshot says
  // whether GPS is configured. Empty, it takes no space. The key keeps it in
  // place when the loading layout turns into the map layout.
  const notice = (
    <SourceNotice
      key="source-notice"
      issues={
        gpsOff
          ? [
              {
                kind: "missing-credentials",
                providerId: BODS_DESCRIPTOR.id,
                name: "Bus GPS",
                credentials: BODS_DESCRIPTOR.credentials,
                affects: ["vehicle-positions"],
              },
            ]
          : []
      }
      audience={noticeAudience}
    />
  )

  if (busRouteIds.length === 0) {
    return (
      <p className="px-1 text-sm text-muted-foreground">
        Choose at least one route.
      </p>
    )
  }

  if (tracking.busGeometries.length === 0) {
    return (
      <div className={cn("space-y-2", className)}>
        <div
          className="h-[min(60vh,28rem)] animate-pulse rounded-lg bg-muted"
          aria-hidden
        />
        <LiveVehicleChrome
          source={tracking.source}
          fetchedAt={tracking.fetchedAt}
          loading={tracking.loading}
          error={tracking.error}
        />
        {notice}
      </div>
    )
  }

  return (
    <div className={cn("space-y-4", className)}>
      {tracking.busGeometries.map((geometry) => {
        const vehicles = tracking.bus.filter(
          (vehicle) => vehicle.lineId === geometry.routeId
        )
        const algorithm = tracking.algorithms.find(
          (item) => item.domain === "bus" && item.lineId === geometry.routeId
        )?.algorithm
        return (
          <section key={geometry.routeId} className="space-y-2">
            {tracking.busGeometries.length > 1 ? (
              <h2 className="px-1 text-sm font-medium text-foreground">
                Route {geometry.routeId}
              </h2>
            ) : null}
            <div className="h-[min(60vh,28rem)] overflow-hidden rounded-lg border border-border">
              <TflBusGeoMap
                data={geometry}
                vehicles={vehicles}
                coast
                showNavigation={false}
              />
            </div>
            <LiveVehicleChrome
              algorithm={algorithm}
              source={tracking.source}
              fetchedAt={tracking.fetchedAt}
              loading={tracking.loading}
              error={tracking.error}
            />
          </section>
        )
      })}
      {notice}
    </div>
  )
}
