"use client"

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"
import { SearchIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { cn } from "@/lib/utils"

/**
 * On a wide screen, the right half of the editor modal (discovery): an
 * editor's map is portalled here so it fills the modal's height beside the
 * config column, with the search field floating over it.
 */
const MapSlotContext = createContext<HTMLElement | null>(null)
export const useEditorMapSlot = () => useContext(MapSlotContext)

/** The results panel's cap, as a share of the map column's height; it scrolls past that. */
export const RESULTS_PANEL_SHARE = 0.5
/** The panel's inset from the top of the map column (top-4). */
const PANEL_INSET_PX = 16

/**
 * Discovery over the map on a wide screen: the search field pinned at the top
 * of the right column, results growing down under it (never over the config
 * column). Without the two-column modal it renders in place. The zoom
 * buttons sit at the map's bottom right, so the field runs the full width.
 */
export const EditorDiscovery = ({ children }: { children: ReactNode }) => {
  const slot = useEditorMapSlot()
  if (!slot) return <>{children}</>
  return createPortal(
    <div
      data-editor-discovery
      className="pointer-events-none absolute top-4 right-4 bottom-4 left-[calc(1rem-1px)] z-10 flex flex-col"
    >
      {/* The search's own root lays out as a column too, so its results list can scroll.
          With the nearby list under it, the field's root never shrinks: only the list does. */}
      <div
        data-editor-discovery-panel
        className="pointer-events-auto flex max-h-[50%] min-h-0 flex-col border border-border bg-background [&>div]:flex [&>div]:min-h-0 [&>div]:flex-col [&>div:first-child:not(:only-child)]:shrink-0"
      >
        {children}
      </div>
    </div>,
    slot
  )
}

/**
 * Fit padding for results on the wide map: the top clears the results panel
 * as it is drawn (never more than its cap), so the results are framed and
 * centred in the part of the map left showing. One object per panel height,
 * so a re-render (a hover) never asks the camera to move again.
 */
export const useDiscoveryFitPadding = (
  on: boolean,
  /** Not typing: still pad for a full panel (a mode whose rest list fills it), so the opening fit never shifts. */
  atRest = false
) => {
  const slot = useEditorMapSlot()
  const [panel, setPanel] = useState(0)
  useEffect(() => {
    const node = on
      ? slot?.querySelector<HTMLElement>("[data-editor-discovery-panel]")
      : null
    if (!node) return
    // Fires once on observe, then on every resize; 8 px steps so a growing list settles.
    const observer = new ResizeObserver(() =>
      setPanel(Math.round(node.getBoundingClientRect().height / 8) * 8)
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [slot, on])
  const cap = (slot?.clientHeight ?? 0) * RESULTS_PANEL_SHARE
  const top =
    Math.round(on ? Math.min(panel || cap, cap) : cap) + PANEL_INSET_PX + 24
  return useMemo(
    () =>
      slot && (on || atRest)
        ? { top, right: 32, bottom: 32, left: 32 }
        : undefined,
    [slot, on, atRest, top]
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

/** True inside the phone's mode-config sheet (sheet 2). */
const PhoneSheetContext = createContext(false)
export const useInPhoneEditorSheet = () => useContext(PhoneSheetContext)

/**
 * A tap outside or Esc closes only the top sheet: a sheet with another open
 * over it ignores the close (one level per gesture, like Back and swipe).
 */
const useTopSheetClose = (onClose: () => void) => {
  const [popup, setPopup] = useState<HTMLDivElement | null>(null)
  const onOpenChange = (next: boolean) => {
    if (next || popup?.hasAttribute("data-nested-drawer-open")) return
    onClose()
  }
  return { setPopup, onOpenChange }
}

/** The same light scrim as the modal, unblurred. */
const SHEET_OVERLAY =
  "bg-[oklch(0_0_0/0.06)] supports-backdrop-filter:backdrop-blur-none"

export const SheetHeader = ({ children, className, ...props }: { children: ReactNode; className?: string } & React.ComponentProps<"div">) => (
  <div className={cn("flex min-h-12 shrink-0 items-center justify-between border-b border-border", className)} {...props}>{children}</div>
)

export const SheetDone = ({ onClick }: { onClick: () => void }) => (
  <button type="button" className="min-h-11 px-2 text-sm font-medium" onClick={onClick}>Done</button>
)

/**
 * Phone sheet 3, "Add stops": nested over the mode config, laid out like the
 * landing page's open search (field at the top, then the map, then the list,
 * which is the sheet's one scroller). A compact bar at the foot counts the
 * whole selection and opens it to inspect and deselect. Back and swipe-down
 * close only this sheet and return to the same collection.
 */
export const AddStopsSheet = ({
  label,
  summary,
  children,
}: {
  label: string
  summary: { count: number; noun: string; items: ReactNode }
  children: ReactNode
}) => {
  const [open, setOpen] = useState(false)
  const [inspect, setInspect] = useState(false)
  useBackCloses(open, () => setOpen(false))
  const { setPopup, onOpenChange: closeTop } = useTopSheetClose(() =>
    setOpen(false)
  )
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="min-h-11 w-full"
        onClick={() => {
          setInspect(false)
          setOpen(true)
        }}
      >
        <SearchIcon className="size-4" aria-hidden />
        {label}
      </Button>
      <Drawer open={open} onOpenChange={closeTop} showSwipeHandle>
        <DrawerContent
          ref={setPopup}
          data-editor-sheet="add"
          overlayClassName={SHEET_OVERLAY}
          className="[--drawer-height:88svh]"
        >
          <DrawerTitle className="sr-only">{label}</DrawerTitle>
          <SheetHeader className="px-4" data-add-sheet-header>
            <h2 className="flex items-center text-base font-medium outline-none">{label}</h2>
            <SheetDone onClick={() => setOpen(false)} />
          </SheetHeader>
          {/* The search's own root lays out as a column, so only its list scrolls. */}
          <div className="flex min-h-0 flex-1 flex-col [&>div:first-child]:flex [&>div:first-child]:min-h-0 [&>div:first-child]:flex-col">
            {inspect ? (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
                {summary.items}
              </div>
            ) : (
              children
            )}
          </div>
          <div
            data-selection-summary
            className="flex shrink-0 items-center justify-between gap-3 border-t border-border px-4 py-2"
          >
            <button
              type="button"
              aria-expanded={inspect}
              className="min-h-11 border-0 bg-transparent p-0 text-left text-sm underline underline-offset-4"
              onClick={() => setInspect((shown) => !shown)}
            >
              {summary.count} {summary.noun} chosen
            </button>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  )
}

/** The modal from md up; a bottom sheet below. */
const DESKTOP_QUERY = "(min-width: 48rem)"
/** Two columns from this viewport width up (the modal is then 960 px or more wide). */
const TWO_COLUMN_QUERY = "(min-width: 64rem)"

/** How many sheets are open, so each history entry knows its level. */
let openSheets = 0

/**
 * Close on browser Back while open: one history entry per opening. Entries
 * carry their level, so Back (or a nested sheet giving its entry back) closes
 * only the sheet whose entry was left.
 */
const useBackCloses = (open: boolean, onClose: () => void) => {
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })
  useEffect(() => {
    if (!open) return
    const level = ++openSheets
    window.history.pushState({ customiseSheet: level }, "")
    let popped = false
    const onPop = (event: PopStateEvent) => {
      const now = event.state?.customiseSheet
      if (typeof now === "number" && now >= level) return
      popped = true
      closeRef.current()
    }
    window.addEventListener("popstate", onPop)
    return () => {
      window.removeEventListener("popstate", onPop)
      openSheets = level - 1
      if (!popped && window.history.state?.customiseSheet === level)
        window.history.back()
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
  const { setPopup, onOpenChange: closeTop } = useTopSheetClose(onClose)
  useEffect(() => {
    if (!open || !desktop) return
    // A field that handles Esc itself (clearing its text) marks it handled.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, desktop, onClose])

  // The page behind the modal is inert while it is open: no tab stop or click lands behind the scrim.
  const [backdrop, setBackdrop] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!open || !desktop || !backdrop) return
    const made: Element[] = []
    for (
      let node: Element = backdrop;
      node.parentElement;
      node = node.parentElement
    ) {
      for (const sibling of node.parentElement.children) {
        if (sibling === node || sibling.hasAttribute("inert")) continue
        if (sibling.tagName === "SCRIPT" || sibling.tagName === "STYLE")
          continue
        sibling.setAttribute("inert", "")
        made.push(sibling)
      }
      if (node.parentElement === document.body) break
    }
    return () => {
      for (const sibling of made) sibling.removeAttribute("inert")
    }
  }, [open, desktop, backdrop])

  if (desktop) {
    if (!open) return null
    return (
      <div
        ref={setBackdrop}
        data-editor-modal-backdrop
        className="fixed inset-0 z-50 flex items-start justify-center bg-[oklch(0_0_0/0.06)] px-8 pt-[calc(var(--site-header-height)+1.5rem)] pb-6 dark:bg-[oklch(1_0_0/0.04)]"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose()
        }}
      >
        {/* The scrim is light, so the part list behind showed in the margin under the
            modal. Below the site header the page is covered in the scrim's own tone
            (fallback: the plain background where color-mix is missing). */}
        <div
          aria-hidden
          data-editor-modal-cover
          className="pointer-events-none absolute inset-x-0 top-(--site-header-height) bottom-0 -z-10 bg-background supports-[color:color-mix(in_oklch,red,blue)]:bg-[color-mix(in_oklch,var(--background),oklch(0_0_0)_6%)] dark:supports-[color:color-mix(in_oklch,red,blue)]:bg-[color-mix(in_oklch,var(--background),oklch(1_0_0)_4%)]"
        />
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
    <Drawer open={open} onOpenChange={closeTop} showSwipeHandle>
      <DrawerContent
        ref={setPopup}
        data-editor-sheet="drawer"
        // The same light scrim as the modal, unblurred.
        overlayClassName={SHEET_OVERLAY}
        className="[--drawer-height:88svh]"
      >
        <DrawerTitle className="sr-only">{title}</DrawerTitle>
        <PhoneSheetContext.Provider value>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
            {children}
          </div>
        </PhoneSheetContext.Provider>
      </DrawerContent>
    </Drawer>
  )
}

/** True inside the phone's overview sheet (sheet 1). */
const OverviewSheetContext = createContext(false)
export const useInPhoneOverviewSheet = () => useContext(OverviewSheetContext)

/**
 * Phone sheet 1, the Customise overview, over the Board. The editor sheets
 * nest inside it. From 768 px up the overview stays on the page as before.
 */
export const OverviewSheet = ({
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
  useBackCloses(open && !desktop, onClose)
  const { setPopup, onOpenChange: closeTop } = useTopSheetClose(onClose)
  if (desktop) return open ? <div className="pt-1">{children}</div> : null
  return (
    <Drawer open={open} onOpenChange={closeTop} showSwipeHandle>
      <DrawerContent
        ref={setPopup}
        data-customise-sheet="overview"
        overlayClassName={SHEET_OVERLAY}
        className="[--drawer-height:92svh]"
      >
        <DrawerTitle className="sr-only">{title}</DrawerTitle>
        <OverviewSheetContext.Provider value>
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        </OverviewSheetContext.Provider>
      </DrawerContent>
    </Drawer>
  )
}
