import { EllipsisIcon, GripVerticalIcon, MinusIcon, PlusIcon, XIcon } from "lucide-react"
import { LineBadge } from "@/components/tfl/brand/line-badge"

export const metadata = { robots: { index: false } }

const stations = [
  { name: "Oxford Circus", lines: ["central", "victoria", "bakerloo"] },
  { name: "Green Park", lines: ["jubilee", "piccadilly", "victoria"] },
]

const iconButton = "inline-flex size-11 shrink-0 items-center justify-center text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:text-muted-foreground disabled:opacity-60"
const row = "flex min-h-11 items-center gap-1 border-b border-border last:border-b-0"

function Grip() {
  return (
    <span className="flex w-6 shrink-0 items-center" aria-hidden>
      <GripVerticalIcon className="-ml-[7px] size-5 text-muted-foreground" />
    </span>
  )
}

function Options({ name }: { name: string }) {
  return (
    <button type="button" aria-label={`${name} options`} className={iconButton}>
      <EllipsisIcon className="size-5" aria-hidden />
    </button>
  )
}

export default function NestedGroupsMockup() {
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-8">
      <p className="mb-3 text-sm text-muted-foreground">Mockup: nested station groups (not in the app)</p>
      <div data-mockup="nested-groups" className="min-w-0 rounded-lg border border-border bg-background p-4">
        <section aria-labelledby="stations-heading" className="space-y-1">
          <h3 id="stations-heading" className="pt-2 text-sm font-medium text-muted-foreground">Stations</h3>
          <ol aria-label="Stations, in board order" className="border-y border-border">
            {stations.map((station, stationIndex) => (
              <li key={station.name} className="border-b border-border last:border-b-0">
                <div className={row}>
                  <Grip />
                  <span data-row-number className="w-[2ch] shrink-0 text-right text-sm text-muted-foreground tabular-nums">{stationIndex + 1}</span>
                  <span className="flex min-w-0 flex-1 items-center gap-2 px-1">{station.name}</span>
                  <Options name={station.name} />
                  <button type="button" aria-label={`Take ${station.name} out`} className={iconButton}>
                    <XIcon className="size-5" aria-hidden />
                  </button>
                </div>
                <ol aria-label={`${station.name} lines`} className="ml-6">
                  {station.lines.map((line, lineIndex) => (
                    <li key={line} data-line-row className={row}>
                      <Grip />
                      <span data-row-number className="w-[2ch] shrink-0 text-right text-sm text-muted-foreground tabular-nums">{lineIndex + 1}</span>
                      <span className="flex min-w-0 flex-1 items-center gap-2 px-1"><LineBadge lineId={line} /></span>
                      <Options name={`${line} at ${station.name}`} />
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ol>
          <div className="pt-2">
            <div data-hide-zone className="border-y border-dashed border-foreground/40 px-3 py-2 text-sm text-muted-foreground">Drag a line here to hide it</div>
          </div>
        </section>
        <div className="flex min-h-11 items-center justify-between gap-3 pt-3">
          <span className="text-sm">Height</span>
          <div role="group" aria-label="Trains height" className="flex items-center rounded-md border border-input">
            <button type="button" aria-label="Shorter Trains" className={iconButton}><MinusIcon className="size-4" aria-hidden /></button>
            <output className="min-w-28 text-center text-sm tabular-nums">3 rows per direction</output>
            <button type="button" aria-label="Taller Trains" className={iconButton}><PlusIcon className="size-4" aria-hidden /></button>
          </div>
        </div>
      </div>
    </main>
  )
}
