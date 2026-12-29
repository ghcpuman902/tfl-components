import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { after, describe, it } from "node:test"
import { ESLint, Linter } from "eslint"
import nextTs from "eslint-config-next/typescript"

import { boundaryConfig, createBoundaryChecker } from "./boundaries.mjs"

const parser = nextTs.find((entry) => entry.languageOptions?.parser).languageOptions.parser

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "boundaries-")))
after(() => fs.rmSync(root, { recursive: true, force: true }))

const files = {
  "tsconfig.json": JSON.stringify({
    compilerOptions: {
      module: "esnext",
      moduleResolution: "bundler",
      allowJs: true,
      resolveJsonModule: true,
      paths: { "@/components/tfl/*": ["./registry/tfl/*", "./components/tfl/*"], "@/*": ["./*"] },
    },
  }),
  "registry.json": JSON.stringify({
    items: [
      {
        name: "board",
        registryDependencies: ["skeleton", "https://example.com/r/chip.json"],
        files: [
          { path: "registry/tfl/board.tsx", target: "components/tfl/board.tsx" },
          { path: "lib/tfl/model.ts" },
          { path: "lib/tfl/parts/index.ts" },
          { path: "assets/logo.svg" },
          { path: "registry/tfl/shared.ts", target: "components/tfl/shared.ts" },
        ],
      },
      {
        name: "chip",
        files: [{ path: "registry/tfl/chip.tsx", target: "components/tfl/chip.tsx" }],
      },
      {
        name: "moved",
        files: [{ path: "registry/tfl/shared.ts", target: "shared.ts" }],
      },
    ],
  }),
  "registry/tfl/board.tsx": 'import "./chip"\nimport "@/lib/tfl/model"\n',
  "registry/tfl/chip.tsx": "export const chip = 1\n",
  "registry/tfl/shared.ts": "export const shared = 1\n",
  "lib/tfl/model.ts": "export const model = 1\n",
  "lib/tfl/parts/index.ts": "export const part = 1\n",
  "assets/logo.svg": "<svg />\n",
  "lib/utils.ts": "export const cn = 1\n",
  "lib/version.ts": "export const version = 1\n",
  "components/ui/skeleton.tsx": "export const Skeleton = 1\n",
  "components/ui/button.tsx": "export const Button = 1\n",
  "lib/redis.ts": "export const redis = 1\n",
  "lib/dev/component-graph/types.ts": "export const layout = 1\n",
  "lib/tfl/client.ts": "export const client = 1\n",
  "lib/tfl/uses-client.ts": 'export * from "./client"\n',
  "lib/disk.ts": 'import "node:fs"\n',
  "lib/helper.ts": 'export const load = () => import("./disk")\n',
  "lib/cycle-a.ts": 'import "./cycle-b"\n',
  "lib/cycle-b.ts": 'import "./cycle-a"\n',
  "lib/action.ts": '"use server"\nimport "./disk"\n',
  "lib/uses-action.ts": 'export * from "./action"\n',
  "lib/types-only.ts": 'import type { Stats } from "node:fs"\n',
  "lib/twin.ts": "export const twin = 1\n",
  "lib/twin.js": 'import "node:fs"\n',
  "lib/uses-twin.ts": 'export * from "./twin"\n',
  "lib/data.json": "{}\n",
  "lib/styles.css": "a {}\n",
  "lib/styles.ts": "export const styles = 1\n",
  "app/page.tsx": "export default 1\n",
  "lib/decl.js": "export const decl = 1\n",
  "lib/decl.d.ts": "export declare const decl: number\n",
  "lib/decl-server.js": 'import "node:fs"\n',
  "lib/decl-server.d.ts": "export declare const server: number\n",
  "lib/decl-twin.ts": "export const twin = 1\n",
  "lib/decl-twin.js": "export const twin = 1\n",
  "lib/decl-twin.d.ts": "export declare const twin: number\n",
  "lib/typed/package.json": JSON.stringify({ main: "index.js", types: "index.d.ts" }),
  "lib/typed/index.js": "export const typed = 1\n",
  "lib/typed/index.d.ts": "export declare const typed: number\n",
}
for (const [file, contents] of Object.entries(files)) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  fs.writeFileSync(path.join(root, file), contents)
}

