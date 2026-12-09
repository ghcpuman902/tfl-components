import { ICON_STROKE_BOLD } from "@/lib/icon-stroke"
import { CheckIcon, PlusIcon } from "lucide-react"
import { cn } from "@/lib/utils"

/** Row end: a round tick when chosen, a round + when not. The whole row is the button. */
export const ChosenMark = ({
  chosen,
  className,
}: {
  chosen: boolean
  className?: string
}) =>
  chosen ? (
    // A tick inside a filled circle, so chosen reads as ticked in light and dark.
    // Round like the + beside it (Mangle, 2 Dec); the Remove card stays square.
    <span
      aria-hidden
      data-chosen-mark
      className={cn(
        "mt-1 inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-foreground bg-foreground text-background",
        className
      )}
    >
      <CheckIcon className="size-3.5" strokeWidth={ICON_STROKE_BOLD} />
    </span>
  ) : (
    <span
      aria-hidden
      data-add-mark
      className={cn(
        "mt-1 inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-foreground",
        className
      )}
    >
      <PlusIcon className="size-3.5" strokeWidth={2.5} />
    </span>
  )
