"use client"

import { useState } from "react"
import { XIcon } from "lucide-react"
import { DragGrip, PRESS_SURFACE, WHOLE_ROW_SURFACE, useDragOrder } from "@/components/board/customise/drag-order"
import { MoveButtons, OrderedLineList } from "@/components/board/customise/ordered-line-list"
import { ICON_BUTTON } from "@/components/board/customise/parts"
import { LineBadge } from "@/components/tfl/brand/line-badge"
import { RouteChipColumn } from "@/components/home/route-chip-column"
import { hideLine, removeGroup, reorderGroup, reorderLine, unhideLine, type NestedGroup } from "@/lib/tfl/nested-groups"
import { cn } from "@/lib/utils"

const trains: NestedGroup[] = [
  { name: "Oxford Circus", lines: ["central", "victoria", "bakerloo"], hidden: [] },
  { name: "Green Park", lines: ["jubilee", "piccadilly", "victoria"], hidden: [] },
]
const buses: NestedGroup[] = [
  { name: "Oxford Circus Station", lines: ["3", "12", "88"], hidden: [] },
  { name: "Margaret Street", lines: ["55", "73", "98"], hidden: [] },
]

type Mode = "Trains" | "Buses"

function Groups({ mode, groups, setGroups }: { mode: Mode; groups: NestedGroup[]; setGroups: (update: (groups: NestedGroup[]) => NestedGroup[]) => void }) {
  const ids = groups.map((group) => group.name)
  const { listRef, row, press, grip, rowMotion } = useDragOrder<HTMLOListElement>({ ids, onPlace: (id, index) => setGroups((current) => reorderGroup(current, id, index)) })
  const kind = mode === "Trains" ? "lines" : "routes"
  return <section className="space-y-1">
    <h2 className="pt-2 text-sm font-medium text-muted-foreground">{mode === "Trains" ? "Stations" : "Stops"}</h2>
    <ol ref={listRef} aria-label={`${mode} groups, in board order`} className="relative border-y border-border">
      {groups.map((group, index) => {
        const motion = rowMotion(group.name)
        return <li key={group.name} ref={row(group.name)} className={cn("border-b border-border last:border-b-0", motion.className)} style={motion.style}>
          <div {...press(group.name)} className={cn("flex min-h-11 items-center gap-1", PRESS_SURFACE, WHOLE_ROW_SURFACE)}>
            <DragGrip name={group.name} {...grip(group.name)} />
            <span data-row-number className="w-[2ch] shrink-0 text-right text-sm text-muted-foreground tabular-nums">{index + 1}</span>
            <span className="min-w-0 flex-1 px-1">{group.name}</span>
            <MoveButtons name={group.name} index={index} count={groups.length} onPlace={(next) => setGroups((current) => reorderGroup(current, group.name, next))} />
            <button type="button" aria-label={`Take ${group.name} out`} className={ICON_BUTTON} onClick={() => setGroups((current) => removeGroup(current, group.name))}><XIcon className="size-5" aria-hidden /></button>
          </div>
          <div className="ml-6">
            <OrderedLineList label={`${group.name} ${kind}`} ids={group.lines} onPlace={(line, next) => setGroups((current) => reorderLine(current, group.name, line, next))} onRemove={(line) => setGroups((current) => hideLine(current, group.name, line))} item={(id) => ({ name: `${id} at ${group.name}`, body: mode === "Trains" ? <LineBadge lineId={id} /> : <RouteChipColumn routes={[id]} /> })} hidden={{ hint: `Drag a ${mode === "Trains" ? "line" : "route"} here to hide it`, ids: group.hidden, canHide: () => true, onHide: (line) => setGroups((current) => hideLine(current, group.name, line)), onShow: (line) => setGroups((current) => unhideLine(current, group.name, line)) }} />
          </div>
        </li>
      })}
    </ol>
  </section>
}

export function NestedGroupsDraft() {
  const [mode, setMode] = useState<Mode>("Trains")
  const [trainGroups, setTrainGroups] = useState(trains)
  const [busGroups, setBusGroups] = useState(buses)
  return <main className="mx-auto w-full max-w-xl px-4 py-8">
    <p className="mb-3 text-sm text-muted-foreground">Draft: nested groups</p>
    <div className="mb-3 flex gap-2" role="group" aria-label="Mode">{(["Trains", "Buses"] as const).map((item) => <button key={item} type="button" aria-pressed={mode === item} onClick={() => setMode(item)} className="rounded-md border border-input px-4 py-2 aria-pressed:bg-accent">{item}</button>)}</div>
    <div data-mockup="nested-groups" className="min-w-0 rounded-lg border border-border bg-background p-4">
      {mode === "Trains" ? <Groups mode="Trains" groups={trainGroups} setGroups={setTrainGroups} /> : <Groups mode="Buses" groups={busGroups} setGroups={setBusGroups} />}
    </div>
  </main>
}
