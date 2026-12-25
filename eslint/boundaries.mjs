import fs from "node:fs"
import { builtinModules } from "node:module"
import path from "node:path"
import ts from "typescript"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const registryMessage =
  "registry/ files may only import files the registry ships, including registry/, lib/tfl, components/ui and lib/utils. Fix: ship the shared code with the registry item or pass it as a prop."
const serverMessage =
  "Server-only modules belong in server code: app/ server components and route handlers, or a \"use server\" action such as lib/tfl/actions.ts. Fix: move the server work there and pass the result to client code, or call it through a Server Action."

const EXTENSIONS = ["", ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css"]

/** Drop a JS/TS module extension. Asset extensions such as .json, .css and .svg stay. */
const stripExtension = (value) => value.replace(/\.(?:[cm]?[jt]sx?)$/, "")

/**
 * Key for comparing a registry import with the files an item ships. Ordinary
 * modules (.ts, .tsx, .js, .jsx or no extension) lose their extension, as an
 * emitted .js import names its .ts source. The ES module family (.mjs, .mts)
 * and the CommonJS family (.cjs, .cts) keep a family suffix, because
 * TypeScript never resolves them to an ordinary module. Asset extensions
 * such as .json, .css and .svg stay.
 */
const moduleKey = (value) => {
  if (/\.(?:mjs|mts)$/.test(value)) return value.replace(/\.(?:mjs|mts)$/, ".mjs")
  if (/\.(?:cjs|cts)$/.test(value)) return value.replace(/\.(?:cjs|cts)$/, ".cjs")
  return value.replace(/\.(?:[jt]sx?)$/, "")
}

/** Errors that mean a file or directory vanished, as a concurrent run's temp files do. */
const isMissing = (error) => error?.code === "ENOENT" || error?.code === "ENOTDIR"

/** Drop a bundler query or hash, as in "./styles.css?raw". */
const stripSuffix = (specifier) => specifier.replace(/[?#][\s\S]*$/, "")

/**
 * Drop query/hash and normalise Windows separators before path classification.
 * With literal, "?" and "#" stay in the path, as TypeScript reads them when it
 * resolves the request as written ("@/lib/utils#x/../version" names lib/version).
 */
const normalizeSpecifier = (specifier, literal = false) =>
  (literal ? specifier : stripSuffix(specifier)).replace(/\\/g, "/")

/**
 * The literal reading of a specifier that carries "?" or "#", or null when it
 * has neither or reads the same as the stripped one.
 */
const literalSpecifier = (rawSpecifier) => {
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
const rawLiteralSpecifier = (rawSpecifier) => literalSpecifier(rawSpecifier)

/** Drop trailing "/" characters, keeping a lone root "/". */
const stripTrailingSlashes = (value) => {
  const stripped = value.replace(/\/+$/, "")
  return stripped === "" && value !== "" ? "/" : stripped
}

/**
 * The path a specifier names once "." and ".." segments are resolved and
 * trailing "/" characters are dropped, as resolvers normalise the path before
 * looking it up: "@/lib/utils#x/../version/.", ".../version/nested/.." and
 * ".../version/./" all name lib/version. Only used to classify the path, never
 * to look it up, so the alias prefix stays intact for mapping.
 */
const resolvedSpecifierPath = (specifier, literal = false) =>
  stripTrailingSlashes(path.posix.normalize(normalizeSpecifier(specifier, literal)))

/** Paths that name a directory itself: ".", "..", "/", "./" and "../" forms. */
const DIRECTORY_PATH = /^(?:\.{1,2}(?:\/\.\.)*(?:\/\.)?|\/|\.)$/

/**
 * Whether ".", ".." or "/" segments make a specifier name a directory, while
 * the resolved path names a file or folder by name, as in "@/lib/tfl/client/."
 * or "@/lib/tfl/client/nested/..". A query or hash is dropped first, so
 * "@/lib/tfl/client/.#frag" counts too. A relative specifier that ends in "/"
 * names only the directory's index, as in "../lib/shadow/", so it does not.
 */
const namesResolvedPath = (specifier) => {
  const clean = normalizeSpecifier(specifier)
  if (!isDirectorySpecifier(clean)) return false
  if (clean.endsWith("/") && isRelativeSpecifier(clean)) return false
  return !DIRECTORY_PATH.test(resolvedSpecifierPath(clean))
}

/**
 * Whether a literal reading, where "?" and "#" are path characters, is
 * directory-shaped: it ends in "/", "/.", "/.." or "/./". TypeScript resolves
 * such a relative reading to the directory's index, as in
 * "../../../lib/utils#x/../inverse/", and an alias reading can reach it too.
 */
const literalNamesDirectory = (literal) => {
  const clean = normalizeSpecifier(literal, true)
  if (!(clean.endsWith("/") || /(?:^|\/)\.\.?$/.test(clean))) return false
  return !DIRECTORY_PATH.test(resolvedSpecifierPath(clean, true))
}

/**
 * Specifiers that name a directory: ".", "..", a trailing "/", or a last
 * segment of "." or "..", as in "./folder/.". They resolve only to the
 * directory's index, never to a sibling file with the directory's name.
 */
const isDirectorySpecifier = (specifier, literal = false) => {
  const clean = normalizeSpecifier(specifier, literal)
  // A literal reading resolves "." and ".." first, and a trailing "/" does not
  // make it a directory: ".../version/./" and ".../version/" name lib/version.
  if (literal) return DIRECTORY_PATH.test(resolvedSpecifierPath(clean, true))
  return clean.endsWith("/") || /(?:^|\/)\.\.?$/.test(clean)
}

/** Relative specifiers, including the bare directory forms "." and "..". */
const isRelativeSpecifier = (specifier, literal = false) => {
  const clean = normalizeSpecifier(specifier, literal)
  return (
    clean === "." ||
    clean === ".." ||
    clean.startsWith("./") ||
    clean.startsWith("../")
  )
}

/** An emitted .js specifier can name the .ts source it was compiled from. */
const WRITTEN_TO_SOURCE = {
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
const localCandidates = (base) => {
  const written = base.match(/\.(?:[cm]?[jt]sx?)$/)?.[0]
  if (!written) return EXTENSIONS.map((ext) => base + ext)
  const stem = base.slice(0, -written.length)
  return WRITTEN_TO_SOURCE[written].map((ext) => stem + ext)
}

const toRepoPath = (absolute) =>
  path.relative(ROOT, absolute).split(path.sep).join("/")

/** Repo-relative path a local specifier points at, or null for a package. */
const localTarget = (filename, rawSpecifier, literal = false) => {
  const specifier = normalizeSpecifier(rawSpecifier, literal)
  let absolute
  if (specifier.startsWith("@/")) absolute = path.join(ROOT, specifier.slice(2))
  else if (isRelativeSpecifier(specifier, literal)) {
    absolute = path.resolve(path.dirname(filename), specifier)
  } else return null
  const rel = toRepoPath(absolute)
  // ".." itself is a parent path, not an escape from the repository.
  if (rel === "..") return rel
  return rel.startsWith("..") ? null : stripExtension(rel)
}

/**
 * Errors that mean a candidate cannot name a file at all: a NUL byte or a
 * path or segment longer than the filesystem allows. Speculative lookups of
 * query contents, such as "@/lib/utils?x=" followed by thousands of
 * characters, treat these as "no such file" instead of aborting the lint run.
 */
const isImpossiblePath = (error) =>
  error?.code === "ERR_INVALID_ARG_VALUE" || error?.code === "ENAMETOOLONG"

const isFile = (candidate) => {
  if (candidate.includes("\0")) return false
  try {
    return fs.statSync(candidate).isFile()
  } catch (error) {
    if (isMissing(error) || isImpossiblePath(error)) return false
    throw error
  }
}

/** Like localTarget, but follows the file on disk so ./x finds x/index.ts. */
const resolvedTarget = (filename, specifier, literal = false) => {
  const target = localTarget(filename, specifier, literal)
  if (target === null) return null
  const written = normalizeSpecifier(specifier, literal)
  if (isDirectorySpecifier(written, literal)) {
    const base = path.join(ROOT, target)
    for (const ext of EXTENSIONS.slice(1)) {
      if (isFile(path.join(base, "index" + ext))) {
        return stripExtension(toRepoPath(path.join(base, "index" + ext)))
      }
    }
    return target
  }
  const emitted = written.match(/\.(?:js|jsx|mjs|cjs)$/)?.[0]
  const bases = [path.join(ROOT, target)]
  if (emitted) {
    // localTarget already dropped the extension; probe from the written name too.
    bases.unshift(path.join(ROOT, stripExtension(target) + emitted))
  }
  for (const base of bases) {
    for (const candidate of localCandidates(base)) {
      if (isFile(candidate)) return stripExtension(toRepoPath(candidate))
    }
  }
  const base = path.join(ROOT, target)
  for (const ext of EXTENSIONS.slice(1)) {
    if (isFile(path.join(base, "index" + ext))) {
      return stripExtension(toRepoPath(path.join(base, "index" + ext)))
    }
  }
  return target
}

const NODE_BUILTINS = new Set(
  builtinModules.flatMap((name) => {
    const bare = name.replace(/^node:/, "")
    return [bare, "node:" + bare]
  })
)

/** Node builtins, with or without the node: prefix, including subpaths such as fs/promises. */
const isNodeBuiltin = (specifier) =>
  specifier.startsWith("node:") ||
  NODE_BUILTINS.has(specifier) ||
  NODE_BUILTINS.has(specifier.split("/")[0] ?? "")

/** Next.js modules that only run on the server. */
const NEXT_SERVER_ONLY =
  /^(?:server-only|next\/(?:headers|server|cache|og)|flags\/next)(?:\/|$)/

const isServerPackage = (rawSpecifier) => {
  const specifier = stripExtension(normalizeSpecifier(rawSpecifier))
  return (
    isNodeBuiltin(specifier) || NEXT_SERVER_ONLY.test(specifier) || /^redis(?:\/|$)/.test(specifier)
  )
}

const SOURCE_FILE = /\.(?:[cm]?[jt]sx?)$/
// Build output, scratch folders and hidden folders such as the boundary
// tests' own temp directories are not repository source.
const SKIP_DIRS = new Set(["node_modules", ".next", "dist", "build", "coverage", "out", "reference"])
// Hidden folders and local scratch folders whose names start with an underscore.
const skipDir = (name) => /^[._]/.test(name) || SKIP_DIRS.has(name)

const sourceFiles = (dir, out = []) => {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    if (isMissing(error)) return out
    throw error
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!skipDir(entry.name)) sourceFiles(full, out)
    } else if (SOURCE_FILE.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      out.push(full)
    }
  }
  return out
}

const scriptKind = (file) =>
  file.endsWith(".tsx") || file.endsWith(".jsx")
    ? ts.ScriptKind.TSX
    : /\.[cm]?js$/.test(file)
      ? ts.ScriptKind.JS
      : ts.ScriptKind.TS

const unwrapExpression = (node) => {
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
const isRequireCallee = (callee) => {
  const inner = unwrapExpression(callee)
  return ts.isIdentifier(inner) && inner.text === "require"
}

const literalText = (node) =>
  node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null

const directiveOf = (sourceFile) => {
  for (const statement of sourceFile.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break
    const text = statement.expression.text
    if (text === "use client" || text === "use server") return text
  }
  return null
}

/** Runtime import specifiers of a parsed file; erased type-only imports are left out. */
const runtimeSpecifiers = (sourceFile) => {
  const out = []
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause
      const namedOnly =
        clause &&
        !clause.name &&
        clause.namedBindings &&
        ts.isNamedImports(clause.namedBindings) &&
        clause.namedBindings.elements.length > 0 &&
        clause.namedBindings.elements.every((element) => element.isTypeOnly)
      if (!clause?.isTypeOnly && !namedOnly) {
        const text = literalText(node.moduleSpecifier)
        if (text) out.push(text)
      }
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const namedOnly =
        node.exportClause &&
        ts.isNamedExports(node.exportClause) &&
        node.exportClause.elements.length > 0 &&
        node.exportClause.elements.every((element) => element.isTypeOnly)
      if (!node.isTypeOnly && !namedOnly) {
        const text = literalText(node.moduleSpecifier)
        if (text) out.push(text)
      }
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      !node.isTypeOnly &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      const text = literalText(node.moduleReference.expression)
      if (text) out.push(text)
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword || isRequireCallee(node.expression))
    ) {
      // Same unwrapping as the ESLint visitor: import(("node:fs")), "node:fs" as const, and so on.
      const text = literalText(unwrapExpression(node.arguments[0]))
      if (text) out.push(text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return out
}

/** File on disk a local specifier names, as an absolute path, or null. */
const localFile = (
  fromFile,
  rawSpecifier,
  literal = false,
  includeAssets = false,
  resolvedPath = false,
  indexOnly = false
) => {
  const specifier = normalizeSpecifier(rawSpecifier, literal)
  const bases = []
  if (specifier.startsWith("@/")) {
    const rest = specifier.slice(2)
    // tsconfig maps @/components/tfl/* to registry/tfl/* first.
    if (rest.startsWith("components/tfl/")) {
      bases.push(path.join(ROOT, "registry/tfl", rest.slice("components/tfl/".length)))
    }
    bases.push(path.join(ROOT, rest))
  } else if (isRelativeSpecifier(specifier, literal)) {
    bases.push(path.resolve(path.dirname(fromFile), specifier))
  } else return null
  const directoryOnly = !resolvedPath && isDirectorySpecifier(specifier, literal)
  // path.join keeps a trailing "/", which would turn base + ".ts" into "version/.ts".
  const withoutTrailingSlash = (base) =>
    base.length > 1 && base.endsWith("/") ? base.replace(/\/+$/, "") || "/" : base
  // Registry imports may name assets, so their directory index lookup includes
  // index.json and index.css as well as source files.
  const indexExtensions = includeAssets ? EXTENSIONS.slice(1) : EXTENSIONS.slice(1, -2)
  for (const joined of bases) {
    const base = withoutTrailingSlash(joined)
    if (!directoryOnly && !indexOnly) {
      for (const candidate of localCandidates(base)) {
        if ((includeAssets || SOURCE_FILE.test(candidate)) && isFile(candidate)) return candidate
      }
    }
    for (const ext of indexExtensions) {
      if (isFile(path.join(base, "index" + ext))) return path.join(base, "index" + ext)
    }
  }
  return null
}

/**
 * The file a specifier names when "?" and "#" are read as path characters, if
 * that file exists and differs from the file the stripped specifier names.
 * Resolvers try the request as written before its query or fragment reading.
 */
const literalFile = (fromFile, rawSpecifier) => {
  const literal = rawLiteralSpecifier(rawSpecifier)
  if (literal === null) return null
  const file = localFile(fromFile, literal, true)
  return file && file !== localFile(fromFile, rawSpecifier) ? file : null
}

/** The file a directory-like specifier names once its path is resolved, or null. */
const resolvedPathFile = (fromFile, rawSpecifier) =>
  namesResolvedPath(rawSpecifier) ? localFile(fromFile, rawSpecifier, false, false, true) : null

/** The directory index a literal directory-shaped reading can reach, or null. */
const literalIndexFile = (fromFile, rawSpecifier, includeAssets = false) => {
  const literal = rawLiteralSpecifier(rawSpecifier)
  if (literal === null || !literalNamesDirectory(literal)) return null
  return localFile(fromFile, literal, true, includeAssets, false, true)
}

/**
 * Files on disk a local specifier can name: its stripped reading, its literal
 * one, and the file a plain directory-like specifier reaches once resolved.
 */
const localFiles = (fromFile, rawSpecifier) => {
  const files = []
  const file = localFile(fromFile, rawSpecifier)
  if (file) files.push(file)
  const literal = literalFile(fromFile, rawSpecifier)
  if (literal) files.push(literal)
  const resolved = resolvedPathFile(fromFile, rawSpecifier)
  if (resolved && !files.includes(resolved)) files.push(resolved)
  const index = literalIndexFile(fromFile, rawSpecifier)
  if (index && !files.includes(index)) files.push(index)
  return files
}

const knownServerOnly = (target) =>
  /^lib\/redis$/.test(target) ||
  /^lib\/landing\/(?:font-metrics|tagline-gate|hero-precompute)$/.test(target) ||
  target === "lib/tfl/homepage-live/fixture" ||
  // Server operations that read a secret or call a server-only upstream
  // without importing a Node builtin, so the graph cannot find them itself.
  /^lib\/tfl\/(?:fresh-arrivals|santander-ebikes|observatory\/(?:cron-auth|email))$/.test(
    target
  ) ||
  // lib/dev is server-side tooling, except the browser-safe graph constants.
  (/^lib\/dev(?:\/|$)/.test(target) && target !== "lib/dev/component-graph/types")

/**
 * Repo files that client code cannot bundle: they import a Node builtin or a
 * Next server-only module, directly or through other files. A "use server"
 * file is a Server Action boundary, which client code may import.
 */
const serverGraph = (() => {
  const modules = new Map()
  // Every repository source file joins the graph, scripts/ and other folders
  // included, because the @/ alias can reach any of them.
  const serverOnly = new Set()
  let dirty = true
  for (const file of sourceFiles(ROOT)) loadModule(file)
  function loadModule(file) {
    if (modules.has(file)) return
    let text
    try {
      text = fs.readFileSync(file, "utf8")
    } catch (error) {
      // Another test run may remove its own temp file between listing and reading.
      if (isMissing(error)) return
      throw error
    }
    const sourceFile = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file))
    modules.set(file, {
      directive: directiveOf(sourceFile),
      specifiers: runtimeSpecifiers(sourceFile),
    })
    dirty = true
  }

  /** Load a module outside the scanned folders, such as a hidden temp directory, with its dependencies. */
  function loadReachable(file, seen = new Set()) {
    if (seen.has(file)) return
    seen.add(file)
    loadModule(file)
    for (const specifier of modules.get(file)?.specifiers ?? []) {
      for (const target of localFiles(file, specifier)) loadReachable(target, seen)
    }
  }

  function propagate() {
    while (dirty) {
      dirty = false
      serverOnly.clear()
      for (const [file, info] of modules) {
        if (knownServerOnly(stripExtension(toRepoPath(file)))) serverOnly.add(file)
        // lib/tfl/client builds the site's TflClient from TFL_APP_KEY.
        else if (stripExtension(toRepoPath(file)) === "lib/tfl/client") serverOnly.add(file)
        else if (info.specifiers.some(isServerPackage)) serverOnly.add(file)
      }
      let changed = true
      while (changed) {
        changed = false
        for (const [file, info] of modules) {
          if (serverOnly.has(file) || info.directive === "use server") continue
          for (const specifier of info.specifiers) {
            for (const target of localFiles(file, specifier)) {
              if (!modules.has(target)) loadReachable(target)
              if (serverOnly.has(target) && modules.get(target)?.directive !== "use server") {
                serverOnly.add(file)
                changed = true
                break
              }
            }
            if (serverOnly.has(file)) break
          }
        }
      }
    }
  }

  return {
    isServerOnlyFile(file) {
      if (!modules.has(file)) loadReachable(file)
      propagate()
      return serverOnly.has(file) && modules.get(file)?.directive !== "use server"
    },
  }
})()

const isServerOnlyReading = (filename, specifier, client, literal) => {
  const bare = stripExtension(specifier)
  if (isNodeBuiltin(bare) || bare === "server-only" || /^redis(?:\/|$)/.test(bare)) {
    return true
  }
  if (client && NEXT_SERVER_ONLY.test(bare)) return true
  const target = resolvedTarget(filename, specifier, literal)
  if (target === null) return false
  if (knownServerOnly(target)) return true
  if (!client) return false
  const file = localFile(filename, specifier, literal)
  if (!file) return false
  return serverGraph.isServerOnlyFile(file)
}

const isServerOnly = (filename, rawSpecifier, client) => {
  if (isServerOnlyReading(filename, normalizeSpecifier(rawSpecifier), client, false)) return true
  // TypeScript can resolve "?" and "#" as path characters, so a literal reading
  // that names an existing file counts too.
  const literal = rawLiteralSpecifier(rawSpecifier)
  if (
    literal !== null &&
    localFile(filename, literal, true) !== null &&
    isServerOnlyReading(filename, literal, client, true)
  ) {
    return true
  }
  // "@/lib/tfl/client/." is a directory specifier, but resolvers reach
  // lib/tfl/client.ts through it, so check the file at the resolved path too.
  const candidates = []
  if (namesResolvedPath(rawSpecifier)) {
    candidates.push(localFile(filename, rawSpecifier, false, false, true))
  }
  // A literal directory-shaped reading can reach the directory's index, which
  // a sibling file with the directory's name would otherwise hide.
  candidates.push(literalIndexFile(filename, rawSpecifier))
  return candidates.some((file) => {
    if (!file) return false
    if (knownServerOnly(stripExtension(toRepoPath(file)))) return true
    return client && serverGraph.isServerOnlyFile(file)
  })
}

const registry = JSON.parse(fs.readFileSync(path.join(ROOT, "registry.json"), "utf8"))
const registryItems = registry.items ?? []
const itemsByName = new Map(registryItems.map((item) => [item.name, item]))

const dependencyName = (dep) => dep.match(/\/r\/([^./]+)\.json$/)?.[1]

const installedPath = (file) => moduleKey(file.target ?? file.path)

/** Installed paths an item and its registryDependencies copy into a consumer. */
const providedBy = (name, seen = new Set()) => {
  if (seen.has(name)) return []
  seen.add(name)
  const item = itemsByName.get(name)
  if (!item) return []
  const out = []
  for (const file of item.files ?? []) out.push(installedPath(file))
  for (const dep of item.registryDependencies ?? []) {
    const child = dependencyName(dep)
    if (child) out.push(...providedBy(child, seen))
  }
  return out
}

const allShipped = new Set(registryItems.flatMap((item) => providedBy(item.name)))

/** Source path -> path the file is installed at in a consumer. */
const installedBySource = new Map()
for (const item of registryItems) {
  for (const file of item.files ?? []) {
    installedBySource.set(moduleKey(file.path), installedPath(file))
  }
}

const ownersOf = (repoPath) =>
  registryItems.filter((item) =>
    (item.files ?? []).some((file) => moduleKey(file.path) === repoPath)
  )

/**
 * shadcn primitives a consumer gets from the item's bare registryDependencies
 * ("skeleton", "button"), directly or through an owned dependency. Other
 * components/ui files, such as the app's folder-tabs helper, are not installed.
 */
const uiDependenciesOf = (name, seen = new Set()) => {
  if (seen.has(name)) return []
  seen.add(name)
  const item = itemsByName.get(name)
  if (!item) return []
  const out = []
  for (const dep of item.registryDependencies ?? []) {
    const child = dependencyName(dep)
    if (child) out.push(...uiDependenciesOf(child, seen))
    else if (!dep.includes("/") && !dep.startsWith("http")) out.push("components/ui/" + dep)
  }
  return out
}

const allUiDependencies = new Set(registryItems.flatMap((item) => uiDependenciesOf(item.name)))

/**
 * shadcn primitives imported by registry/ files that no item ships, such as
 * the site-only bus-arrivals.tsx. They are never installed from this repo.
 */
const UNSHIPPED_FILE_UI = new Set(["components/ui/input", "components/ui/label"])

const isRegistryAllowed = (target, owners) => {
  if (target === "lib/utils") return true
  if (!target.startsWith("components/ui/")) return false
  if (owners.length === 0) return allUiDependencies.has(target) || UNSHIPPED_FILE_UI.has(target)
  return owners.every((owner) => uiDependenciesOf(owner.name).includes(target))
}

/** Directory index path for a normalised consumer-relative path. */
const indexCandidate = (landedPath) => {
  const clean = landedPath.replace(/\/+$/, "")
  return clean === "" || clean === "." ? "index" : `${clean}/index`
}

/**
 * Normalise ./ and ../ segments in a consumer-relative path. Leading ..
 * segments that climb above the consumer's project root are kept so the caller
 * can reject them.
 */
const normalizeConsumerPath = (rawPath) => {
  const parts = []
  for (const part of rawPath.split("/")) {
    if (part === "" || part === ".") continue
    if (part === "..") {
      if (parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop()
      else parts.push(part)
    } else parts.push(part)
  }
  return parts.join("/")
}

/**
 * A directory specifier such as ".", "..", "./" or "./folder/." names only
 * the directory's index, so it is shipped only when that index is. Ordinary
 * file lookup uses moduleKey (so inside.js matches inside.ts), while directory
 * index lookup keeps the written name (so inside.js never falls back to
 * inside/index.ts).
 */
const resolvesToProvided = (provided, landedPath, directoryOnly) =>
  directoryOnly
    ? provided.has(indexCandidate(landedPath))
    : provided.has(moduleKey(landedPath)) || provided.has(indexCandidate(landedPath))

/**
 * A local import from registry/ must land, after installation, on a file its
 * item ships. Relative imports resolve from the importing file's installed
 * target, because registry/ files move to components/ when installed.
 */
const isUnshippedRegistryReading = (filename, rawSpecifier, literal, forceDirectory = false) => {
  const specifier = normalizeSpecifier(rawSpecifier, literal)
  const relative = isRelativeSpecifier(specifier, literal)
  if (!relative && !specifier.startsWith("@/")) return false
  const source = moduleKey(toRepoPath(filename))
  const owners = ownersOf(source)
  const directoryOnly = forceDirectory || isDirectorySpecifier(specifier, literal)
  // A relative import lands relative to where each owner installs the file, so
  // a source installed at different depths is checked once per owner.
  const installations =
    relative && owners.length > 0
      ? owners.map((owner) => ({
          owner,
          target: installedPath(
            (owner.files ?? []).find((entry) => moduleKey(entry.path) === source) ?? { path: source }
          ),
        }))
      : [{ owner: null, target: installedBySource.get(source) ?? source }]
  return installations.some(({ owner, target }) => {
    const rawLanded = relative ? `${path.posix.dirname(target)}/${specifier}` : specifier.slice(2)
    const landedPath = normalizeConsumerPath(rawLanded)
    // A local import that climbs above the consumer's project root cannot reach
    // a shipped file, whatever the repo path resolves to.
    if (landedPath === ".." || landedPath.startsWith("../")) return true
    const landedKey = moduleKey(landedPath)
    // Consumers have no registry/ folder: @/registry/... only resolves here.
    if (!relative && /^registry(?:\/|$)/.test(landedKey)) return true
    // A directory specifier names only the directory's index, so the lib/utils
    // and declared UI exemptions, which provide ordinary files, never apply.
    if (!directoryOnly && isRegistryAllowed(landedKey, owner ? [owner] : owners)) return false
    // Site-only registry/ files are never installed, so their alias imports
    // keep the original rule: app/, lib/dev and undeclared components/ui are blocked.
    if (!relative && owners.length === 0) {
      if (!directoryOnly && landedKey.startsWith("components/ui/")) return true
      return /^(?:app|lib\/dev)(?:\/|$)/.test(landedKey)
    }
    if (owner) return !resolvesToProvided(new Set(providedBy(owner.name)), landedPath, directoryOnly)
    if (owners.length === 0) return !resolvesToProvided(allShipped, landedPath, directoryOnly)
    return owners.some(
      (each) => !resolvesToProvided(new Set(providedBy(each.name)), landedPath, directoryOnly)
    )
  })
}

const isUnshippedRegistryImport = (filename, rawSpecifier) => {
  if (isUnshippedRegistryReading(filename, rawSpecifier, false)) return true
  // TypeScript can resolve "?" and "#" as path characters, so a literal reading
  // that names an existing file must be shipped too.
  // Registry files may import assets such as registry.json, so the literal
  // lookup here accepts any file, unlike the server graph's source-only lookup.
  const literal = rawLiteralSpecifier(rawSpecifier)
  if (literal === null) return false
  if (
    localFile(filename, literal, true, true) !== null &&
    isUnshippedRegistryReading(filename, literal, true)
  ) {
    return true
  }
  // A literal directory-shaped reading can reach the directory's index, so an
  // unshipped index counts even when a shipped sibling file has the same name.
  const index = literalIndexFile(filename, rawSpecifier, true)
  return index !== null && isUnshippedRegistryReading(filename, literal, true, true)
}

const WRAPPERS = new Set([
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSTypeAssertion",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSInstantiationExpression",
])

const unwrapEsNode = (node) => {
  let current = node
  while (current && WRAPPERS.has(current.type)) current = current.expression
  return current
}

const literalSource = (node) => {
  if (!node) return null
  if (WRAPPERS.has(node.type)) return literalSource(node.expression)
  if (node.type === "Literal" && typeof node.value === "string") return node.value
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0]?.value.cooked ?? null
  }
  return null
}

