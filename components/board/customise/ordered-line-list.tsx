"use client"

import { useRef, type ReactNode } from "react"
import { EllipsisIcon, PlusIcon, XIcon } from "lucide-react"
import {
  DragGrip,
  PRESS_SURFACE,
  WHOLE_ROW_SURFACE,
  useDragOrder,
} from "@/components/board/customise/drag-order"
import {
  ICON_BUTTON,
  SectionHeading,
  lineName,
} from "@/components/board/customise/parts"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { MoveItems } from "@/components/board/customise/move-items"
import { LineBadge } from "@/components/tfl/brand/line-badge"
import { cn } from "@/lib/utils"

/** What a row shows: its name (for labels) and its body. */
export type OrderedItem = { name: string; body: ReactNode }

/** Drag a row here to hide it; hidden rows come back with +. */
export type HiddenZone = {
  hint: string
  ids: readonly string[]
  canHide: (id: string) => boolean
  onHide: (id: string) => void
  onShow: (id: string) => void
}

const lineItem = (id: string): OrderedItem => ({
  name: lineName(id),
  body: <LineBadge lineId={id} name={lineName(id)} />,
})

/** `remove`: a destructive "Remove" after a separator (same pattern as PanelMenu's "Take off the board"). */
export type MenuRemove = { onRemove: () => void; disabled?: boolean }

export const MoveButtons = ({ name, remove, ...move }: { name: string; index: number; count: number; onPlace: (index: number) => void; remove?: MenuRemove }) => (
  <DropdownMenu>
    <Tooltip>
      <TooltipTrigger render={<DropdownMenuTrigger aria-label={`${name} options`} className={ICON_BUTTON} />}><EllipsisIcon className="size-5" aria-hidden /></TooltipTrigger>
      <TooltipContent positionerClassName="pointer-events-none" className="pointer-events-none">{name} options</TooltipContent>
    </Tooltip>
    <DropdownMenuContent align="end" className="w-48">
      <MoveItems {...move} />
      {remove ? <><DropdownMenuSeparator /><DropdownMenuItem className="min-h-11 cursor-pointer data-highlighted:bg-accent" variant="destructive" disabled={remove.disabled} onClick={remove.onRemove}>Remove</DropdownMenuItem></> : null}
    </DropdownMenuContent>
  </DropdownMenu>
)

/**
 * Vertical priority list. Drag the row anywhere or its grip (on touch, hold a row then drag),
 * or use ⤒ to move a line to the top, or arrow keys on the grip. ✕ takes a
 * line out. With `hidden`, a row can also be dragged into a Hidden zone
 * below the list; `flush` drops the touch inset so rows start at the edge.
 */
