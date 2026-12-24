import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const registryMessage =
  "registry/ files may only import files the registry ships, including registry/, lib/tfl, components/ui and lib/utils. Fix: ship the shared code with the registry item or pass it as a prop."
const serverMessage =
  "Server-only modules belong in server code: app/ server components and route handlers, or a \"use server\" action such as lib/tfl/actions.ts. Fix: move the server work there and pass the result to client code, or call it through a Server Action."

const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".json", ".css"]

const stripExtension = (value) => value.replace(/\.(?:[cm]?[jt]sx?|json|css)$/, "")

const toRepoPath = (absolute) =>
  path.relative(ROOT, absolute).split(path.sep).join("/")

/** Repo-relative path a local specifier points at, or null for a package. */
const localTarget = (filename, specifier) => {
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
  const base = path.join(ROOT, target)
  for (const ext of EXTENSIONS) {
    if (isFile(base + ext)) return stripExtension(toRepoPath(base + ext))
  }
  for (const ext of EXTENSIONS.slice(1)) {
    if (isFile(path.join(base, "index" + ext))) {
      return stripExtension(toRepoPath(path.join(base, "index" + ext)))
    }
  }
  return target
}

const NODE_BUILTINS =
  /^(?:node:|fs(?:\/|$)|path(?:\/|$)|crypto(?:\/|$)|child_process(?:\/|$))/

const isServerOnly = (filename, specifier) => {
  if (NODE_BUILTINS.test(specifier) || specifier === "server-only" || /^redis(?:\/|$)/.test(specifier)) {
    return true
  }
  const target = resolvedTarget(filename, specifier)
  if (target === null) return false
  if (/^lib\/redis$/.test(target)) return true
  if (/^lib\/landing\/(?:font-metrics|tagline-gate)$/.test(target)) return true
  if (target === "lib/tfl/homepage-live/fixture") return true
  // lib/dev is server-side tooling, except the browser-safe graph constants.
  if (/^lib\/dev(?:\/|$)/.test(target) && target !== "lib/dev/component-graph/types") return true
  return false
}

const registry = JSON.parse(fs.readFileSync(path.join(ROOT, "registry.json"), "utf8"))
const registryItems = registry.items ?? []
const itemsByName = new Map(registryItems.map((item) => [item.name, item]))

const dependencyName = (dep) => dep.match(/\/r\/([^./]+)\.json$/)?.[1]

const providedBy = (name, seen = new Set()) => {
  if (seen.has(name)) return []
  seen.add(name)
  const item = itemsByName.get(name)
  if (!item) return []
  const out = []
  for (const file of item.files ?? []) {
    out.push(stripExtension(file.path))
    if (file.target) out.push(stripExtension(file.target))
  }
  for (const dep of item.registryDependencies ?? []) {
    const child = dependencyName(dep)
    if (child) out.push(...providedBy(child, seen))
  }
  return out
}

const allShipped = new Set(registryItems.flatMap((item) => providedBy(item.name)))

const ownersOf = (repoPath) =>
  registryItems.filter((item) =>
    (item.files ?? []).some((file) => stripExtension(file.path) === repoPath)
  )

const isRegistryAllowed = (target) =>
  target === "lib/utils" || target.startsWith("components/ui/")

/** A relative import from registry/ must land on a file its item ships. */
const isUnshippedRegistryImport = (filename, specifier) => {
  const relative = specifier.startsWith("./") || specifier.startsWith("../")
  if (!relative && !specifier.startsWith("@/")) return false
  const target = resolvedTarget(filename, specifier)
  if (target === null || isRegistryAllowed(target)) return false
  // Alias imports keep the original rule: app/ and lib/dev are never shipped.
  if (!relative) return /^(?:app|lib\/dev)(?:\/|$)/.test(target)
  const owners = ownersOf(stripExtension(toRepoPath(filename)))
  if (owners.length === 0) return !allShipped.has(target)
  return owners.some((owner) => !new Set(providedBy(owner.name)).has(target))
}

const literalSource = (node) => {
  if (!node) return null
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
    const check = (node, sourceNode, typeOnly) => {
      const specifier = literalSource(sourceNode)
      if (specifier === null) return
      if (mode === "registry" && isUnshippedRegistryImport(filename, specifier)) {
        context.report({ node, message: registryMessage })
      }
      if (!typeOnly && isServerOnly(filename, specifier)) {
        context.report({ node, message: serverMessage })
      }
    }
    return {
      ImportDeclaration: (node) => check(node, node.source, isTypeOnly(node)),
      ExportNamedDeclaration: (node) => node.source && check(node, node.source, isTypeOnly(node)),
      ExportAllDeclaration: (node) => node.source && check(node, node.source, isTypeOnly(node)),
      ImportExpression: (node) => check(node, node.source, false),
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
      },
      ImportDeclaration: guard(inner.ImportDeclaration),
      ExportNamedDeclaration: guard(inner.ExportNamedDeclaration),
      ExportAllDeclaration: guard(inner.ExportAllDeclaration),
      ImportExpression: guard(inner.ImportExpression),
    }
  },
}

const FILES = "{js,jsx,ts,tsx,mjs}"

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
