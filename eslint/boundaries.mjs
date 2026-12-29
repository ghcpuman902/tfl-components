import fs from "node:fs"
import { isBuiltin } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const registryMessage =
  "registry/ files may only import files the registry ships, including registry/, lib/tfl, components/ui and lib/utils. Fix: ship the shared code with the registry item or pass it as a prop."
const serverMessage =
  "Server-only modules belong in server code: app/ server components and route handlers, or a \"use server\" action such as lib/tfl/actions.ts. Fix: move the server work there and pass the result to client code, or call it through a Server Action."
const specifierMessage =
  "Import specifiers must be plain paths such as ./name, ../name, @/name or a package name. Fix: remove any query string, fragment, backslash, trailing slash or redundant path segment."
const ambiguityMessage =
  "This import matches more than one file, so TypeScript and the bundler may load different ones. Fix: rename or remove one of the files sharing this module path."

const SEGMENT = String.raw`[\w-]+(?:\.[\w-]+)*`
const PATH = `${SEGMENT}(?:/${SEGMENT})*`
const SPECIFIER = new RegExp(String.raw`^(?:(?:\./|(?:\.\./)+|@/|node:|@${SEGMENT}/)?${PATH})$`)
const LOCAL = /^(?:@\/|\.\.?\/)/
const SOURCE = /\.(?:[cm]?[jt]sx?)$/
const DECLARATION = /\.d\.[cm]?ts$/
const isDeclarationPair = (a, b) =>
  DECLARATION.test(a) !== DECLARATION.test(b) &&
  path.dirname(a) === path.dirname(b) &&
  moduleName(a) === moduleName(b)
const moduleName = (file) => path.basename(file).replace(DECLARATION, "").replace(SOURCE, "")
const ASSET = /\.(?:css|mdx?|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf)$/
const NEXT_SERVER_ONLY = /^(?:server-only|next\/(?:headers|server|cache|og)|flags\/next)(?:\/|$)/

const isPlainSpecifier = (specifier) => SPECIFIER.test(specifier)

const posix = (value) => value.split(path.sep).join("/")
const stem = (value) => value.replace(SOURCE, "")

const knownServerOnly = (target) =>
  /^lib\/(?:redis|landing\/(?:font-metrics|tagline-gate|hero-precompute))$/.test(target) ||
  /^lib\/tfl\/(?:homepage-live\/fixture|fresh-arrivals|santander-ebikes|observatory\/(?:cron-auth|email))$/.test(
    target
  ) ||
  // lib/dev is server-side tooling, except the browser-safe graph constants.
  (/^lib\/dev(?:\/|$)/.test(target) && target !== "lib/dev/component-graph/types")

const packageName = (specifier) => specifier.replace(/\.js$/, "")
const isNodePackage = (specifier) =>
  specifier.startsWith("node:") || isBuiltin(specifier) || /^(?:server-only|redis)(?:\/|$)/.test(specifier)
const isServerPackage = (specifier) =>
  isNodePackage(packageName(specifier)) || NEXT_SERVER_ONLY.test(packageName(specifier))

const unwrap = (node) => {
  while (
    node &&
    (ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node))
  ) {
    node = node.expression
  }
  return node
}

const allTypes = (elements) => elements.length > 0 && elements.every((element) => element.isTypeOnly)

/** Every literal module specifier in a file, and the file's directive. */
const readImports = (fileName, source) => {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, false)
  let directive = null
  for (const statement of sourceFile.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break
    const text = statement.expression.text
    if (text === "use client" || text === "use server") {
      directive = text
      break
    }
  }
  const imports = []
  const add = (node, literal, typeOnly = false) => {
    const inner = unwrap(literal)
    if (!inner || !(ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner))) return
    imports.push({ specifier: inner.text, typeOnly, start: node.getStart(sourceFile), end: node.end })
  }
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause
      const named = clause && !clause.name && clause.namedBindings
      add(
        node,
        node.moduleSpecifier,
        Boolean(clause?.isTypeOnly || (named && ts.isNamedImports(named) && allTypes(named.elements)))
      )
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const clause = node.exportClause
      add(node, node.moduleSpecifier, node.isTypeOnly || Boolean(clause && ts.isNamedExports(clause) && allTypes(clause.elements)))
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      add(node, node.moduleReference.expression, node.isTypeOnly)
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node, node.argument.literal, true)
    } else if (ts.isCallExpression(node)) {
      const callee = unwrap(node.expression)
      if (
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === "require")
      ) {
        add(node, node.arguments[0])
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return { directive, imports }
}

