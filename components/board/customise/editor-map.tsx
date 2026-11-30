"use client"

import { ExplorerPointMapLazy } from "@/components/explorer/explorer-point-map-lazy"
import type { ExplorerPointMapLazyProps } from "@/components/explorer/explorer-point-map-lazy"
import { cn } from "@/lib/utils"

/**
 * Square in-page map for a Customise editor. Reuses the explorer / search
 * map, including dock pins and station-circle pier markers. The search
 * field stays above it and does not open this map as an overlay.
 */
export const CustomiseEditorMap = ({
  className,
  ...props
}: ExplorerPointMapLazyProps) => (
  <div
    data-customise-editor-map
    className="h-72 w-full overflow-hidden rounded-none [&>div]:rounded-none"
  >
    <ExplorerPointMapLazy
      cooperativeGestures={false}
      followSelected={false}
      collapseAttribution
      className={cn("h-72 min-h-72 w-full rounded-none", className)}
      {...props}
    />
  </div>
)
