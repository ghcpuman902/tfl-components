"use client"

import { PlusIcon } from "lucide-react"
import { OrderedLineList } from "@/components/board/customise/ordered-line-list"
import {
  StatusModeSwitch,
  lineName,
} from "@/components/board/customise/parts"
import type { CustomiseController } from "@/components/board/customise/types"
import { LineBadge } from "@/components/tfl/brand/line-badge"
import {
  moveLineToTop,
  placeLine,
} from "@/lib/tfl/board-customise"
import { LINE_ORDER } from "tfl-ts"

/**
 * Status priority, shared by every variant: My stations or All lines, drag or ⤒
 * to reorder (Q3), "Add a line" inside the group (Q5).
 */
export const StatusPriority = ({ api }: { api: CustomiseController }) => {
  const lines = api.statusTab === "stations" ? api.myStationsLines : api.allLines
  const pool = LINE_ORDER.filter((id) => !lines.includes(id))
  const reorder = api.statusTab === "stations" ? api.setMyStationsOrder : api.setAllLinesOrder
  const remove = api.statusTab === "stations" ? api.removeMyStationsLine : api.removeAllLinesLine
  const add = api.statusTab === "stations" ? api.addMyStationsLine : api.showAllLinesLine
  return (
    <div className="space-y-2">
      <StatusModeSwitch api={api} />
      <OrderedLineList
        label="Status priority"
        ids={lines}
        onPlace={(lineId, index) =>
          reorder(placeLine(lines, lineId, index))
        }
        onTop={(lineId) =>
          reorder(moveLineToTop(lines, lineId))
        }
        onRemove={(lineId) =>
          lines.length > 1 && remove(lineId)
        }
      />
      {pool.length > 0 ? (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm">
            <PlusIcon className="size-4" aria-hidden />
            Add a line · {pool.length} more
          </summary>
          <ul
            aria-label="Lines you can add"
            className="flex flex-wrap gap-1.5 pb-2"
          >
            {pool.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  aria-label={`Add ${lineName(id)}`}
                  className="inline-flex min-h-11 items-center"
                  onClick={() =>
                    add(id)
                  }
                >
                  <LineBadge
                    lineId={id}
                    name={lineName(id)}
                    className="pointer-events-none"
                  />
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}