const checker = createBoundaryChecker(root)
const linter = new Linter({ cwd: root })
const config = [{ files: ["**/*.{ts,tsx}"], languageOptions: { parser } }, ...boundaryConfig(root)]

const lint = (file, source) => {
  const messages = linter.verify(source, config, { filename: path.join(root, file) })
  assert.deepEqual(messages.filter(({ fatal }) => fatal), [])
  return messages.map(({ message }) => message)
}
const client = (source) => lint("app/view.tsx", `"use client"\n${source}`)
const expectOne = (messages, text) => {
  assert.equal(messages.length, 1, messages.join("\n"))
  assert.ok(messages[0].includes(text) && messages[0].includes("Fix:"), messages[0])
}

describe("import specifier shape", () => {
  const shape = (source) => lint("lib/view.ts", '"use client"\n' + source)
  for (const specifier of ["./version", "../lib/version", "@/lib/version", "react", "@scope/pkg/sub", "lib-x/a.b"]) {
    it(`accepts ${specifier}`, () => {
      assert.deepEqual(shape(`import ${JSON.stringify(specifier)}`), [])
    })
  }
  for (const specifier of [
    "@/lib/version?raw",
    "@/lib/version#x",
    ".\\version",
    "@/lib/version\n",
    "@/lib/version/",
    "@/lib//version",
    "@/lib/./version",
    "./parts/../version",
    "/lib/version",
    ".",
    "",
  ]) {
    it(`rejects ${JSON.stringify(specifier)}`, () => {
      expectOne(shape(`import ${JSON.stringify(specifier)}`), "plain paths")
    })
  }
})

describe("client boundary", () => {
  for (const source of [
    'import "node:fs"',
    'import "fs/promises"',
    'import "server-only"',
    'import "next/headers"',
    'import "next/cache.js"',
    'import "@/lib/redis"',
    'import "../lib/redis"',
    'import "@/lib/helper"',
    'import "@/lib/tfl/uses-client"',
    'import "@/lib/uses-twin"',
    'export * from "@/lib/disk"',
    "const load = import(`@/lib/disk`)",
    'const load = require("@/lib/disk" as string)',
  ]) {
    it(`rejects ${source}`, () => expectOne(client(source), "Server-only"))
  }

  for (const source of [
    'import "@/lib/version"',
    'import "@/lib/cycle-a"',
    'import "@/lib/action"',
    'import "@/lib/uses-action"',
    'import "@/lib/types-only"',
    'import "@/lib/dev/component-graph/types"',
    'import type { Disk } from "@/lib/disk"',
    'import { type Disk } from "@/lib/disk"',
    'export type { Disk } from "@/lib/disk"',
    'import "@/lib/data.json"',
    'import "@/lib/styles.css"',
    'import "@/lib/styles"',
    'import "@/assets/logo.svg"',
  ]) {
    it(`allows ${source}`, () => assert.deepEqual(client(source), []))
  }

  it("applies to hooks and to unmarked components only for direct server modules", () => {
    expectOne(lint("hooks/use-x.ts", 'import "@/lib/helper"'), "Server-only")
    expectOne(lint("components/x.tsx", 'import "@/lib/redis"'), "Server-only")
    assert.deepEqual(lint("components/x.tsx", 'import "@/lib/helper"'), [])
    assert.deepEqual(lint("app/server.tsx", 'import "@/lib/helper"'), [])
  })

  it("rejects an import that matches two files", () => {
    expectOne(client('import "@/lib/twin"'), "more than one file")
    expectOne(client('import "@/lib/twin.js"'), "more than one file")
  })

  it("treats a declaration file beside its implementation as the same module", () => {
    assert.deepEqual(client('import "@/lib/decl"'), [])
    assert.deepEqual(client('import "@/lib/typed"'), [])
    expectOne(client('import "@/lib/decl-server"'), "Server-only")
    expectOne(client('import "@/lib/decl-twin"'), "more than one file")
  })

  it("lets a server file under app/ import a [slug] route path", () => {
    assert.deepEqual(lint("app/server.tsx", 'import "@/app/interfaces/[slug]/page"'), [])
    assert.deepEqual(lint("lib/server.ts", 'import "../app/api/[...path]/route"'), [])
    expectOne(client('import "@/app/interfaces/[slug]/page"'), "plain paths")
  })
})

