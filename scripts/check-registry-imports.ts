#!/usr/bin/env tsx
/**
 * Fail if a registry item ships a file that imports a local module, by `@/`
 * or by a relative path, that the item (and its owned registryDependencies)
 * do not copy.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, posix, relative, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import ts from "typescript"
import registry from "../registry.json" with { type: "json" }

const ROOT = process.cwd()
/** Drop parentheses and type-only wrappers such as `as const` or `satisfies`. */
const unwrap = (node: ts.Node | undefined): ts.Node | undefined => {
  let current = node
  while (
    current &&
    (ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isNonNullExpression(current))
  ) {
    current = current.expression
  }
  return current
}

/** A require call, also when the callee is wrapped: (require as typeof require)(...). */
const isRequireCallee = (callee: ts.Expression): boolean => {
  const inner = unwrap(callee)
  return inner !== undefined && ts.isIdentifier(inner) && inner.text === "require"
}

const literalText = (node: ts.Node | undefined): string | undefined => {
  const inner = unwrap(node)
  return inner && (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner))
    ? inner.text
    : undefined
}

/**
 * Every module specifier in the file, read from the TypeScript AST so
 * template-literal dynamic imports count and comments and strings do not.
 */
export const importSpecifiers = (fileName: string, source: string): string[] => {
  const kind = /\.[jt]sx$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind)
  const out: string[] = []
  const add = (node: ts.Node | undefined) => {
    const text = literalText(node)
    if (text !== undefined) out.push(text)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) add(node.moduleSpecifier)
    else if (ts.isExportDeclaration(node) && node.moduleSpecifier) add(node.moduleSpecifier)
    else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      add(node.moduleReference.expression)
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword || isRequireCallee(node.expression))
    ) {
      add(node.arguments[0])
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      // `typeof import("...")` and `import("...").Foo` still need the file to typecheck.
      add(node.argument.literal)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return out
}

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

/** Errors that mean a file or directory vanished, as a concurrent run's temp files do. */
const isMissing = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException | null)?.code === "ENOENT" ||
  (error as NodeJS.ErrnoException | null)?.code === "ENOTDIR"

/**
 * Errors that mean a candidate cannot name a file at all: a path or segment
 * longer than the filesystem allows. Speculative lookups of query contents
 * treat these as "no such file" instead of aborting the check.
 */
const isImpossiblePath = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException | null)?.code === "ERR_INVALID_ARG_VALUE" ||
  (error as NodeJS.ErrnoException | null)?.code === "ENAMETOOLONG"

const isFile = (candidate: string): boolean => {
  // A NUL byte cannot name a file; treat it as "no such file" like any failed lookup.
  if (candidate.includes("\0")) return false
  try {
    return statSync(candidate).isFile()
  } catch (error) {
    // Genuine filesystem errors, such as EACCES or EIO, still stop the check.
    if (isMissing(error) || isImpossiblePath(error)) return false
    throw error
  }
}

