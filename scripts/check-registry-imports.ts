#!/usr/bin/env tsx
/**
 * Fail if a registry item ships a file that imports a local module, by `@/`
 * or by a relative path, that the item (and its owned registryDependencies)
 * do not copy.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import registry from "../registry.json" with { type: "json" }

const ROOT = process.cwd()
const IMPORT_RE =
  /\bfrom\s+["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)|\bimport\s+["']([^"']+)["']/g

type RegistryFile = {
  path: string
  target?: string
}

type RegistryItem = {
  name: string
  registryDependencies?: string[]
  files?: RegistryFile[]
}

const items = registry.items as RegistryItem[]
const byName = new Map(items.map((item) => [item.name, item]))

const depName = (dep: string): string | undefined => {
  if (!dep.includes("/")) return undefined
  const match = dep.match(/\/r\/([^./]+)\.json$/)
  return match?.[1]
}

const isFile = (candidate: string): boolean => {
  try {
    return statSync(candidate).isFile()
  } catch {
    return false
  }
}

const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".json", ".css"]

/** Repo-relative path of the local file a specifier names, if it is local. */
const resolveLocal = (fromFile: string, specifier: string): string | undefined => {
  let base: string
  if (specifier.startsWith("@/")) base = join(ROOT, specifier.slice(2))
  else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    base = resolve(ROOT, dirname(fromFile), specifier)
  } else return undefined
  for (const ext of EXTENSIONS) {
    if (isFile(base + ext)) return relative(ROOT, base + ext)
  }
  for (const ext of EXTENSIONS.slice(1)) {
    if (isFile(join(base, "index" + ext))) return relative(ROOT, join(base, "index" + ext))
  }
  return undefined
}

const isLocalSpecifier = (specifier: string): boolean =>
  specifier.startsWith("@/") || specifier.startsWith("./") || specifier.startsWith("../")

const providedTargets = (name: string, seen = new Set<string>()): Set<string> => {
  if (seen.has(name)) return new Set()
  seen.add(name)
  const item = byName.get(name)
  if (!item) return new Set()
  const out = new Set<string>()
  for (const file of item.files ?? []) {
    out.add(file.target ?? file.path)
    out.add(file.path)
  }
  for (const dep of item.registryDependencies ?? []) {
    const child = depName(dep)
    if (child) {
      for (const target of providedTargets(child, seen)) out.add(target)
    }
  }
  return out
}

const stripExt = (value: string): string =>
  value.replace(/\.(tsx?|jsx?|mjs|json|css)$/, "")

const covers = (provided: Set<string>, candidate: string): boolean => {
  const wanted = stripExt(candidate)
  for (const entry of provided) {
    if (entry === candidate || stripExt(entry) === wanted) return true
  }
  return false
}

const coversImport = (
  provided: Set<string>,
  fromFile: string,
  spec: string
): boolean => {
  const diskPath = resolveLocal(fromFile, spec)
  if (diskPath && covers(provided, diskPath)) return true
  if (!spec.startsWith("@/")) return false
  const bare = spec.replace(/^@\//, "")
  if (covers(provided, bare)) return true
  if (covers(provided, `${bare}.ts`)) return true
  if (covers(provided, `${bare}.tsx`)) return true
  return false
}

/** Site-only helpers that happen to live in a registry file list. */
const IGNORED_GAPS = new Set([
  "live-arrivals-board: lib/tfl/live-arrivals-action.ts needs lib/tfl/cached-stop-arrivals.ts",
])

export const findRegistryImportGaps = (
  extraSources: Readonly<Record<string, string>> = {}
): string[] => {
  const missing: string[] = []
  for (const item of items) {
    const provided = providedTargets(item.name)
    for (const file of item.files ?? []) {
      const abs = join(ROOT, file.path)
      if (!existsSync(abs)) {
        missing.push(`${item.name}: missing source ${file.path}`)
        continue
      }
      if (!/\.(tsx?|jsx?)$/.test(file.path)) continue
      const source = readFileSync(abs, "utf8") + (extraSources[file.path] ?? "")
      for (const match of source.matchAll(IMPORT_RE)) {
        const spec = match[1] ?? match[2] ?? match[3]
        if (!spec || !isLocalSpecifier(spec)) continue
        if (spec.startsWith("@/components/ui/")) continue
        if (spec === "@/lib/utils") continue
        const diskPath = resolveLocal(file.path, spec)
        if (
          diskPath === "lib/utils.ts" ||
          diskPath?.startsWith("components/ui/")
        ) {
          continue
        }
        if (coversImport(provided, file.path, spec)) continue
        const message = diskPath
          ? `${item.name}: ${file.path} needs ${diskPath}`
          : `${item.name}: ${file.path} imports missing ${spec}`
        if (!IGNORED_GAPS.has(message)) missing.push(message)
      }
    }
  }
  return [...new Set(missing)]
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href

if (isMain) {
  const missing = findRegistryImportGaps()
  if (missing.length > 0) {
    console.error("Registry import check failed:")
    for (const line of missing) console.error(`  - ${line}`)
    process.exit(1)
  }
  console.log(`Registry import check passed (${items.length} item(s)).`)
}