describe("registry boundary", () => {
  const board = "registry/tfl/board.tsx"
  const gaps = (file, source) => checker.registryGaps({ [file]: `\n${source}\n` })

  it("passes the fixture as shipped", () => assert.deepEqual(checker.registryGaps(), []))

  for (const source of [
    'import "./chip"',
    'import "@/components/tfl/chip"',
    'import "../../lib/tfl/model"',
    'import "@/lib/tfl/parts"',
    'import "@/lib/utils"',
    'import "@/components/ui/skeleton"',
    'import "@/assets/logo.svg"',
    '// import "@/lib/version"',
  ]) {
    it(`allows ${source}`, () => {
      assert.deepEqual(lint(board, source), [])
      assert.deepEqual(gaps(board, source), [])
    })
  }

  for (const [source, gap] of [
    ['import "@/lib/version"', "needs lib/version.ts"],
    ['import "../../lib/version"', "needs lib/version.ts"],
    ['import "@/registry/tfl/chip"', "needs registry/tfl/chip.tsx"],
    ['import "@/components/ui/button"', "needs components/ui/button.tsx"],
    ['import "../../../../lib/tfl/model"', "imports missing"],
    ['type Model = typeof import("@/lib/version")', "needs lib/version.ts"],
    ['const load = import("@/lib/version")', "needs lib/version.ts"],
  ]) {
    it(`rejects ${source}`, () => {
      expectOne(lint(board, source), "registry/")
      assert.deepEqual(gaps(board, source).map((line) => line.includes(gap)), [true])
    })
  }

  it("checks every place a shared file is installed", () => {
    const source = 'import "../../lib/utils"'
    expectOne(lint("registry/tfl/shared.ts", source), "registry/")
    assert.deepEqual(gaps("registry/tfl/shared.ts", source).map((line) => line.split(":")[0]), ["moved"])
  })

  it("rejects unsupported specifiers in shipped files", () => {
    assert.match(gaps("lib/tfl/model.ts", 'import "@/lib/utils?x"')[0], /unsupported specifier/)
  })

  it("keeps site-only registry files away from app code", () => {
    expectOne(lint("registry/tfl/demo.tsx", 'import "@/app/page"'), "registry/")
    assert.deepEqual(lint("registry/tfl/demo.tsx", 'import "@/lib/version"'), [])
  })

  it("resolves relative imports in site-only registry files where they live", () => {
    assert.deepEqual(lint("registry/tfl/demo.tsx", 'import "./chip"'), [])
    expectOne(lint("registry/tfl/demo.tsx", 'import "../../app/page"'), "registry/")
  })

  it("passes the repository's own registry", async () => {
    const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
    assert.deepEqual(findRegistryImportGaps(), [])
  })
})

describe("project lint", () => {
  const repo = path.resolve(import.meta.dirname, "..")
  const projectLint = async (file, source) => {
    const eslint = new ESLint({ cwd: repo })
    const [result] = await eslint.lintText(source, { filePath: path.join(repo, file) })
    return result.messages.filter(({ ruleId }) => ruleId === "boundaries/imports")
  }

  it("runs the boundary rules from eslint.config.mjs", async () => {
    const messages = await projectLint("components/boundary-probe.tsx", '"use client"\nimport "node:fs"\n')
    assert.equal(messages.length, 1)
  })

  it("allows ./bus-number-chip from the site-only bus-arrivals file", async () => {
    const file = "registry/tfl/arrivals/bus-arrivals.tsx"
    assert.deepEqual(await projectLint(file, 'import { BusNumberChip } from "./bus-number-chip"\n'), [])
  })
})

