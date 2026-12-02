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
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { cn } from "@/lib/utils"

/**
 * On a wide screen, the left half of the editor modal: an editor's map is
 * portalled here so it fills the modal's height beside the list.
 */
const MapSlotContext = createContext<HTMLElement | null>(null)
export const useEditorMapSlot = () => useContext(MapSlotContext)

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
 * 1024 px it splits in two, the map on the left at full height. On a phone it
 * is the bottom sheet.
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
          {wide ? (
            <div
              ref={setMapSlot}
              data-editor-map-slot
              className="relative h-full w-1/2 shrink-0 border-r border-border"
            />
          ) : null}
          <MapSlotContext.Provider value={wide ? mapSlot : null}>
            <div
              className={cn(
                "min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-6",
                wide && "h-full"
              )}
            >
              {children}
            </div>
          </MapSlotContext.Provider>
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
