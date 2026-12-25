import { Fragment } from "react"
import { ArrowRightIcon, InfoIcon } from "lucide-react"
import {
  buildSourceNoticeLines,
  type SourceNoticeLink,
} from "@/lib/tfl/source-notice"
import type { SourceNoticeAudience } from "@/lib/tfl/source-issue"
import { cn } from "@/lib/utils"

export type SourceNoticeProps = {
  /** Source issues, in the plan's `type` shape or tfl-ts's `kind` shape. */
  issues: readonly unknown[] | null | undefined
  /** `developer` shows setup hints and links; `visitor` shows one calm line. */
  audience?: SourceNoticeAudience
  /** Clock for the relay "behind by" age. Without it the note just says "is behind". */
  now?: number
  className?: string
}

/** Renders `code` spans written with backticks in hint copy. */
const HintText = ({ text }: { text: string }) => (
  <>
    {text.split("`").map((part, index) =>
      index % 2 === 1 ? (
        <code key={index} className="text-[0.8125rem] text-foreground">
          {part}
        </code>
      ) : (
        <Fragment key={index}>{part}</Fragment>
      )
    )}
  </>
)

const NoticeLink = ({ link }: { link: SourceNoticeLink }) => (
  <a
    href={link.href}
    className="inline-flex items-center gap-0.5 font-medium text-foreground underline-offset-4 hover:underline"
    {...(link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
  >
    {link.label}
    {link.label === "Docs" ? null : (
      <ArrowRightIcon className="size-3.5" aria-hidden />
    )}
    {link.external ? (
      <span className="sr-only"> (opens in a new tab)</span>
    ) : null}
  </a>
)

/**
 * A compact, non-blocking note under a degraded map or panel. It is a live
 * `status` region, never a modal, and never takes focus.
 */
export const SourceNotice = ({
  issues,
  audience = "developer",
  now,
  className,
}: SourceNoticeProps) => {
  const lines = buildSourceNoticeLines(issues, audience, now)
  // Keep the live region mounted while empty, out of flow, so assistive
  // tech announces a notice that appears after the first snapshot.
  if (lines.length === 0) {
    return (
      <div role="status" data-slot="source-notice-empty" className="sr-only" />
    )
  }

  return (
    <div
      role="status"
      data-slot="source-notice"
      data-audience={audience}
      className={cn(
        "flex gap-2 rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground",
        className
      )}
    >
      <InfoIcon
        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        aria-hidden
      />
      <div className="min-w-0 flex-1 space-y-2">
        {lines.map((line) => (
          <div key={line.key} className="space-y-0.5" data-issue={line.type}>
            <p className="text-balance text-foreground">
              {line.headline}
              {line.detail ? (
                <span className="text-muted-foreground"> {line.detail}</span>
              ) : null}
            </p>
            {line.hint ? (
              <p className="text-pretty break-words">
                <HintText text={line.hint} />
              </p>
            ) : null}
            {line.links.length > 0 ? (
              <p className="flex flex-wrap gap-x-4 gap-y-1">
                {line.links.map((item) => (
                  <NoticeLink key={item.label} link={item} />
                ))}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}
