"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { ChevronLeftIcon } from "lucide-react"
import { SheetDone, SheetHeader, useInPhoneOverviewSheet } from "@/components/board/customise/editor-sheet"
import { SQUARE_BUTTON } from "@/components/board/customise/parts"
import type { CustomiseController } from "@/components/board/customise/types"
import { CUSTOMISE_PANEL_LABEL } from "@/lib/tfl/board-customise"
import { cn } from "@/lib/utils"
import { SITE_URL } from "@/lib/site"

const withEmbed = (href: string) => {
  const url = new URL(href, SITE_URL)
  url.searchParams.set("embed", "1")
  return `${url.pathname}${url.search}${url.hash}`
}

/**
 * Q7: on a phone the variant is a full page (100svh) with Done and a sticky
 * footer: Preview (a fixed 30svh board over the list, so nothing moves) and
 * Open Board. From md up it sits in the builder's left column next to the
 * live preview, so the footer is not needed. A part's editor (R) is a page
 * of its own: a back chevron in the header, no footer, and back returns to
 * where the list was scrolled.
 */
export const CustomiseShell = ({
  api,
  label,
  onOpenBoard,
  onDone,
  children,
}: {
  api: CustomiseController
  label: string
  onOpenBoard: () => void
  /**
   * Inside the editor sheet: Done closes the sheet, there is no back chevron,
   * and the shell is not a page of its own (no fixed frame, no preview bar).
   */
  onDone?: () => void
  children: ReactNode
}) => {
  const inSheet = onDone !== undefined
  // Phone sheet 1: the drawer is the frame, so no fixed page of its own.
  const inOverviewSheet = useInPhoneOverviewSheet() && !inSheet
  const [preview, setPreview] = useState(false)
  const heading = useRef<HTMLHeadingElement | null>(null)
  const scroller = useRef<HTMLDivElement | null>(null)
  const listScroll = useRef(0)
  const editing = api.editing
  const shownPage = useRef<typeof editing | undefined>(undefined)
  useEffect(() => {
    const first = shownPage.current === undefined
    if (shownPage.current === editing) return
    shownPage.current = editing
    if (!first && scroller.current) {
      scroller.current.scrollTop = editing ? 0 : listScroll.current
    }
    if (!first || window.matchMedia("(max-width: 47.999rem)").matches)
      heading.current?.focus({ preventScroll: true })
  }, [editing])
  const back = onDone
    ? undefined
    : api.busAdding
    ? () => api.setBusAdding(false)
    : editing
      ? () => api.openEditor(null)
      : undefined
  return (
    <section
      aria-labelledby="customise-title"
      data-customise={api.variant}
      className={cn(
        inSheet
          ? "flex flex-col"
          : inOverviewSheet
            ? "flex min-h-0 flex-1 flex-col"
            : "fixed inset-0 z-50 flex h-[100svh] flex-col bg-background",
        !inSheet && !inOverviewSheet && "md:static md:z-auto md:h-auto md:bg-transparent"
      )}
    >
      <SheetHeader className={cn(inSheet
            ? // Pinned while the modal's right column scrolls; not on a phone.
              "in-data-editor-columns:sticky in-data-editor-columns:top-0 in-data-editor-columns:z-10 in-data-editor-columns:bg-background"
            : "px-4 md:px-0")}>
        <h2
          id="customise-title"
          ref={heading}
          tabIndex={-1}
          className="flex items-center text-base font-medium outline-none"
        >
          {back ? (
            <button
              type="button"
              aria-label="Back to Customise"
              // A 20 px glyph where the mockup has it; the target runs to 44 px.
              className="relative -ml-2 mr-1 inline-flex h-11 w-5 items-center justify-center outline-none after:absolute after:inset-y-0 after:-right-3 after:-left-3 focus-visible:ring-3 focus-visible:ring-ring/50"
              onClick={back}
            >
              <ChevronLeftIcon className="size-5" aria-hidden />
            </button>
          ) : null}
          {editing ? CUSTOMISE_PANEL_LABEL[editing] : label}
        </h2>
        <SheetDone onClick={onDone ?? api.done} />
      </SheetHeader>
      <div
        ref={scroller}
        onScroll={(event) => {
          if (!editing) listScroll.current = event.currentTarget.scrollTop
        }}
        className={cn(
          "min-h-0 flex-1 overflow-y-auto overscroll-contain py-4 md:overflow-visible",
          // In a sheet the scroller is as wide as its content, so it would
          // clip Line status focus rings at the sides; -mx-1 px-1 gives them
          // room without moving or resizing anything.
          inSheet ? (editing === "status" ? "-mx-1 px-1" : "px-0") : "px-4 md:px-0"
        )}
      >
        <div className={cn("mx-auto space-y-5", inSheet ? "max-w-none" : "max-w-md")}>{children}</div>
      </div>
      {editing || inSheet ? null : (
        <div className="relative shrink-0 border-t border-border md:hidden">
          {preview ? (
            <div className="absolute inset-x-0 bottom-full h-[30svh] border-t border-border bg-background">
              <iframe
                title="Board preview (small)"
                src={withEmbed(api.href)}
                className="size-full border-0"
              />
            </div>
          ) : null}
          <div className="grid grid-cols-2">
            <button
              type="button"
              aria-pressed={preview}
              className={cn(SQUARE_BUTTON, "min-h-12 border-0 border-r")}
              onClick={() => setPreview((value) => !value)}
            >
              {preview ? "Hide preview" : "Preview"}
            </button>
            <a
              href={api.href}
              className="inline-flex min-h-12 items-center justify-center bg-foreground text-sm font-medium text-background"
              onClick={onOpenBoard}
            >
              Open Board
            </a>
          </div>
        </div>
      )}
    </section>
  )
}