const EXTENSIONS = ["", ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css"]

/** Drop a bundler query or hash, as in "./styles.css?raw". */
const stripSuffix = (specifier: string): string => specifier.replace(/[?#][\s\S]*$/, "")

/**
 * Drop query/hash and normalise Windows separators before path classification.
 * With literal, "?" and "#" stay in the path, as TypeScript reads them when it
 * resolves the request as written ("@/lib/utils#x/../version" names lib/version).
 */
const normalizeSpecifier = (specifier: string, literal = false): string =>
  (literal ? specifier : stripSuffix(specifier)).replace(/\\/g, "/")

/**
 * The literal reading of a specifier that carries "?" or "#", or null when it
 * has neither or reads the same as the stripped one.
 */
const literalSpecifier = (rawSpecifier: string): string | null => {
  if (!/[?#]/.test(rawSpecifier)) return null
  const literal = normalizeSpecifier(rawSpecifier, true)
  return literal === normalizeSpecifier(rawSpecifier) ? null : literal
}

/**
 * The literal reading as written, before "." and ".." segments are resolved.
 * The segments are resolved only after the "@/components/tfl/*" alias maps to
 * registry/tfl/*, so "@/components/tfl/arrivals/chip-text#x/../../../probe"
 * still reaches registry/probe through that alias.
 */
const rawLiteralSpecifier = (rawSpecifier: string): string | null => literalSpecifier(rawSpecifier)

/** Drop trailing "/" characters, keeping a lone root "/". */
const stripTrailingSlashes = (value: string): string => {
  const stripped = value.replace(/\/+$/, "")
  return stripped === "" && value !== "" ? "/" : stripped
}

/** Paths that name a directory itself: ".", "..", "/", "./" and "../" forms. */
const DIRECTORY_PATH = /^(?:\.{1,2}(?:\/\.\.)*(?:\/\.)?|\/|\.)$/

/** An emitted .js specifier can name the .ts source it was compiled from. */
const WRITTEN_TO_SOURCE: Record<string, string[]> = {
  ".js": [".ts", ".tsx", ".js", ".jsx"],
  ".jsx": [".tsx", ".ts", ".jsx", ".js"],
  ".ts": [".ts", ".tsx", ".js", ".jsx"],
  ".tsx": [".tsx", ".ts", ".jsx", ".js"],
  ".mjs": [".mjs", ".mts"],
  ".mts": [".mts", ".mjs"],
  ".cjs": [".cjs", ".cts"],
  ".cts": [".cts", ".cjs"],
}

/**
 * Files a local specifier can name. TypeScript reads a written module
 * extension as its source family, so "version.tsx" can name lib/version.ts,
 * "client.ts" can name client.jsx and "eslint.config.mts" can name
 * eslint.config.mjs, while ".js" never names a ".mjs" file.
 */
const localCandidates = (base: string): string[] => {
  const written = base.match(/\.(?:[cm]?[jt]sx?)$/)?.[0]
  if (!written) return EXTENSIONS.map((ext) => base + ext)
  const stem = base.slice(0, -written.length)
  return (WRITTEN_TO_SOURCE[written] ?? []).map((ext) => stem + ext)
}

/**
 * Specifiers that name a directory: ".", "..", a trailing "/", or a last
 * segment of "." or "..", as in "./folder/.". They resolve only to the
 * directory's index, never to a sibling file with the directory's name.
 */
const isDirectorySpecifier = (specifier: string, literal = false): boolean => {
  const clean = normalizeSpecifier(specifier, literal)
  // A literal reading resolves "." and ".." first, and a trailing "/" does not
  // make it a directory: ".../version/./" and ".../version/" name lib/version.
  if (literal) {
    return DIRECTORY_PATH.test(stripTrailingSlashes(posix.normalize(clean)))
  }
  return clean.endsWith("/") || /(?:^|\/)\.\.?$/.test(clean)
}

/** Relative specifiers, including the bare directory forms "." and "..". */
const isRelativeSpecifier = (specifier: string, literal = false): boolean => {
  const clean = normalizeSpecifier(specifier, literal)
  return (
    clean === "." ||
    clean === ".." ||
    clean.startsWith("./") ||
    clean.startsWith("../")
  )
}

/** Repo-relative path of the local file a specifier names, if it is local. */
const resolveLocal = (
  fromFile: string,
  rawSpecifier: string,
  literal = false,
  indexOnly = false
): string | undefined => {
  const specifier = normalizeSpecifier(rawSpecifier, literal)
  const bases: string[] = []
  if (specifier.startsWith("@/")) {
    const rest = specifier.slice(2)
    // tsconfig maps @/components/tfl/* to registry/tfl/* first.
    if (rest.startsWith("components/tfl/")) {
      bases.push(join(ROOT, "registry/tfl", rest.slice("components/tfl/".length)))
    }
    bases.push(join(ROOT, rest))
  } else if (isRelativeSpecifier(specifier, literal)) {
    bases.push(resolve(ROOT, dirname(fromFile), specifier))
  } else return undefined
  const directoryOnly = isDirectorySpecifier(specifier, literal)
  // path.join keeps a trailing "/", which would turn base + ".ts" into "version/.ts".
  for (const joined of bases) {
    const base = joined.length > 1 && joined.endsWith("/") ? joined.replace(/\/+$/, "") || "/" : joined
    if (!directoryOnly && !indexOnly) {
      for (const candidate of localCandidates(base)) {
        if (isFile(candidate)) return relative(ROOT, candidate)
      }
    }
    for (const ext of EXTENSIONS.slice(1)) {
      if (isFile(join(base, "index" + ext))) return relative(ROOT, join(base, "index" + ext))
    }
  }
  return undefined
}

/**
 * Whether a literal reading, where "?" and "#" are path characters, is
 * directory-shaped: it ends in "/", "/.", "/.." or "/./". TypeScript resolves
 * such a relative reading to the directory's index, as in
 * "../../../lib/utils#x/../inverse/", and an alias reading can reach it too.
 */
const literalNamesDirectory = (literal: string): boolean => {
  const clean = normalizeSpecifier(literal, true)
  if (!(clean.endsWith("/") || /(?:^|\/)\.\.?$/.test(clean))) return false
  return !DIRECTORY_PATH.test(stripTrailingSlashes(posix.normalize(clean)))
}

/** The directory index a literal directory-shaped reading can reach, if any. */
const literalIndexFile = (fromFile: string, rawSpecifier: string): string | undefined => {
  const literal = rawLiteralSpecifier(rawSpecifier)
  if (literal === null || !literalNamesDirectory(literal)) return undefined
  return resolveLocal(fromFile, literal, true, true)
}

const isLocalSpecifier = (specifier: string, literal = false): boolean => {
  const clean = normalizeSpecifier(specifier, literal)
  return clean.startsWith("@/") || isRelativeSpecifier(clean, literal)
}

/**
 * The literal reading of a specifier, when "?" and "#" read as path characters
 * name a file on disk that the stripped reading does not. Resolvers try the
 * request as written before its query or fragment reading.
 */
const literalReading = (fromFile: string, rawSpecifier: string): string | null => {
  const literal = rawLiteralSpecifier(rawSpecifier)
  if (literal === null) return null
  const file = resolveLocal(fromFile, literal, true)
  return file !== undefined && file !== resolveLocal(fromFile, rawSpecifier) ? literal : null
}

/**
 * Key for comparing an import with the files an item ships. Ordinary modules
 * (.ts, .tsx, .js, .jsx or no extension) lose their extension, as an emitted
 * .js import names its .ts source. The ES module family (.mjs, .mts) and the
 * CommonJS family (.cjs, .cts) keep a family suffix, because TypeScript never
 * resolves them to an ordinary module. Asset extensions such as .json, .css
 * and .svg stay.
 */
const moduleKey = (value: string): string => {
  if (/\.(?:mjs|mts)$/.test(value)) return value.replace(/\.(?:mjs|mts)$/, ".mjs")
  if (/\.(?:cjs|cts)$/.test(value)) return value.replace(/\.(?:cjs|cts)$/, ".cjs")
  return value.replace(/\.(?:[jt]sx?)$/, "")
}

const installedPath = (file: RegistryFile): string => moduleKey(file.target ?? file.path)

/** Installed paths an item and its registryDependencies copy into a consumer. */
const providedTargets = (name: string, seen = new Set<string>()): Set<string> => {
  if (seen.has(name)) return new Set()
  seen.add(name)
  const item = byName.get(name)
  if (!item) return new Set()
  const out = new Set<string>()
  for (const file of item.files ?? []) out.add(installedPath(file))
  for (const dep of item.registryDependencies ?? []) {
    const child = depName(dep)
    if (child) {
      for (const target of providedTargets(child, seen)) out.add(target)
    }
  }
  return out
}

/** Source path -> path the file is installed at in a consumer. */
const installedBySource = new Map<string, string>()
for (const item of items) {
  for (const file of item.files ?? []) {
    installedBySource.set(moduleKey(file.path), installedPath(file))
  }
}

/**
 * shadcn primitives the item's bare registryDependencies ("skeleton", "button")
 * install into components/ui, directly or through an owned dependency. Other
 * components/ui files, such as the app's folder-tabs helper, are not installed.
 */
const uiDependencies = (name: string, seen = new Set<string>()): Set<string> => {
  if (seen.has(name)) return new Set()
  seen.add(name)
  const item = byName.get(name)
  if (!item) return new Set()
  const out = new Set<string>()
  for (const dep of item.registryDependencies ?? []) {
    const child = depName(dep)
    if (child) {
      for (const target of uiDependencies(child, seen)) out.add(target)
    } else if (!dep.includes("/") && !dep.startsWith("http")) {
      out.add(`components/ui/${dep}`)
    }
  }
  return out
}

/** Directory index path for a normalised consumer-relative path. */
const indexCandidate = (landedPath: string): string => {
  const clean = landedPath.replace(/\/+$/, "")
  return clean === "" || clean === "." ? "index" : `${clean}/index`
}

/**
 * A directory specifier such as ".", "..", "./" or "./folder/." names only
 * the directory's index, so it is shipped only when that index is. Ordinary
 * file lookup uses moduleKey (so inside.js matches inside.ts), while directory
 * index lookup keeps the written name (so inside.js never falls back to
 * inside/index.ts).
 */
const isProvided = (provided: Set<string>, landedPath: string, directoryOnly: boolean): boolean =>
  directoryOnly
    ? provided.has(indexCandidate(landedPath))
    : provided.has(moduleKey(landedPath)) || provided.has(indexCandidate(landedPath))

/**
 * Normalised written consumer-relative path where a local import lands.
 * Relative imports resolve from the importing file's installed target, since
 * registry/ files move to components/ on install.
 */
const installedImport = (file: RegistryFile, rawSpec: string, literal = false): string => {
  const spec = normalizeSpecifier(rawSpec, literal)
  let rawPath: string
  if (spec.startsWith("@/")) {
    // The alias is resolved in the consumer's project, so it names the
    // installed path; @/registry/... only exists in this repo.
    rawPath = spec.slice(2)
  } else {
    const importer = installedPath(file)
    rawPath = `${dirname(importer)}/${spec}`
  }
  // Normalise ./ and ../ segments. A leading .. that climbs above the
  // consumer's project root is kept, so the caller can reject it.
  const parts: string[] = []
  for (const part of rawPath.split("/")) {
    if (part === "" || part === ".") continue
    if (part === "..") {
      if (parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop()
      else parts.push(part)
    } else parts.push(part)
  }
  return parts.join("/")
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
    const ui = uiDependencies(item.name)
    for (const file of item.files ?? []) {
      const abs = join(ROOT, file.path)
      if (!existsSync(abs)) {
        missing.push(`${item.name}: missing source ${file.path}`)
        continue
      }
      if (!/\.(tsx?|jsx?)$/.test(file.path)) continue
      const source = readFileSync(abs, "utf8") + (extraSources[file.path] ?? "")
      for (const rawSpec of importSpecifiers(file.path, source)) {
        // Check the bundler reading (query/hash stripped) and, when "?" or "#"
        // read as path characters name an existing file, the literal reading.
        const readings: Array<[string, boolean]> = [[rawSpec, false]]
        const literal = literalReading(file.path, rawSpec)
        if (literal !== null) readings.push([literal, true])
        for (const [readingSpec, asLiteral] of readings) {
        const spec = normalizeSpecifier(readingSpec, asLiteral)
        if (!isLocalSpecifier(spec, asLiteral)) continue
        const directoryOnly = isDirectorySpecifier(spec, asLiteral)
        const landedPath = installedImport(file, spec, asLiteral)
        // A local import that climbs above the consumer's project root cannot
        // reach a shipped file, whatever the repo path resolves to.
        if (landedPath === ".." || landedPath.startsWith("../")) {
          missing.push(`${item.name}: ${file.path} imports ${rawSpec}, which escapes the project root`)
          continue
        }
        const landedKey = moduleKey(landedPath)
        // A directory specifier names only the directory's index, so the
        // lib/utils and declared UI exemptions, which provide ordinary files,
        // never apply. Exemptions are checked against the installed consumer
        // path, never the repo source path.
        if (!directoryOnly && landedKey === "lib/utils") continue
        if (!directoryOnly && ui.has(landedKey)) continue
        if (isProvided(provided, landedPath, directoryOnly)) continue
        if (!directoryOnly && landedKey.startsWith("components/ui/")) {
          const message = `${item.name}: ${file.path} needs ${landedKey}.ts, which none of its registryDependencies install`
          missing.push(message)
          continue
        }
        const diskPath = resolveLocal(file.path, spec, asLiteral)
        const message = diskPath
          ? `${item.name}: ${file.path} needs ${diskPath}`
          : `${item.name}: ${file.path} imports missing ${rawSpec}`
        if (!IGNORED_GAPS.has(message)) missing.push(message)
        }
        // A literal directory-shaped reading can reach the directory's index, so
        // an unshipped index counts even when a shipped sibling has the same name.
        const index = literalIndexFile(file.path, rawSpec)
        const literalSpec = rawLiteralSpecifier(rawSpec)
        if (index !== undefined && literalSpec !== null) {
          const indexLanded = installedImport(file, literalSpec, true)
          if (
            indexLanded !== ".." &&
            !indexLanded.startsWith("../") &&
            !isProvided(provided, indexLanded, true)
          ) {
            const message = `${item.name}: ${file.path} needs ${index}`
            if (!IGNORED_GAPS.has(message)) missing.push(message)
          }
        }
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
