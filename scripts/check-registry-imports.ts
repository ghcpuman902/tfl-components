#!/usr/bin/env tsx
/**
 * Fail if a registry item ships a file that imports a local module, by `@/`
 * or by a relative path, that the item (and its owned registryDependencies)
 * do not copy.
 */
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { createBoundaryChecker } from "../eslint/boundaries.mjs"

const checker = createBoundaryChecker()

export const findRegistryImportGaps = (
  extraSources: Readonly<Record<string, string>> = {}
): string[] => checker.registryGaps(extraSources)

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
  console.log(`Registry import check passed (${checker.itemCount} item(s)).`)
}
