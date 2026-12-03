"use client"

import { ArrowDownIcon, ArrowUpIcon, ArrowUpToLineIcon } from "lucide-react"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"

export const MoveItems = ({ index, count, onPlace }: { index: number; count: number; onPlace: (index: number) => void }) => (
  <>
    <DropdownMenuItem className="min-h-11 cursor-pointer data-highlighted:bg-accent" disabled={index === 0} onClick={() => onPlace(0)}><ArrowUpToLineIcon />Move to top</DropdownMenuItem>
    <DropdownMenuItem className="min-h-11 cursor-pointer data-highlighted:bg-accent" disabled={index === 0} onClick={() => onPlace(index - 1)}><ArrowUpIcon />Move up</DropdownMenuItem>
    <DropdownMenuItem className="min-h-11 cursor-pointer data-highlighted:bg-accent" disabled={index === count - 1} onClick={() => onPlace(index + 1)}><ArrowDownIcon />Move down</DropdownMenuItem>
  </>
)