describe("boundary scan", () => {
  it("catches a server import added to a helper in the fixture on the next scan", () => {
    const view = path.join(root, "components/scan-view.tsx")
    const helper = path.join(root, "lib/version.ts")
    const original = fs.readFileSync(helper, "utf8")
    const scan = () =>
      createBoundaryChecker(root)
        .boundaryViolations()
        .filter(({ file }) => file === "components/scan-view.tsx")
        .map(({ message }) => message)
    fs.writeFileSync(view, '"use client"\nimport "@/lib/version"\n')
    try {
      assert.deepEqual(scan(), [])
      fs.writeFileSync(helper, original + '\nimport "node:fs"\n')
      expectOne(scan(), "Server-only")
    } finally {
      fs.writeFileSync(helper, original)
      fs.rmSync(view)
    }
  })
})

describe("cached lint", () => {
  it("runs the uncached boundary scan after ESLint", () => {
    assert.equal(scanCommand, "node scripts/check-boundaries.mjs")
  })

  const repo = path.resolve(import.meta.dirname, "..")
  const [eslintCommand, scanCommand] = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8"))
    .scripts.lint.split("&&")
    .map((command) => command.trim())
  const require = createRequire(import.meta.url)
  const eslintPackage = require.resolve("eslint/package.json")
  const eslintCli = path.resolve(path.dirname(eslintPackage), require(eslintPackage).bin.eslint)
  const eslintArgs = [...eslintCommand.matchAll(/'([^']*)'|(\S+)/g)]
    .slice(1)
    .map((match) => match[1] ?? match[2])

  // Runs the ESLint part of the lint script, then the uncached boundary scan, as pnpm lint does.
  const lintFixture = () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "boundaries-lint-")))
    for (const sub of ["lib", "components"]) fs.mkdirSync(path.join(dir, sub))
    fs.writeFileSync(path.join(dir, "registry.json"), JSON.stringify({ items: [] }))
    fs.writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { module: "esnext", moduleResolution: "bundler", paths: { "@/*": ["./*"] } } })
    )
    const helper = path.join(dir, "lib/version.ts")
    fs.writeFileSync(helper, "export const version = 1\n")
    fs.writeFileSync(path.join(dir, "components/view.tsx"), '"use client"\nimport "@/lib/version"\n')
    const boundariesModule = pathToFileURL(path.join(repo, "eslint/boundaries.mjs")).href
    fs.writeFileSync(
      path.join(dir, "eslint.config.mjs"),
      `import { boundaryConfig } from ${JSON.stringify(boundariesModule)}\nexport default boundaryConfig(${JSON.stringify(dir)})\n`
    )
    return {
      dir,
      setHelper: (serverOnly) =>
        fs.writeFileSync(helper, `export const version = 1\n${serverOnly ? 'import "node:fs"\n' : ""}`),
      run: (args = eslintArgs) => {
        const eslint = spawnSync(process.execPath, [eslintCli, ...args, "."], { cwd: dir, encoding: "utf8" })
        assert.equal(eslint.error, undefined)
        const scan = createBoundaryChecker(dir).boundaryViolations()
        return { eslint: eslint.status, scan: scan.length }
      },
      clean: () => fs.rmSync(dir, { recursive: true, force: true }),
    }
  }

  it("fails when a helper becomes server-only, with a warm or a cold cache", () => {
    for (const warm of [true, false]) {
      const fixture = lintFixture()
      try {
        if (warm) {
          assert.deepEqual(fixture.run(), { eslint: 0, scan: 0 })
          assert.ok(fs.existsSync(path.join(fixture.dir, ".eslintcache")))
        }
        fixture.setHelper(true)
        assert.deepEqual(fixture.run(), { eslint: 0, scan: 1 })
      } finally {
        fixture.clean()
      }
    }
  })

  it("passes again once the helper is fixed after a lint run that cached the failure", () => {
    const fixture = lintFixture()
    try {
      fixture.setHelper(true)
      assert.deepEqual(fixture.run(["--cache"]), { eslint: 1, scan: 1 })
      fixture.setHelper(false)
      assert.deepEqual(fixture.run(), { eslint: 0, scan: 0 })
    } finally {
      fixture.clean()
    }
  })
  it("follows helper, registry and tsconfig changes in both directions with one persistent ESLint", async () => {
    const fixture = lintFixture()
    const at = (file) => path.join(fixture.dir, file)
    const leaf = at("lib/leaf.ts")
    fs.writeFileSync(at("lib/version.ts"), 'export * from "./leaf"\n')
    fs.writeFileSync(at("components/other.tsx"), '"use client"\nimport "@/lib/version"\n')
    fs.writeFileSync(leaf, "export const leaf = 1\n")
    fs.mkdirSync(at("registry/tfl"), { recursive: true })
    fs.mkdirSync(at("components/ui"))
    fs.writeFileSync(at("components/ui/skeleton.tsx"), "export const Skeleton = 1\n")
    fs.writeFileSync(at("lib/redis.ts"), "export const redis = 1\n")
    fs.writeFileSync(at("registry/tfl/roundel.tsx"), 'import "@/components/ui/skeleton"\n')
    const manifest = (deps) =>
      JSON.stringify({
        items: [
          {
            name: "roundel",
            registryDependencies: deps,
            files: [{ path: "registry/tfl/roundel.tsx", target: "components/tfl/roundel.tsx" }],
          },
        ],
      })
    const tsconfig = (paths) =>
      JSON.stringify({ compilerOptions: { module: "esnext", moduleResolution: "bundler", paths } })
    const aliasSource = '"use client"\nimport "@/redis-probe"\n'
    fs.writeFileSync(at("registry.json"), manifest(["skeleton"]))
    try {
      const eslint = new ESLint({ cwd: fixture.dir, cache: false })
      fs.writeFileSync(at("registry.json"), "{")
      await eslint.calculateConfigForFile(at("components/other.tsx"))
      fs.writeFileSync(at("registry.json"), manifest(["skeleton"]))
      const lint = async (file, source) => {
        const [result] =
          source === undefined
            ? await eslint.lintFiles([at(file)])
            : await eslint.lintText(source, { filePath: at(file) })
        assert.deepEqual(result.messages.filter(({ fatal }) => fatal), [])
        return result.messages.map(({ message }) => message)
      }
      assert.deepEqual(await lint("components/other.tsx"), [])
      fs.writeFileSync(leaf, 'import "node:fs"\n')
      expectOne(await lint("components/view.tsx"), "Server-only")
      fs.writeFileSync(leaf, "export const leaf = 1\n")
      assert.deepEqual(await lint("components/other.tsx"), [])
      fs.rmSync(leaf)
      fs.writeFileSync(at("lib/leaf.js"), 'import "node:fs"\n')
      expectOne(await lint("components/view.tsx"), "Server-only")
      fs.rmSync(at("lib/leaf.js"))
      fs.writeFileSync(leaf, "export const leaf = 1\n")
      assert.deepEqual(await lint("components/other.tsx"), [])

      assert.deepEqual(await lint("registry/tfl/roundel.tsx"), [])
      fs.writeFileSync(at("registry.json"), manifest([]))
      expectOne(await lint("registry/tfl/roundel.tsx"), "registry/")
      fs.writeFileSync(at("registry.json"), manifest(["skeleton"]))
      assert.deepEqual(await lint("registry/tfl/roundel.tsx"), [])

      assert.deepEqual(await lint("components/alias.tsx", aliasSource), [])
      fs.writeFileSync(at("tsconfig.json"), tsconfig({ "@/redis-probe": ["./lib/redis.ts"], "@/*": ["./*"] }))
      expectOne(await lint("components/alias.tsx", aliasSource), "Server-only")
      fs.writeFileSync(at("tsconfig.json"), tsconfig({ "@/*": ["./*"] }))
      assert.deepEqual(await lint("components/alias.tsx", aliasSource), [])
    } finally {
      fixture.clean()
    }
  })
})