const isTypeOnly = (node) => {
  if (node.type === "ImportDeclaration") {
    if (node.importKind === "type") return true
    return (
      node.specifiers.length > 0 &&
      node.specifiers.every(
        (specifier) => specifier.type === "ImportSpecifier" && specifier.importKind === "type"
      )
    )
  }
  if (node.type === "ExportNamedDeclaration" || node.type === "ExportAllDeclaration") {
    if (node.exportKind === "type") return true
    return (
      node.type === "ExportNamedDeclaration" &&
      node.specifiers.length > 0 &&
      node.specifiers.every((specifier) => specifier.exportKind === "type")
    )
  }
  return false
}

const importsRule = {
  meta: {
    type: "problem",
    schema: [{ type: "object", properties: { mode: { enum: ["server", "registry"] } }, additionalProperties: false }],
  },
  create(context) {
    const mode = context.options[0]?.mode ?? "server"
    const filename = context.filename
    const rel = toRepoPath(filename)
    // Hooks and registry files ship to client bundles; components only when marked.
    let client = /^(?:hooks|registry)\//.test(rel)
    const check = (node, sourceNode, typeOnly) => {
      const specifier = literalSource(sourceNode)
      if (specifier === null) return
      if (mode === "registry" && isUnshippedRegistryImport(filename, specifier)) {
        context.report({ node, message: registryMessage })
      }
      if (!typeOnly && isServerOnly(filename, specifier, client)) {
        context.report({ node, message: serverMessage })
      }
    }
    return {
      Program: (program) => {
        if (!/^(?:hooks|registry)\//.test(rel)) client = hasUseClient(program)
      },
      ImportDeclaration: (node) => check(node, node.source, isTypeOnly(node)),
      ExportNamedDeclaration: (node) => node.source && check(node, node.source, isTypeOnly(node)),
      ExportAllDeclaration: (node) => node.source && check(node, node.source, isTypeOnly(node)),
      ImportExpression: (node) => check(node, node.source, false),
      TSImportType: (node) => {
        const argument = node.argument ?? node.source
        const literal = argument?.type === "TSLiteralType" ? argument.literal : argument
        if (literal) check(node, literal, true)
      },
      TSImportEqualsDeclaration: (node) =>
        node.moduleReference?.expression &&
        check(node, node.moduleReference.expression, node.importKind === "type"),
      CallExpression: (node) => {
        const callee = unwrapEsNode(node.callee)
        if (callee?.type === "Identifier" && callee.name === "require" && node.arguments[0]) {
          check(node, node.arguments[0], false)
        }
      },
    }
  },
}

const plugin = { rules: { imports: importsRule } }

const hasUseClient = (program) =>
  program.body.some(
    (statement) => statement.type === "ExpressionStatement" && statement.directive === "use client"
  )

const clientDirectiveRule = {
  meta: { type: "problem", schema: [] },
  create(context) {
    const inner = importsRule.create(
      Object.create(context, { options: { value: [{ mode: "server" }] } })
    )
    let client = false
    const guard = (visitor) => (node) => {
      if (client) visitor(node)
    }
    return {
      Program: (program) => {
        client = hasUseClient(program)
        inner.Program(program)
      },
      ImportDeclaration: guard(inner.ImportDeclaration),
      ExportNamedDeclaration: guard(inner.ExportNamedDeclaration),
      ExportAllDeclaration: guard(inner.ExportAllDeclaration),
      ImportExpression: guard(inner.ImportExpression),
      TSImportType: guard(inner.TSImportType),
      TSImportEqualsDeclaration: guard(inner.TSImportEqualsDeclaration),
      CallExpression: guard(inner.CallExpression),
    }
  },
}

const FILES = "{js,jsx,ts,tsx,mjs,mts}"

export const boundaries = [
  {
    files: [`components/**/*.${FILES}`, `hooks/**/*.${FILES}`],
    plugins: { boundaries: plugin },
    rules: { "boundaries/imports": ["error", { mode: "server" }] },
  },
  {
    files: [`registry/**/*.${FILES}`],
    plugins: { boundaries: plugin },
    rules: { "boundaries/imports": ["error", { mode: "registry" }] },
  },
  {
    files: [`app/**/*.${FILES}`, `lib/**/*.${FILES}`],
    plugins: { boundaries: { rules: { "client-directive": clientDirectiveRule } } },
    rules: { "boundaries/client-directive": "error" },
  },
]