const loadOptions = (root) => {
  const { config } = ts.readConfigFile(path.join(root, "tsconfig.json"), ts.sys.readFile)
  const { options } = ts.convertCompilerOptionsFromJson(config.compilerOptions, root)
  return { ...options, pathsBasePath: root }
}

/**
 * Resolves local specifiers with TypeScript. Returns the file TypeScript picks
 * and, when another file also matches, that second file.
 */
const createResolver = (root, options, host) => {
  const cache = ts.createModuleResolutionCache(root, (file) => file, options)
  const memo = new Map()
  const inside = (file) => {
    const rel = path.relative(root, file)
    return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel) && !rel.split(path.sep).includes("node_modules")
  }
  const lookup = (from, specifier, lookupHost, lookupCache) => {
    const found = ts.resolveModuleName(specifier, from, options, lookupHost, lookupCache).resolvedModule
    const file = found && path.resolve(found.resolvedFileName)
    return file && inside(file) ? file : null
  }
  const assetCandidates = (from, specifier) => {
    if (!specifier.startsWith("@/")) return [path.resolve(path.dirname(from), specifier)]
    const out = new Set()
    for (const [pattern, targets] of Object.entries(options.paths ?? {})) {
      const prefix = pattern.replace(/\*$/, "")
      if (!specifier.startsWith(prefix)) continue
      for (const target of targets) out.add(path.resolve(root, target.replace("*", specifier.slice(prefix.length))))
    }
    return [...out]
  }
  return (from, specifier) => {
    const key = `${path.dirname(from)}\0${specifier}`
    if (memo.has(key)) return memo.get(key)
    let files
    if (ASSET.test(specifier)) {
      files = assetCandidates(from, specifier).filter((file) => inside(file) && host.fileExists(file))
      const shadowed = lookup(from, specifier, host, cache)
      if (shadowed) files.push(shadowed)
    } else {
      const first = lookup(from, specifier, host, cache)
      files = first ? [first] : []
      if (first) {
        const hide = (shown) =>
          Object.assign(Object.create(host), {
            fileExists: (file) => !shown.includes(path.resolve(file)) && host.fileExists(file),
          })
        let second = lookup(from, specifier, hide([first]))
        if (second === first) second = null
        // A declaration file beside its implementation describes the same module.
        if (second && isDeclarationPair(first, second)) {
          files = [DECLARATION.test(first) ? second : first]
          const third = lookup(from, specifier, hide([first, second]))
          if (third && third !== first && third !== second) files.push(third)
        } else if (second) files.push(second)
      }
    }
    memo.set(key, files)
    return files
  }
}

const virtualHost = (root, files) => {
  const present = new Set(files.map((file) => path.join(root, file)))
  const dirs = new Set([root])
  for (const file of present) {
    for (let dir = path.dirname(file); !dirs.has(dir) && dir !== path.dirname(dir); dir = path.dirname(dir)) {
      dirs.add(dir)
    }
  }
  return {
    fileExists: (file) => present.has(path.resolve(file)),
    readFile: () => undefined,
    directoryExists: (dir) => dirs.has(path.resolve(dir)),
    getDirectories: () => [],
    realpath: (file) => file,
    getCurrentDirectory: () => root,
  }
}

const dependencyName = (dep) => dep.match(/\/r\/([^./]+)\.json$/)?.[1]
const installedPath = (file) => file.target ?? file.path

/** Site-only helpers that happen to live in a registry file list. */
const IGNORED_GAPS = new Set([
  "live-arrivals-board: lib/tfl/live-arrivals-action.ts needs lib/tfl/cached-stop-arrivals.ts",
])

/** shadcn primitives used by registry/ files that no item ships. */
const UNSHIPPED_FILE_UI = ["input", "label"]

