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

const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".json", ".css"]

const stripExtension = (value) => value.replace(/\.(?:[cm]?[jt]sx?|json|css)$/, "")

/** Drop a bundler query or hash, as in "./styles.css?raw". */
const stripSuffix = (specifier) => specifier.replace(/[?#].*$/, "")

/** An emitted .js specifier can name the .ts source it was compiled from. */
const EMITTED_TO_SOURCE = {
  ".js": [".ts", ".tsx", ".mjs", ".cjs"],
  ".jsx": [".tsx"],
  ".mjs": [".mts"],
  ".cjs": [".cts"],
}

/** Files a local specifier can name: the path as written, then its TypeScript source. */
const localCandidates = (base) => {
  const emitted = base.match(/\.(?:js|jsx|mjs|cjs)$/)?.[0]
  if (!emitted) return EXTENSIONS.map((ext) => base + ext)
  const stem = base.slice(0, -emitted.length)
  return [base, ...EMITTED_TO_SOURCE[emitted].map((ext) => stem + ext)]
}

const toRepoPath = (absolute) =>
  path.relative(ROOT, absolute).split(path.sep).join("/")

/** Repo-relative path a local specifier points at, or null for a package. */
const localTarget = (filename, rawSpecifier) => {
  const specifier = stripSuffix(rawSpecifier)
  let absolute
  if (specifier.startsWith("@/")) absolute = path.join(ROOT, specifier.slice(2))
  else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    absolute = path.resolve(path.dirname(filename), specifier)
  } else return null
  const rel = toRepoPath(absolute)
  return rel.startsWith("..") ? null : stripExtension(rel)
}

const isFile = (candidate) => {
  try {
    return fs.statSync(candidate).isFile()
  } catch {
    return false
  }
}

/** Like localTarget, but follows the file on disk so ./x finds x/index.ts. */
const resolvedTarget = (filename, specifier) => {
  const target = localTarget(filename, specifier)
  if (target === null) return null
  const written = stripSuffix(specifier)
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
  const specifier = stripExtension(stripSuffix(rawSpecifier))
  return (
    isNodeBuiltin(specifier) || NEXT_SERVER_ONLY.test(specifier) || /^redis(?:\/|$)/.test(specifier)
  )
}

const SOURCE_FILE = /\.(?:[cm]?[jt]sx?)$/
const SKIP_DIRS = new Set(["node_modules", ".next"])

const sourceFiles = (dir, out = []) => {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) sourceFiles(full, out)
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
const localFile = (fromFile, rawSpecifier) => {
  const specifier = stripSuffix(rawSpecifier)
  const bases = []
  if (specifier.startsWith("@/")) {
    const rest = specifier.slice(2)
    // tsconfig maps @/components/tfl/* to registry/tfl/* first.
    if (rest.startsWith("components/tfl/")) {
      bases.push(path.join(ROOT, "registry/tfl", rest.slice("components/tfl/".length)))
    }
    bases.push(path.join(ROOT, rest))
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    bases.push(path.resolve(path.dirname(fromFile), specifier))
  } else return null
  for (const base of bases) {
    for (const candidate of localCandidates(base)) {
      if (SOURCE_FILE.test(candidate) && isFile(candidate)) return candidate
    }
    for (const ext of EXTENSIONS.slice(1, 6)) {
      if (isFile(path.join(base, "index" + ext))) return path.join(base, "index" + ext)
    }
  }
  return null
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
  // Root modules such as proxy.ts, next.config.ts and flags.ts can be imported
  // by alias too, so they join the graph.
  const rootFiles = fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() && SOURCE_FILE.test(entry.name) && !entry.name.endsWith(".d.ts")
    )
    .map((entry) => path.join(ROOT, entry.name))
  const files = [
    ...rootFiles,
    ...["app", "lib", "components", "hooks", "registry"].flatMap((dir) =>
      sourceFiles(path.join(ROOT, dir))
    ),
  ]
  for (const file of files) {
    const sourceFile = ts.createSourceFile(
      file,
      fs.readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      scriptKind(file)
    )
    modules.set(file, {
      directive: directiveOf(sourceFile),
      specifiers: runtimeSpecifiers(sourceFile),
    })
  }
  const serverOnly = new Set()
  for (const [file, info] of modules) {
    if (knownServerOnly(stripExtension(toRepoPath(file)))) serverOnly.add(file)
    else if (info.specifiers.some(isServerPackage)) serverOnly.add(file)
  }
  let changed = true
  while (changed) {
    changed = false
    for (const [file, info] of modules) {
      if (serverOnly.has(file) || info.directive === "use server") continue
      for (const specifier of info.specifiers) {
        const target = localFile(file, specifier)
        if (target && serverOnly.has(target) && modules.get(target)?.directive !== "use server") {
          serverOnly.add(file)
          changed = true
          break
        }
      }
    }
  }
  return { modules, serverOnly }
})()

