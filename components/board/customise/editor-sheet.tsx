"use client"

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { cn } from "@/lib/utils"

/**
 * On a wide screen, the right half of the editor modal (discovery): an
 * editor's map is portalled here so it fills the modal's height beside the
 * config column, with the search field floating over it.
 */
const MapSlotContext = createContext<HTMLElement | null>(null)
export const useEditorMapSlot = () => useContext(MapSlotContext)

/**
 * Discovery over the map on a wide screen: the search field pinned at the top
 * of the right column, results growing down under it (never over the config
 * column). Without the two-column modal it renders in place.
 */
export const EditorDiscovery = ({ children }: { children: ReactNode }) => {
  const slot = useEditorMapSlot()
  if (!slot) return <>{children}</>
  return createPortal(
    <div
      data-editor-discovery
      // Clear of the map's zoom buttons on the right.
      className="pointer-events-none absolute top-4 right-14 bottom-4 left-4 z-10 flex flex-col"
    >
      {/* The search's own root lays out as a column too, so its results list can scroll. */}
      <div className="pointer-events-auto flex max-h-[60%] min-h-0 flex-col border border-border bg-background [&>div]:flex [&>div]:min-h-0 [&>div]:flex-col">
        {children}
      </div>
    </div>,
    slot
  )
}

const useMediaQuery = (query: string) =>
  useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query)
      list.addEventListener("change", onChange)
      return () => list.removeEventListener("change", onChange)
    },
    () => window.matchMedia(query).matches,
    () => false
  )

/** The modal from md up; a bottom sheet below. */
const DESKTOP_QUERY = "(min-width: 48rem)"
/** Two columns from this viewport width up (the modal is then 960 px or more wide). */
const TWO_COLUMN_QUERY = "(min-width: 64rem)"

/** Close on browser Back while open: one history entry per opening. */
const useBackCloses = (open: boolean, onClose: () => void) => {
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })
  useEffect(() => {
    if (!open) return
    window.history.pushState({ customiseSheet: true }, "")
    let popped = false
    const onPop = () => {
      popped = true
      closeRef.current()
    }
    window.addEventListener("popstate", onPop)
    return () => {
      window.removeEventListener("popstate", onPop)
      if (!popped && window.history.state?.customiseSheet) window.history.back()
    }
  }, [open])
}

/**
 * A part's editor over the page. Changes apply as they are made, so every way
 * out keeps them: Done, Esc, Back, a click or tap outside, or a swipe down.
 * From md up it is a centred modal with a very light scrim and no blur; from
 * 1024 px it splits in two: config on the left (it stays put while you
 * search), discovery on the right (the map at full height, search over it).
 * On a phone it is the bottom sheet.
 */
export const EditorSheet = ({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}) => {
  const desktop = useMediaQuery(DESKTOP_QUERY)
  const wide = useMediaQuery(TWO_COLUMN_QUERY)
  const [mapSlot, setMapSlot] = useState<HTMLElement | null>(null)
  useBackCloses(open, onClose)
  useEffect(() => {
    if (!open || !desktop) return
    // A field that handles Esc itself (clearing its text) marks it handled.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, desktop, onClose])

  if (desktop) {
    if (!open) return null
    return (
      <div
        data-editor-modal-backdrop
        className="fixed inset-0 z-50 flex items-start justify-center bg-[oklch(0_0_0/0.06)] px-8 pt-[calc(var(--site-header-height)+1.5rem)] pb-6 dark:bg-[oklch(1_0_0/0.04)]"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose()
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          data-editor-sheet="modal"
          data-editor-columns={wide ? "2" : "1"}
          className={cn(
            "flex max-h-full w-full overflow-hidden rounded-2xl border border-border bg-background shadow-xl",
            wide
              ? "h-[min(56rem,100%)] max-w-[min(1200px,100%)] flex-row"
              : "max-w-[min(880px,100%)] flex-col"
          )}
        >
          <MapSlotContext.Provider value={wide ? mapSlot : null}>
            <div
              data-editor-config
              className={cn(
                "min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-6",
                wide && "h-full"
              )}
            >
              {children}
            </div>
          </MapSlotContext.Provider>
          {wide ? (
            <div
              ref={setMapSlot}
              data-editor-map-slot
              className="relative h-full w-1/2 shrink-0 border-l border-border"
            />
          ) : null}
        </div>
      </div>
    )
  }
  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      showSwipeHandle
    >
      <DrawerContent
        data-editor-sheet="drawer"
        // The same light scrim as the modal, unblurred.
        overlayClassName="bg-[oklch(0_0_0/0.06)] supports-backdrop-filter:backdrop-blur-none"
        className="[--drawer-height:88svh]"
      >
        <DrawerTitle className="sr-only">{title}</DrawerTitle>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  )
}
