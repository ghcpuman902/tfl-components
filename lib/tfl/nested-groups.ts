export type NestedGroup = { name: string; lines: string[]; hidden: string[] }

function move<T>(items: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || to >= items.length) return items
  const next = [...items]
  const [item] = next.splice(from, 1)
  if (item === undefined) return items
  next.splice(to, 0, item)
  return next
}

export function reorderGroup(groups: NestedGroup[], name: string, index: number) {
  return move(groups, groups.findIndex((group) => group.name === name), index)
}

export function reorderLine(groups: NestedGroup[], name: string, line: string, index: number) {
  return groups.map((group) => group.name === name
    ? { ...group, lines: move(group.lines, group.lines.indexOf(line), index) }
    : group)
}

export function hideLine(groups: NestedGroup[], name: string, line: string) {
  return groups.map((group) => group.name === name && group.lines.includes(line)
    ? { ...group, lines: group.lines.filter((item) => item !== line), hidden: [...group.hidden, line] }
    : group)
}

export function unhideLine(groups: NestedGroup[], name: string, line: string) {
  return groups.map((group) => group.name === name && group.hidden.includes(line)
    ? { ...group, lines: [...group.lines, line], hidden: group.hidden.filter((item) => item !== line) }
    : group)
}

export function removeGroup(groups: NestedGroup[], name: string) {
  return groups.filter((group) => group.name !== name)
}
