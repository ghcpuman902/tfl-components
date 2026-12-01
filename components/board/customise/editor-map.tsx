"use client"

import { useState } from "react"
import { createPortal } from "react-dom"
import { ExplorerPointMapLazy } from "@/components/explorer/explorer-point-map-lazy"
import type { ExplorerPointMapLazyProps } from "@/components/explorer/explorer-point-map-lazy"
import { useEditorMapSlot } from "@/components/board/customise/editor-sheet"
import { cn } from "@/lib/utils"
import { tidyDisplayName } from "@/lib/tfl/display-name"

/**
 * In-page map for a Customise editor. Reuses the explorer / search
 * map, including dock pins and station-circle pier markers. The search
 * field stays above it and does not open this map as an overlay.
 */
export const CustomiseEditorMap = ({
  className,
  onViewChange,
  ...props
}: ExplorerPointMapLazyProps) => {
  // The camera's centre as "lat,lon", for tests; nothing is drawn from it.
  const [center, setCenter] = useState<string>()
  // In the two-column modal the map fills the left half at full height.
  const slot = useEditorMapSlot()
  const height = slot
    ? "h-full min-h-0"
    : "h-[40svh] min-h-[40svh] md:h-[min(52dvh,520px)] md:min-h-[min(52dvh,520px)]"
  const map = (
    <div
      data-customise-editor-map
      data-map-center={center}
      className={cn(
        slot ? "h-full" : "h-[40svh] md:h-[min(52dvh,520px)]",
        "w-full overflow-hidden rounded-none [&>div]:rounded-none"
      )}
    >
      <ExplorerPointMapLazy
        cooperativeGestures={false}
        followSelected={false}
        collapseAttribution
        pointLabel={(point) => tidyDisplayName(point.name)}
        className={cn(height, "w-full rounded-none", className)}
        onViewChange={(view) => {
          setCenter(`${view.center.lat.toFixed(5)},${view.center.lon.toFixed(5)}`)
          onViewChange?.(view)
        }}
        {...props}
      />
    </div>
  )
  return slot ? createPortal(map, slot) : map
}