const isServerOnly = (filename, rawSpecifier, client) => {
  const specifier = stripSuffix(rawSpecifier)
  const bare = stripExtension(specifier)
  if (isNodeBuiltin(bare) || bare === "server-only" || /^redis(?:\/|$)/.test(bare)) {
    return true
  }
  if (client && NEXT_SERVER_ONLY.test(bare)) return true
  const target = resolvedTarget(filename, specifier)
  if (target === null) return false
  if (knownServerOnly(target)) return true
  // lib/tfl/client builds the site's TflClient from TFL_APP_KEY. Only a direct
  // import is flagged: lib/tfl/brand.ts re-exports lib/tfl/line-spine, which
  // imports it, so seeding the graph would flag client demos that use TFL_BLUE.
  if (client && target === "lib/tfl/client") return true
  if (!client) return false
  const file = localFile(filename, specifier)
  if (!file) return false
  return (
    serverGraph.serverOnly.has(file) && serverGraph.modules.get(file)?.directive !== "use server"
  )
}

const registry = JSON.parse(fs.readFileSync(path.join(ROOT, "registry.json"), "utf8"))
const registryItems = registry.items ?? []
const itemsByName = new Map(registryItems.map((item) => [item.name, item]))

const dependencyName = (dep) => dep.match(/\/r\/([^./]+)\.json$/)?.[1]

const installedPath = (file) => stripExtension(file.target ?? file.path)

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
    installedBySource.set(stripExtension(file.path), installedPath(file))
  }
}

const ownersOf = (repoPath) =>
  registryItems.filter((item) =>
    (item.files ?? []).some((file) => stripExtension(file.path) === repoPath)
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

const resolvesToProvided = (provided, installedTarget) =>
  provided.has(installedTarget) ||
  provided.has(installedTarget + "/index")

/**
 * A local import from registry/ must land, after installation, on a file its
 * item ships. Relative imports resolve from the importing file's installed
 * target, because registry/ files move to components/ when installed.
 */
const isUnshippedRegistryImport = (filename, specifier) => {
  const relative = specifier.startsWith("./") || specifier.startsWith("../")
  if (!relative && !specifier.startsWith("@/")) return false
  const source = stripExtension(toRepoPath(filename))
  const owners = ownersOf(source)
  if (!relative) {
    const target = resolvedTarget(filename, specifier)
    if (target === null || isRegistryAllowed(target, owners)) return false
    // A components/ui alias that is not a declared shadcn dependency is unshipped.
    if (target.startsWith("components/ui/")) return true
    // Alias imports keep the original rule: app/ and lib/dev are never shipped.
    if (/^(?:app|lib\/dev)(?:\/|$)/.test(target)) return true
    // Consumers have no registry/ folder: @/registry/... only resolves here.
    return /^registry(?:\/|$)/.test(stripExtension(specifier.slice(2)))
  }
  const installedImporter = installedBySource.get(source) ?? source
  const landed = stripExtension(
    path.posix.normalize(path.posix.join(path.posix.dirname(installedImporter), specifier))
  )
  if (isRegistryAllowed(landed, owners)) return false
  if (owners.length === 0) return !resolvesToProvided(allShipped, landed)
  return owners.some((owner) => !resolvesToProvided(new Set(providedBy(owner.name)), landed))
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