export const createBoundaryChecker = (rootDir = ROOT) => {
  const root = path.resolve(rootDir)
  const options = loadOptions(root)
  const resolve = createResolver(root, options, ts.sys)
  const repoPath = (file) => posix(path.relative(root, file))

  const modules = new Map()
  const moduleFacts = (file) => {
    let facts = modules.get(file)
    if (facts) return facts
    facts = { server: false, action: false, deps: [] }
    modules.set(file, facts)
    if (!SOURCE.test(file) || /\.d\.[cm]?ts$/.test(file)) return facts
    const { directive, imports } = readImports(file, fs.readFileSync(file, "utf8"))
    if (directive === "use server") {
      facts.action = true
      return facts
    }
    const name = stem(repoPath(file))
    // lib/tfl/client builds the site's TflClient from TFL_APP_KEY.
    facts.server = knownServerOnly(name) || name === "lib/tfl/client"
    for (const { specifier, typeOnly } of imports) {
      if (typeOnly) continue
      if (!isPlainSpecifier(specifier)) facts.server = true
      else if (LOCAL.test(specifier)) {
        const found = resolve(file, specifier)
        if (found.length > 1) facts.server = true
        else if (found[0]) facts.deps.push(found[0])
      } else if (isServerPackage(specifier)) facts.server = true
    }
    return facts
  }

  const reach = new Map()
  const reachesServer = (start) => {
    if (reach.has(start)) return reach.get(start)
    const seen = new Set()
    const stack = [start]
    let found = false
    while (stack.length > 0 && !found) {
      const file = stack.pop()
      if (seen.has(file)) continue
      seen.add(file)
      const facts = moduleFacts(file)
      found = facts.server
      stack.push(...facts.deps)
    }
    reach.set(start, found)
    return found
  }

  const items = JSON.parse(fs.readFileSync(path.join(root, "registry.json"), "utf8")).items ?? []
  const byName = new Map(items.map((item) => [item.name, item]))

  const closure = (name, seen = new Set()) => {
    const item = byName.get(name)
    if (!item || seen.has(name)) return []
    seen.add(name)
    return [
      item,
      ...(item.registryDependencies ?? []).flatMap((dep) => {
        const child = dependencyName(dep)
        return child ? closure(child, seen) : []
      }),
    ]
  }
  const uiOf = (group) =>
    group.flatMap((item) =>
      (item.registryDependencies ?? [])
        .filter((dep) => !dep.includes("/") && !dep.startsWith("http"))
        .map((dep) => `components/ui/${dep}.tsx`)
    )

  // The consumer's project after installing: shipped files at their targets.
  const consumerRoot = path.join(root, "__consumer__")
  const consumerOptions = { ...options, baseUrl: undefined, paths: { "@/*": ["./*"] }, pathsBasePath: consumerRoot }
  const consumer = (group, extra = []) =>
    createResolver(
      consumerRoot,
      consumerOptions,
      virtualHost(consumerRoot, [
        ...group.flatMap((item) => (item.files ?? []).map(installedPath)),
        ...uiOf(group),
        "lib/utils.ts",
        ...extra,
      ])
    )
  const consumers = new Map(items.map((item) => [item.name, consumer(closure(item.name))]))
  const everything = consumer(
    items,
    UNSHIPPED_FILE_UI.map((name) => `components/ui/${name}.tsx`)
  )

  const installed = (resolver, target, specifier) => resolver(path.join(consumerRoot, target), specifier)

  const gapFor = (item, file, specifier) => {
    if (!isPlainSpecifier(specifier)) return `${item.name}: ${file.path} imports unsupported specifier ${JSON.stringify(specifier)}`
    if (!LOCAL.test(specifier)) return null
    const found = installed(consumers.get(item.name), installedPath(file), specifier)
    if (found.length === 1) return null
    if (found.length > 1) return `${item.name}: ${file.path} imports ambiguous ${specifier}`
    const [disk] = resolve(path.join(root, file.path), specifier)
    const message = disk
      ? `${item.name}: ${file.path} needs ${repoPath(disk)}`
      : `${item.name}: ${file.path} imports missing ${specifier}`
    return IGNORED_GAPS.has(message) ? null : message
  }

  const unownedAllowed = (source, specifier) => {
    // Unowned registry files are never installed, so read their relative imports where they live.
    if (specifier.startsWith(".")) {
      const found = resolve(path.join(root, source), specifier)
      if (found.length !== 1) return false
      const target = stem(repoPath(found[0]))
      specifier = `@/${target.replace(/^registry\/tfl\//, "components/tfl/")}`
    } else if (!specifier.startsWith("@/")) return installed(everything, source, specifier).length === 1
    const target = stem(specifier.slice(2))
    if (/^(?:app|registry|lib\/dev)(?:\/|$)/.test(target)) return false
    if (target.startsWith("components/ui/")) return installed(everything, source, specifier).length === 1
    return true
  }

  const registryAllowed = (source, specifier) => {
    const owners = items.flatMap((item) =>
      (item.files ?? []).filter((file) => file.path === source).map((file) => [item, file])
    )
    if (owners.length === 0) return unownedAllowed(source, specifier)
    return owners.every(([item, file]) => gapFor(item, file, specifier) === null)
  }

  const registryGaps = (extraSources = {}) => {
    const gaps = new Set()
    for (const item of items) {
      for (const file of item.files ?? []) {
        const abs = path.join(root, file.path)
        if (!fs.existsSync(abs)) {
          gaps.add(`${item.name}: missing source ${file.path}`)
          continue
        }
        if (!SOURCE.test(file.path)) continue
        const source = fs.readFileSync(abs, "utf8") + (extraSources[file.path] ?? "")
        for (const { specifier } of readImports(file.path, source).imports) {
          const gap = gapFor(item, file, specifier)
          if (gap) gaps.add(gap)
        }
      }
    }
    return [...gaps]
  }

  const rule = {
    meta: {
      type: "problem",
      schema: [
        {
          type: "object",
          properties: { mode: { enum: ["server", "registry", "directive"] } },
          additionalProperties: false,
        },
      ],
    },
    create(context) {
      const mode = context.options[0]?.mode ?? "server"
      const filename = path.resolve(context.filename)
      // Editors keep ESLint running while files change on disk, so each check reads everything fresh.
      const { checkFile } = createBoundaryChecker(root)
      for (const { start, end, message } of checkFile(filename, context.sourceCode.text, mode)) {
        context.report({
          loc: { start: context.sourceCode.getLocFromIndex(start), end: context.sourceCode.getLocFromIndex(end) },
          message,
        })
      }
      return {}
    },
  }

  /** Boundary violations in one file, as the ESLint rule reports them. */
  const checkFile = (filename, source, mode) => {
    const rel = repoPath(filename)
    const { directive, imports } = readImports(filename, source)
    const client = /^(?:hooks|registry)\//.test(rel) || directive === "use client"
    const checkServer = mode !== "directive" || client
    // Server files under app/ and lib/ are not boundary-checked.
    if (!checkServer) return []
    const violations = []
    const report = ({ start, end }, message) => violations.push({ start, end, message })
    for (const entry of imports) {
      const { specifier, typeOnly } = entry
      if (!isPlainSpecifier(specifier)) {
        report(entry, specifierMessage)
        continue
      }
      const local = LOCAL.test(specifier)
      if (mode === "registry" && local && !registryAllowed(rel, specifier)) report(entry, registryMessage)
      if (typeOnly) continue
      if (!local) {
        const name = packageName(specifier)
        if (isNodePackage(name) || (client && NEXT_SERVER_ONLY.test(name))) report(entry, serverMessage)
        continue
      }
      const found = resolve(filename, specifier)
      if (found.length > 1) report(entry, ambiguityMessage)
      else if (found[0]) {
        const known = knownServerOnly(stem(repoPath(found[0]))) && !moduleFacts(found[0]).action
        if (known || (client && reachesServer(found[0]))) report(entry, serverMessage)
      }
    }
    return violations
  }

  const plugin = { rules: { imports: rule } }
  const FILES = "{js,jsx,ts,tsx,mjs,mts}"
  const MODES = [
    [["components", "hooks"], "server"],
    [["registry"], "registry"],
    [["app", "lib"], "directive"],
  ]

  const config = MODES.map(([dirs, mode]) => ({
    files: dirs.map((dir) => `${dir}/**/*.${FILES}`),
    plugins: { boundaries: plugin },
    rules: { "boundaries/imports": ["error", { mode }] },
  }))

  const SOURCE_FILE = /\.(?:js|jsx|ts|tsx|mjs|mts)$/
  const sourceFiles = (dir) => {
    if (!fs.existsSync(dir)) return []
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sourceFiles(full)
      return entry.isFile() && SOURCE_FILE.test(entry.name) ? [full] : []
    })
  }

  /** Every boundary violation in the files the ESLint boundary rules cover, without ESLint. */
  const boundaryViolations = () =>
    MODES.flatMap(([dirs, mode]) =>
      dirs.flatMap((dir) =>
        sourceFiles(path.join(root, dir)).flatMap((file) => {
          const source = fs.readFileSync(file, "utf8")
          return checkFile(file, source, mode).map(({ start, message }) => {
            const before = source.slice(0, start).split("\n")
            return { file: repoPath(file), line: before.length, column: before.at(-1).length + 1, message }
          })
        })
      )
    )

  return { config, registryGaps, itemCount: items.length, boundaryViolations, checkFile }
}

export const boundaries = createBoundaryChecker().config