export const OrderedLineList = ({
  label,
  ids,
  onPlace,
  onTop,
  onRemove,
  menuRemove,
  item = lineItem,
  hidden,
  footer,
  flush = false,
  align = "center",
  rowClassName,
  rowAtStation,
}: {
  label: string
  ids: readonly string[]
  onPlace: (lineId: string, index: number) => void
  onTop?: (lineId: string) => void
  onRemove?: (lineId: string) => void
  /** "Remove" in each row's ⋯ menu (no ✕); `canRemove` false disables it. */
  menuRemove?: { onRemove: (lineId: string) => void; canRemove?: (lineId: string) => boolean }
  item?:(id: string) => OrderedItem
  hidden?: HiddenZone
  /** Between the list and the Hidden zone. */
  footer?: ReactNode
  flush?: boolean
  /** `top`: rows whose body can wrap keep every part on the first line, with a tighter left side. */
  align?: "center" | "top"
  rowClassName?: (id: string) => string | undefined
  rowAtStation?: (id: string) => boolean
}) => {
  const top = align === "top"
  const zoneRef = useRef<HTMLDivElement | null>(null)
  const { listRef, row, press, grip, rowMotion, dropping } =
    useDragOrder<HTMLOListElement>({
      ids,
      onPlace,
      wholeRow: true,
      dropZone: hidden
        ? { ref: zoneRef, canDrop: hidden.canHide, onDrop: hidden.onHide }
        : undefined,
    })

  return (
    <>
      <ol
        ref={listRef}
        role="list"
        aria-label={label}
        className="relative border-y border-border"
      >
        {ids.map((id, index) => {
          const { name, body } = item(id)
          const motion = rowMotion(id)
          return (
            <li
              key={id}
              data-search-id={id}
              data-at-station={rowAtStation?.(id) || undefined}
              ref={row(id)}
              {...press(id)}
              className={cn(
                "flex min-h-11 gap-1 border-b border-border last:border-b-0",
                top ? "items-start" : "items-center",
                PRESS_SURFACE,
                ids.length > 1 && WHOLE_ROW_SURFACE,
                motion.className,
                rowClassName?.(id)
              )}
              style={motion.style}
            >
              <DragGrip
                name={name}
                {...grip(id)}
                className={cn(
                  flush && "pointer-coarse:w-0",
                  top && "items-start [&>button]:h-11",
                  // On touch the focused grip sits over the row number:
                  // ring only, no fill, so the number stays readable.
                  "pointer-coarse:[&>button]:bg-transparent"
                )}
              />
              {/* Always two digits wide, so names never move when the count passes 9. */}
              <span
                data-row-number
                className={cn(
                  "w-[2ch] shrink-0 text-right text-sm text-muted-foreground tabular-nums",
                  top && "pt-3 leading-5"
                )}
              >
                {index + 1}
              </span>
              <span
                className={cn(
                  "flex min-w-0 flex-1 gap-2",
                  top ? "items-start py-2.5 pl-1" : "items-center px-1"
                )}
              >
                {body}
              </span>
              <MoveButtons name={name} index={index} count={ids.length} onPlace={(next) => next === 0 && onTop ? onTop(id) : onPlace(id, next)}
                remove={menuRemove ? { onRemove: () => menuRemove.onRemove(id), disabled: menuRemove.canRemove ? !menuRemove.canRemove(id) : false } : undefined}
              />
              {onRemove ? (
                <Tooltip>
                <TooltipTrigger render={<button
                  type="button"
                  aria-label={`Take ${name} out`}
                  className={ICON_BUTTON}
                  onClick={() => onRemove(id)}
                />}><XIcon className="size-5" aria-hidden /></TooltipTrigger>
                <TooltipContent positionerClassName="pointer-events-none" className="pointer-events-none">Take {name} out</TooltipContent>
                </Tooltip>
              ) : null}
            </li>
          )
        })}
      </ol>
      {footer}
      {hidden ? (
        // The drop zone sits tight under its own list (8 px), so it reads as this list's;
        // the space before the next section is the section's own.
        <div className="pt-2">
          <div
            ref={zoneRef}
            data-hide-zone
            className={cn(
              "border-y border-dashed border-foreground/40 px-3 py-2 text-sm text-muted-foreground",
              dropping && "bg-muted text-foreground"
            )}
          >
            {hidden.hint}
          </div>
          {hidden.ids.length > 0 ? (
            <div className="space-y-1 pt-2">
              <SectionHeading>Hidden</SectionHeading>
              <ul aria-label="Hidden" className="border-y border-border">
                {hidden.ids.map((id) => {
                  const { name, body } = item(id)
                  return (
                    <li
                      key={id}
                      className={cn(
                        "flex min-h-11 gap-1 border-b border-border last:border-b-0",
                        top ? "items-start" : "items-center"
                      )}
                    >
                      <span
                        className={cn(
                          "flex min-w-0 flex-1 gap-2 opacity-60",
                          top ? "items-start py-2.5" : "items-center"
                        )}
                      >
                        {body}
                      </span>
                      <button
                        type="button"
                        aria-label={`Show ${name} again`}
                        className={ICON_BUTTON}
                        onClick={() => hidden.onShow(id)}
                      >
                        <PlusIcon className="size-5" aria-hidden />
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  )
}
