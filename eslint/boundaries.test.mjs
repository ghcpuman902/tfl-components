import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { ESLint } from "eslint"

import { boundaries } from "./boundaries.mjs"

const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: boundaries })

const FIXTURE_PACKAGES = ["eslint", "tsx", "typescript"]

// A linked worktree may have no node_modules of its own, and pnpm keeps each
// package's private node_modules inside .pnpm, so pick the nearest directory
// that holds every package the fixture subprocess loads.
const findFixtureNodeModules = (startDir) => {
  const roots = [startDir]
  const common = spawnSync("git", ["rev-parse", "--git-common-dir"], {
    cwd: startDir,
    encoding: "utf8",
  })
  if (common.status === 0) roots.push(path.dirname(path.resolve(startDir, common.stdout.trim())))
  for (const root of roots) {
    for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
      const candidate = path.join(dir, "node_modules")
      if (FIXTURE_PACKAGES.every((name) => fs.existsSync(path.join(candidate, name, "package.json")))) {
        return candidate
      }
      if (path.dirname(dir) === dir) break
    }
  }
  throw new Error("No node_modules with " + FIXTURE_PACKAGES.join(", ") + " found for the fixture")
}


const messagesFor = async (filePath, specifier, directive = "") => {
  const [result] = await eslint.lintText(`${directive}import "${specifier}"`, { filePath })
  return result.messages
}

describe("import boundaries", () => {
  for (const [file, specifier, allowed] of [
    ["registry/tfl/fixture.js", "@/app/example", "registry/"],
    ["registry/tfl/fixture.js", "@/lib/dev/example", "registry/"],
    ["registry/tfl/fixture.js", "../../app/x", "registry/"],
    ["components/fixture.js", "node:fs", "app/"],
    ["hooks/fixture.js", "server-only", "app/"],
    ["components/fixture.js", "@/lib/redis", "app/"],
  ]) {
    it(`rejects ${specifier} in ${file}`, async () => {
      const messages = await messagesFor(file, specifier)
      assert.ok(messages.length > 0)
      assert.ok(messages.some(({ message }) => message.includes("Fix:") && message.includes(allowed)))
    })
  }

  it("rejects node:fs in a \"use client\" file under lib/", async () => {
    const messages = await messagesFor("lib/tfl/fixture.js", "node:fs", '"use client"\n')
    assert.ok(messages.some(({ message }) => message.includes("Fix:") && message.includes("lib/tfl/actions.ts")))
  })

  it("allows node:fs in a lib/ file without \"use client\"", async () => {
    assert.deepEqual(await messagesFor("lib/tfl/fixture.js", "node:fs"), [])
  })

  for (const [file, specifier] of [
    ["registry/tfl/fixture.js", "@/lib/tfl/example"],
    ["components/fixture.js", "@/lib/tfl/live-arrivals-action"],
  ]) {
    it(`allows ${specifier} in ${file}`, async () => {
      assert.deepEqual(await messagesFor(file, specifier), [])
    })
  }
})

// TypeScript fixtures use the project's own parser and config.
const projectEslint = new ESLint()

// A parse error or an ignored file leaves no boundary messages, which must not
// pass as an allowed import.
const boundaryMessagesOf = (result) => {
  const broken = result.messages.filter(
    ({ fatal, message }) => fatal || message.startsWith("File ignored")
  )
  assert.deepEqual(broken, [], `${result.filePath} was not linted`)
  return result.messages.filter(({ ruleId }) => ruleId?.startsWith("boundaries/"))
}

const boundaryMessages = async (filePath, source) => {
  const [result] = await projectEslint.lintText(source, { filePath })
  return boundaryMessagesOf(result)
}

const CLIENT = '"use client"\n'

describe("client boundary server-only imports", () => {
  for (const [file, source] of [
    ["app/fixture.tsx", `${CLIENT}import "@/lib/landing/font-metrics"`],
    ["app/fixture.tsx", `${CLIENT}import "@/lib/landing/tagline-gate"`],
    ["app/fixture.tsx", `${CLIENT}import "@/lib/tfl/homepage-live/fixture"`],
    ["lib/tfl/fixture.ts", `${CLIENT}import "../redis"`],
    ["app/fixture.tsx", `${CLIENT}import "../lib/redis"`],
    ["components/fixture.ts", 'import "../lib/redis"'],
    ["hooks/fixture.ts", 'import { readFileSync } from "node:fs"'],
    ["app/fixture.tsx", `${CLIENT}const fs = import("node:fs")`],
    ["app/fixture.tsx", `${CLIENT}const fs = import(\`node:fs\`)`],
    ["app/fixture.tsx", `${CLIENT}const redis = import("../lib/redis")`],
    ["app/fixture.tsx", `${CLIENT}export { getRedis } from "@/lib/redis"`],
    ["app/fixture.tsx", `${CLIENT}import { loadFixture, type ReplayRound } from "@/lib/tfl/homepage-live/fixture"`],
    ["app/fixture.tsx", `${CLIENT}import "@/lib/dev/component-graph/read-graph"`],
  ]) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("Server-only")))
    })
  }

  for (const [file, source] of [
    ["app/fixture.tsx", `${CLIENT}import type { ReplayRound } from "@/lib/tfl/homepage-live/fixture"`],
    ["app/fixture.tsx", `${CLIENT}import { type ReplayRound } from "@/lib/tfl/homepage-live/fixture"`],
    ["app/fixture.tsx", `${CLIENT}export type { ReplayRound } from "../lib/redis"`],
    ["app/docs/component-dependencies/graph-view.tsx", `${CLIENT}import { COMPONENT_GRAPH_LAYOUT } from "@/lib/dev/component-graph/types"`],
    ["app/fixture.tsx", 'import "@/lib/landing/font-metrics"'],
    ["lib/tfl/fixture.ts", 'import "../redis"'],
  ]) {
    it(`allows ${JSON.stringify(source)} in ${file}`, async () => {
      assert.deepEqual(await boundaryMessages(file, source), [])
    })
  }
})

describe("registry boundary relative imports", () => {
  const file = "registry/tfl/arrivals/arrivals-board-view.tsx"

  for (const source of [
    'import { APP_VERSION } from "../../../lib/version"',
    'import "../../../lib/version"',
    'const version = import("../../../lib/version")',
    'export { APP_VERSION } from "../../../lib/version"',
  ]) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("registry/")))
    })
  }

  for (const source of [
    'import { cn } from "@/lib/utils"',
    'import { cn } from "../../../lib/utils"',
  ]) {
    it(`allows ${JSON.stringify(source)} in ${file}`, async () => {
      assert.deepEqual(await boundaryMessages(file, source), [])
    })
  }
})

describe("registry import check", () => {
  const file = "registry/tfl/arrivals/arrivals-board-view.tsx"

  it("fails a relative import of an unshipped repo file", async () => {
    const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
    const gaps = findRegistryImportGaps({
      [file]: '\nimport { APP_VERSION } from "../../../lib/version"\n',
    })
    assert.ok(gaps.some((gap) => gap.includes(`${file} needs lib/version.ts`)))
  })

  it("passes relative imports of files the item ships", async () => {
    const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
    assert.deepEqual(findRegistryImportGaps(), [])
    assert.deepEqual(
      findRegistryImportGaps({
        [file]: '\nimport "./arrivals-bound-group"\nimport { cn } from "../../../lib/utils"\n',
      }),
      []
    )
  })
})

describe("client boundary server-only modules beyond the original list", () => {
  for (const [file, source] of [
    ["app/fixture.tsx", `${CLIENT}import { headers } from "next/headers"`],
    ["app/fixture.tsx", `${CLIENT}import { connection } from "next/server"`],
    ["app/fixture.tsx", `${CLIENT}import { cacheLife } from "next/cache"`],
    ["components/fixture.ts", 'import net from "net"'],
    ["components/fixture.ts", 'import tls from "tls"'],
    ["hooks/fixture.ts", 'import { Worker } from "worker_threads"'],
    ["components/fixture.ts", 'import { readFile } from "fs/promises"'],
    ["hooks/fixture.ts", 'import os from "node:os"'],
    ["hooks/fixture.ts", 'const fs = require("node:fs")'],
    ["app/fixture.tsx", `${CLIENT}const zip = import("../lib/tfl/network-model/zip-members")`],
    ["app/fixture.tsx", `${CLIENT}import { readZipMembers } from "@/lib/tfl/network-model/zip-members"`],
    ["lib/tfl/fixture.ts", `${CLIENT}import "../tfl/network-model/zip-members"`],
    ["components/fixture.tsx", `${CLIENT}import { getCachedLineStatuses } from "@/lib/tfl/status-data"`],
  ]) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("Server-only")))
    })
  }

  for (const [file, source] of [
    ["app/fixture.tsx", `${CLIENT}import { getStopArrivalsAction } from "@/lib/tfl/actions"`],
    ["app/fixture.tsx", `${CLIENT}import type { ZipMember } from "@/lib/tfl/network-model/zip-members"`],
    ["components/tfl/week-ahead/week-ahead-section.tsx", null],
  ]) {
    it(`allows ${JSON.stringify(source)} in ${file}`, async () => {
      if (source === null) {
        const [result] = await projectEslint.lintFiles([file])
        assert.deepEqual(boundaryMessagesOf(result), [])
        return
      }
      assert.deepEqual(await boundaryMessages(file, source), [])
    })
  }
})

describe("registry imports checked against installed paths", () => {
  const file = "registry/tfl/arrivals/arrivals-board-view.tsx"
  const sourcePath = 'import { TfLRoundel } from "../../../registry/tfl/brand/tfl-roundel"'

  it("rejects a relative import that only resolves in the repo layout", async () => {
    const messages = await boundaryMessages(file, sourcePath)
    assert.ok(messages.some(({ message }) => message.includes("registry/")))
  })

  it("allows the same file reached where it is installed", async () => {
    assert.deepEqual(
      await boundaryMessages(file, 'import { TfLRoundel } from "@/components/tfl/brand/tfl-roundel"'),
      []
    )
  })

  it("registry import check rejects a relative import to a registry source path", async () => {
    const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
    const gaps = findRegistryImportGaps({ [file]: `\n${sourcePath}\n` })
    assert.ok(gaps.some((gap) => gap.includes(`${file} needs registry/tfl/brand/tfl-roundel.tsx`)))
  })

  it("registry import check rejects a template-literal dynamic import", async () => {
    const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
    const gaps = findRegistryImportGaps({
      [file]: "\nconst version = await import(`../../../lib/version`)\n",
    })
    assert.ok(gaps.some((gap) => gap.includes(`${file} needs lib/version.ts`)))
  })

  it("registry import check ignores commented-out and quoted imports", async () => {
    const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
    assert.deepEqual(
      findRegistryImportGaps({
        [file]:
          '\n// import { APP_VERSION } from "../../../lib/version"\n' +
          '/* import "../../../lib/version" */\n' +
          'const example = \'import "../../../lib/version"\'\n',
      }),
      []
    )
  })
})


describe("registry alias imports of repo-only registry/ paths", () => {
  const file = "registry/tfl/arrivals/arrivals-board-view.tsx"
  const repoAlias = 'import { TfLRoundel } from "@/registry/tfl/brand/tfl-roundel"'

  it("rejects @/registry/tfl/brand/tfl-roundel in a registry file", async () => {
    const messages = await boundaryMessages(file, repoAlias)
    assert.ok(messages.some(({ message }) => message.includes("registry/")))
  })

  it("registry import check rejects @/registry/tfl/brand/tfl-roundel", async () => {
    const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
    const gaps = findRegistryImportGaps({ [file]: `\n${repoAlias}\n` })
    assert.ok(gaps.some((gap) => gap.includes(file) && gap.includes("registry/tfl/brand/tfl-roundel")))
  })

  it("registry import check still passes @/components/tfl/brand/tfl-roundel", async () => {
    const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
    assert.deepEqual(
      findRegistryImportGaps({
        [file]: '\nimport { TfLRoundel } from "@/components/tfl/brand/tfl-roundel"\n',
      }),
      []
    )
  })
})

describe("client boundary specifier normalisation", () => {
  for (const [file, source] of [
    ["app/fixture.tsx", `${CLIENT}import { headers } from "next/headers.js"`],
    ["app/fixture.tsx", `${CLIENT}import { headers } from "next/headers?x"`],
    ["components/fixture.ts", 'import fs from "node:fs/promises.js"'],
    ["app/fixture.tsx", `${CLIENT}import { readZipMembers } from "../lib/tfl/network-model/zip-members.js"`],
    ["lib/tfl/fixture.ts", `${CLIENT}import { readZipMembers } from "../tfl/network-model/zip-members.js"`],
    ["app/fixture.tsx", `${CLIENT}import { readZipMembers } from "@/lib/tfl/network-model/zip-members.js"`],
    ["app/fixture.tsx", `${CLIENT}import { getTflClient } from "@/lib/tfl/client"`],
    ["app/fixture.tsx", `${CLIENT}import { getTflClient } from "@/lib/tfl/client.js"`],
    ["lib/tfl/fixture.ts", `${CLIENT}import { getTflClient } from "./client"`],
    ["components/fixture.tsx", `${CLIENT}import { getTflClient } from "@/lib/tfl/client"`],
  ]) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("Server-only")))
    })
  }

  for (const [file, source] of [
    ["app/fixture.tsx", `${CLIENT}import { TFL_BLUE } from "@/lib/tfl/brand-colours"`],
    ["app/fixture.tsx", 'import { getTflClient } from "@/lib/tfl/client"'],
    ["app/fixture.tsx", `${CLIENT}import type { ZipMember } from "../lib/tfl/network-model/zip-members.js"`],
  ]) {
    it(`allows ${JSON.stringify(source)} in ${file}`, async () => {
      assert.deepEqual(await boundaryMessages(file, source), [])
    })
  }
})

describe("registry checks see import types and wrapped dynamic imports", () => {
  const file = "registry/tfl/arrivals/arrivals-board-view.tsx"
  const sources = [
    'export type Version = typeof import("../../../lib/version").APP_VERSION',
    'type VersionModule = import("../../../lib/version")',
    'const version = import(("../../../lib/version"))',
    'const version = import("../../../lib/version" as const)',
    'const version = import(("../../../lib/version") satisfies string)',
    'const version = require(("../../../lib/version"))',
  ]

  for (const source of sources) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("registry/")))
    })

    it(`registry import check rejects ${JSON.stringify(source)}`, async () => {
      const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
      const gaps = findRegistryImportGaps({ [file]: `\n${source}\n` })
      assert.ok(gaps.some((gap) => gap.includes(`${file} needs lib/version.ts`)))
    })
  }
})

describe("registry components/ui imports must be declared shadcn dependencies", () => {
  const file = "registry/tfl/brand/line-badge.tsx"
  const folderTabs = 'export { DOMAIN_TAB_LIST_CLASS } from "../../../components/ui/folder-tabs"'

  for (const source of [
    folderTabs,
    'import { DOMAIN_TAB_LIST_CLASS } from "@/components/ui/folder-tabs"',
    'import { Button } from "@/components/ui/button"',
  ]) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("registry/")))
    })

    it(`registry import check rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
      const gaps = findRegistryImportGaps({ [file]: `\n${source}\n` })
      assert.ok(gaps.some((gap) => gap.startsWith(`line-badge: ${file} needs components/ui/`)))
    })
  }

  for (const [owner, source] of [
    [file, 'import { Skeleton } from "@/components/ui/skeleton"'],
    [file, 'import { Skeleton } from "../../../components/ui/skeleton"'],
    ["registry/tfl/status/tube-status-board.tsx", 'import { Skeleton } from "@/components/ui/skeleton"'],
    ["registry/tfl/brand/tfl-roundel-trademark-modal.tsx", 'import { Button } from "@/components/ui/button"'],
  ]) {
    it(`allows ${JSON.stringify(source)} in ${owner}`, async () => {
      assert.deepEqual(await boundaryMessages(owner, source), [])
    })
  }
})

describe("client boundary follows wrapped imports through intermediate helpers", () => {
  const helpers = {
    plain: 'export const load = () => import("node:fs")',
    parens: 'export const load = () => import(("node:fs"))',
    asConst: 'export const load = () => import("node:fs" as const)',
    satisfies: 'export const load = () => import(("node:fs") satisfies string)',
    nonNull: 'export const load = () => import("node:fs"!)',
    angle: 'export const load = () => import(<string>"node:fs")',
    requireParens: 'export const load = () => require(("node:fs"))',
    nested: 'export const load = () => import(("node:fs" as const)!)',
    requireCalleeAs: 'export const load = () => (require as typeof require)("node:fs")',
    requireCalleeParens: 'export const load = () => ((require))("node:fs")',
    requireCalleeNonNull: 'export const load = () => require!("node:fs")',
    heroPrecompute: 'export { decodeHeroCode } from "@/lib/landing/hero-precompute"',
    script: 'export { buildColourTokens } from "@/scripts/build-colour-tokens"',
    lineArrivals: 'export { fetchBatchedLineArrivals } from "@/lib/tfl/line-vehicle-arrivals"',
    metadataFetcher: 'export { createTflMetadataFetcher } from "@/lib/tfl/observatory/fetch"',
    tflClient: 'export { getTflClient } from "@/lib/tfl/client"',
    flags: 'export { heroVariantFlag } from "@/flags"',
    proxy: 'export { proxy } from "@/proxy"',
    nextConfig: 'export { default } from "@/next.config"',
    safe: 'export const load = () => import(("@/lib/utils"))',
  }

  // The server graph is built once when the config loads, so the helpers are
  // written first and linted in a fresh process. Each run gets its own
  // directory and removes only that one, so runs never touch other files.
  const lintHelpers = (parent = "lib/tfl") => {
    const dir = fs.mkdtempSync(`${parent}/.boundary-fixture-`)
    const alias = "@/" + dir.split("\\").join("/")
    try {
      for (const [name, source] of Object.entries(helpers)) {
        fs.writeFileSync(`${dir}/${name}.ts`, `${source}\n`)
      }
      const script = `
        import { ESLint } from "eslint"
        const eslint = new ESLint()
        const out = {}
        for (const name of ${JSON.stringify(Object.keys(helpers))}) {
          const [result] = await eslint.lintText(
            '"use client"\\nimport { load } from "' + ${JSON.stringify(alias)} + '/' + name + '"',
            { filePath: "app/fixture.tsx" }
          )
          out[name] = result.messages.some(({ fatal }) => fatal)
            ? "parse error"
            : result.messages.filter(({ ruleId }) => ruleId?.startsWith("boundaries/")).length
        }
        console.log(JSON.stringify(out))
      `
      const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
        encoding: "utf8",
      })
      assert.equal(run.status, 0, run.stderr)
      return JSON.parse(run.stdout)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }

  it("rejects a client import of a helper that reaches a server-only module", () => {
    const counts = lintHelpers()
    for (const name of Object.keys(helpers)) {
      if (name === "safe") assert.equal(counts[name], 0, name)
      else assert.ok(counts[name] > 0, `${name}: ${JSON.stringify(counts)}`)
    }
  })

  it("leaves files already in its parent directory alone", () => {
    // The parent is unique to this run, so a concurrent run or a file that
    // was already there is never created, overwritten or removed.
    const parent = fs.mkdtempSync("lib/tfl/.boundary-parent-")
    const marker = `${parent}/kept.txt`
    fs.writeFileSync(marker, "kept\n", { flag: "wx" })
    try {
      const counts = lintHelpers(parent)
      assert.ok(counts.plain > 0, JSON.stringify(counts))
      assert.equal(fs.readFileSync(marker, "utf8"), "kept\n")
      assert.deepEqual(fs.readdirSync(parent), ["kept.txt"])
    } finally {
      fs.rmSync(parent, { recursive: true, force: true })
    }
  })
})

describe("client boundary server-only lib/tfl modules found by the env audit", () => {
  for (const [file, source] of [
    ["app/fixture.tsx", `${CLIENT}import { fetchFreshArrivals } from "@/lib/tfl/fresh-arrivals"`],
    ["app/fixture.tsx", `${CLIENT}import { fetchFreshArrivals } from "../lib/tfl/fresh-arrivals.js"`],
    ["components/fixture.ts", 'import { fetchFreshArrivals } from "@/lib/tfl/fresh-arrivals"'],
    ["app/fixture.tsx", `${CLIENT}import { isObservatoryCronAuthorized } from "@/lib/tfl/observatory/cron-auth"`],
    ["hooks/fixture.ts", 'import { isObservatoryCronAuthorized } from "@/lib/tfl/observatory/cron-auth"'],
    ["app/fixture.tsx", `${CLIENT}import { getDockEBikes } from "@/lib/tfl/santander-ebikes"`],
    ["lib/tfl/fixture.ts", `${CLIENT}import { getDockEBikes } from "./santander-ebikes"`],
    ["app/fixture.tsx", `${CLIENT}import { sendObservatoryAlerts } from "@/lib/tfl/observatory/email"`],
    ["app/fixture.mts", `${CLIENT}import { headers } from "next/headers"`],
    ["lib/tfl/fixture.mts", `${CLIENT}const fs = import(("node:fs"))`],
  ]) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("Server-only")))
    })
  }

  for (const [file, source] of [
    ["app/fixture.tsx", 'import { fetchFreshArrivals } from "@/lib/tfl/fresh-arrivals"'],
    ["app/fixture.tsx", `${CLIENT}import type { DockEBikes } from "@/lib/tfl/santander-ebikes"`],
    ["app/fixture.tsx", `${CLIENT}import { TFL_BLUE } from "@/lib/tfl/brand-colours"`],
    // bods-siri-vm reads BODS_API_KEY, but client hooks share its pure helpers.
    ["hooks/use-live-vehicle-tracking.ts", null],
    ["app/fixture.mts", `${CLIENT}import { cn } from "@/lib/utils"`],
  ]) {
    it(`allows ${JSON.stringify(source)} in ${file}`, async () => {
      if (source === null) {
        const [result] = await projectEslint.lintFiles([file])
        assert.deepEqual(boundaryMessagesOf(result), [])
        return
      }
      assert.deepEqual(await boundaryMessages(file, source), [])
    })
  }
})

describe("client boundary server entry points and flag signing", () => {
  for (const [file, source] of [
    ["app/fixture.tsx", `${CLIENT}import { decodeHeroCode } from "@/lib/landing/hero-precompute"`],
    ["components/fixture.ts", 'import { decodeHeroCode } from "@/lib/landing/hero-precompute"'],
    ["app/fixture.tsx", `${CLIENT}import { heroVariantFlag } from "@/flags"`],
    ["hooks/fixture.ts", 'import { heroVariantFlag } from "@/flags"'],
    ["app/fixture.tsx", `${CLIENT}import { flag } from "flags/next"`],
    ["app/fixture.tsx", `${CLIENT}import { proxy } from "@/proxy"`],
    ["components/fixture.tsx", `${CLIENT}import { proxy } from "@/proxy"`],
    ["app/fixture.tsx", `${CLIENT}import nextConfig from "@/next.config"`],
    ["lib/tfl/fixture.ts", `${CLIENT}import nextConfig from "../../next.config"`],
    ["app/fixture.tsx", `${CLIENT}const fs = (require as typeof require)("node:fs")`],
    ["components/fixture.ts", 'const fs = ((require))("node:fs")'],
    ["hooks/fixture.ts", 'const fs = require!("node:fs")'],
  ]) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("Server-only")))
    })
  }

  for (const [file, source] of [
    ["app/fixture.tsx", 'import { decodeHeroCode } from "@/lib/landing/hero-precompute"'],
    ["app/fixture.tsx", `${CLIENT}import type nextConfig from "@/next.config"`],
    ["app/fixture.tsx", `${CLIENT}import { HERO_DEFAULT_VARIANT } from "@/lib/landing/hero-experiment"`],
  ]) {
    it(`allows ${JSON.stringify(source)} in ${file}`, async () => {
      assert.deepEqual(await boundaryMessages(file, source), [])
    })
  }
})

describe("registry import check sees wrapped require callees", () => {
  const file = "registry/tfl/arrivals/arrivals-board-view.tsx"
  for (const source of [
    'const version = (require as typeof require)("../../../lib/version")',
    'const version = ((require))("../../../lib/version")',
    'const version = require!("../../../lib/version")',
  ]) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("registry/")))
    })

    it(`registry import check rejects ${JSON.stringify(source)}`, async () => {
      const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
      const gaps = findRegistryImportGaps({ [file]: `\n${source}\n` })
      assert.ok(gaps.some((gap) => gap.includes(`${file} needs lib/version.ts`)))
    })
  }
})

describe("client boundary reaches Node-only modules outside the app folders", () => {
  for (const [file, source] of [
    ["app/fixture.tsx", `${CLIENT}import { buildColourTokens } from "@/scripts/build-colour-tokens"`],
    ["components/fixture.ts", `${CLIENT}import { buildColourTokens } from "../scripts/build-colour-tokens"`],
    ["app/fixture.tsx", `${CLIENT}import "@/scripts/generate-og-line-label-map"`],
    ["hooks/fixture.ts", 'import { findRegistryImportGaps } from "@/scripts/check-registry-imports"'],
    ["lib/tfl/fixture.ts", `${CLIENT}import "../../scripts/check-registry-imports"`],
  ]) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("Server-only")))
    })
  }
})

describe("client boundary treats lib/tfl/client as server-only through other modules", () => {
  for (const [file, source] of [
    ["app/fixture.tsx", `${CLIENT}import { fetchBatchedLineArrivals } from "@/lib/tfl/line-vehicle-arrivals"`],
    ["app/fixture.tsx", `${CLIENT}import { createTflMetadataFetcher } from "@/lib/tfl/observatory/fetch"`],
    ["components/fixture.ts", `${CLIENT}import { fetchBatchedLineArrivals } from "@/lib/tfl/line-vehicle-arrivals"`],
    ["hooks/fixture.ts", 'import { createTflMetadataFetcher } from "@/lib/tfl/observatory/fetch"'],
    ["app/fixture.tsx", `${CLIENT}import { TFL_BLUE } from "@/lib/tfl/brand"`],
  ]) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("Server-only")))
    })
  }

  it("allows lib/tfl/client in a server module", async () => {
    assert.deepEqual(
      await boundaryMessages("lib/tfl/fixture.ts", 'import { getTflClient } from "./client"'),
      []
    )
  })
})

describe("registry alias imports are checked against installed paths", () => {
  const file = "registry/tfl/arrivals/arrivals-board-view.tsx"

  it("rejects @/lib/version in a registry file", async () => {
    const messages = await boundaryMessages(file, 'import { APP_VERSION } from "@/lib/version"')
    assert.ok(messages.some(({ message }) => message.includes("registry/")))
  })

  it("allows alias imports of files the item ships", async () => {
    assert.deepEqual(
      await boundaryMessages(file, 'import { cn } from "@/lib/utils"'),
      []
    )
  })
})

describe("registry import check rejects imports that escape the project root", () => {
  const file = "lib/tfl/arrivals-prepare.ts"
  for (const source of [
    'export const probe = () =>\n  import("../../../lib/tfl/arrivals-empty" as string)',
    'import { arrivalsEmpty } from "../../../lib/tfl/arrivals-empty"',
    'const empty = require("../../../lib/tfl/arrivals-empty")',
  ]) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
      const gaps = findRegistryImportGaps({ [file]: `\n${source}\n` })
      assert.ok(
        gaps.some((gap) => gap.includes(`${file} imports ../../../lib/tfl/arrivals-empty, which escapes`)),
        JSON.stringify(gaps)
      )
    })
  }

  it("still resolves a relative import that stays inside the project root", async () => {
    const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
    assert.deepEqual(
      findRegistryImportGaps({ [file]: '\nimport { arrivalsEmpty } from "./arrivals-empty"\n' }),
      []
    )
  })
})

describe("boundary test helpers notice sources that do not parse", () => {
  it("fails instead of reporting no boundary messages", async () => {
    await assert.rejects(
      boundaryMessages("app/fixture.tsx", `${CLIENT}import { cn } from "@/lib/utils"\nconst broken = (`)
    )
  })
})

describe("client boundary follows bare directory imports", () => {
  for (const [file, source] of [
    ["lib/tfl/observatory/direct.ts", `${CLIENT}import { loadObservatoryPageData } from "."`],
    ["lib/tfl/observatory/direct.ts", `${CLIENT}import { loadObservatoryPageData } from "./"`],
    ["lib/tfl/observatory/nested/direct.ts", `${CLIENT}import { loadObservatoryPageData } from ".."`],
    ["lib/tfl/observatory/nested/direct.ts", `${CLIENT}import { loadObservatoryPageData } from "../"`],
    ["lib/tfl/network-model/direct.ts", `${CLIENT}const zip = await import(".")`],
  ]) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("Server-only")))
    })
  }

  it("rejects a client import of a helper that re-exports from its own directory", () => {
    // The helper lives beside lib/tfl/observatory/index.ts, so "." names that
    // index. The graph is built when the config loads, so lint runs in a fresh process.
    const helper = `lib/tfl/observatory/.boundary-helper-${process.pid}-${Date.now()}.ts`
    fs.writeFileSync(helper, 'export { loadObservatoryPageData } from "."\n', { flag: "wx" })
    try {
      const script = `
        import { ESLint } from "eslint"
        const eslint = new ESLint()
        const [result] = await eslint.lintText(
          '"use client"\\nimport { loadObservatoryPageData } from "@/' + ${JSON.stringify(helper.replace(/\\.ts$/, ""))} + '"',
          { filePath: "app/fixture.tsx" }
        )
        console.log(JSON.stringify(result.messages.filter(({ ruleId }) => ruleId?.startsWith("boundaries/")).length))
      `
      const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
        encoding: "utf8",
      })
      assert.equal(run.status, 0, run.stderr)
      assert.ok(JSON.parse(run.stdout) > 0, run.stdout)
    } finally {
      fs.rmSync(helper, { force: true })
    }
  })
})

describe("registry checks see bare directory imports", () => {
  const file = "registry/tfl/arrivals/arrivals-board-view.tsx"
  for (const source of ['import x from "."', 'import x from ".."']) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("registry/")))
    })

    it(`registry import check rejects ${JSON.stringify(source)}`, async () => {
      const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
      const gaps = findRegistryImportGaps({ [file]: `\n${source}\n` })
      assert.ok(gaps.some((gap) => gap.includes(file)), JSON.stringify(gaps))
    })
  }
})

describe("registry checks keep asset extensions", () => {
  const file = "registry/tfl/arrivals/arrivals-board-view.tsx"
  for (const source of [
    'import probeData from "@/lib/tfl/arrivals-empty.json"',
    'import "@/lib/tfl/arrivals-empty.css"',
    'import probeData from "../../../lib/tfl/arrivals-empty.json"',
    'import "../../../lib/tfl/arrivals-empty.css"',
  ]) {
    it(`rejects ${JSON.stringify(source)} in ${file}`, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("registry/")))
    })

    it(`registry import check rejects ${JSON.stringify(source)}`, async () => {
      const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
      const gaps = findRegistryImportGaps({ [file]: `\n${source}\n` })
      assert.ok(gaps.some((gap) => gap.includes(file)), JSON.stringify(gaps))
    })
  }

  it("allows an asset the item ships", async () => {
    assert.deepEqual(
      await boundaryMessages(
        "registry/tfl/brand/tfl-roundel.tsx",
        'import logo from "@/public/transit-logos/underground.svg"'
      ),
      []
    )
  })

  it("registry import check allows an asset the item ships", async () => {
    const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
    assert.deepEqual(
      findRegistryImportGaps({
        "registry/tfl/brand/tfl-roundel.tsx":
          '\nimport logo from "@/public/transit-logos/underground.svg"\\n',
      }),
      []
    )
  })
})

describe("client boundary resolves directory-only specifiers past a same-named sibling", () => {
  // A copy of the server-only lib/tfl/observatory/index.ts sits beside a
  // harmless sibling observatory.ts, both in a folder only this run uses, so
  // concurrent runs never share, lock or remove each other's fixtures.
  const cases = [
    ["observatory/direct.ts", "."],
    ["observatory/direct.ts", "./"],
    ["observatory/direct.ts", "./."],
    ["observatory/nested/direct.ts", ".."],
    ["observatory/nested/direct.ts", "../"],
    ["observatory/nested/direct.ts", "../."],
  ]

  it("rejects directory imports beside a harmless sibling, directly and through a helper", () => {
    const dir = fs.mkdtempSync("lib/tfl/.boundary-sibling-")
    try {
      fs.mkdirSync(dir + "/observatory/nested", { recursive: true })
      fs.copyFileSync("lib/tfl/observatory/index.ts", dir + "/observatory/index.ts")
      fs.writeFileSync(dir + "/observatory.ts", "export const harmless = 42\n")
      const sources = cases.map(([file, specifier]) => [
        dir + "/" + file,
        CLIENT + "export { loadObservatoryPageData } from " + JSON.stringify(specifier),
      ])
      cases.forEach(([, specifier], index) => {
        const helper = dir + "/" + path.posix.dirname(cases[index][0]) + "/helper-" + index + ".ts"
        fs.writeFileSync(
          helper,
          "export { loadObservatoryPageData } from " + JSON.stringify(specifier) + "\n"
        )
        sources.push([
          "app/fixture.tsx",
          CLIENT + 'import "@/' + helper.replace(/\.ts$/, "") + '"',
        ])
      })
      // The harmless sibling itself stays importable.
      sources.push([
        dir + "/observatory/direct.ts",
        CLIENT + 'import { harmless } from "../observatory"',
      ])
      // The graph is built when the config loads, so lint runs in a fresh process.
      const script = [
        'import { ESLint } from "eslint"',
        "const eslint = new ESLint()",
        "const out = []",
        "for (const [filePath, source] of " + JSON.stringify(sources) + ") {",
        "  const [result] = await eslint.lintText(source, { filePath })",
        '  out.push(result.messages.some(({ fatal }) => fatal)',
        '    ? "parse error"',
        '    : result.messages.filter(({ ruleId }) => ruleId?.startsWith("boundaries/")).length)',
        "}",
        "console.log(JSON.stringify(out))",
      ].join("\n")
      const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
        encoding: "utf8",
      })
      assert.equal(run.status, 0, run.stderr)
      const counts = JSON.parse(run.stdout)
      counts.slice(0, -1).forEach((count, index) => {
        assert.ok(count > 0 && count !== "parse error", index + ": " + JSON.stringify(counts))
      })
      assert.equal(counts.at(-1), 0, JSON.stringify(counts))
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("registry checks keep module extension families", () => {
  const file = "registry/tfl/arrivals/arrivals-board-view.tsx"

  for (const specifier of [
    "@/lib/tfl/arrivals-empty.mjs",
    "@/lib/tfl/arrivals-empty.cjs",
    "@/lib/tfl/arrivals-empty.mts",
    "@/lib/tfl/arrivals-empty.cts",
    "../../../lib/tfl/arrivals-empty.mjs",
    "../../../lib/tfl/arrivals-empty.cjs",
    "../../../lib/tfl/arrivals-empty.mts",
    "../../../lib/tfl/arrivals-empty.cts",
  ]) {
    const source = 'import { demo } from "' + specifier + '"'
    it("rejects " + JSON.stringify(source) + " when only the .ts file is shipped", async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("registry/")))
    })

    it("registry import check rejects " + JSON.stringify(source) + " when only the .ts file is shipped", async () => {
      const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
      const gaps = findRegistryImportGaps({ [file]: "\n" + source + "\n" })
      assert.ok(gaps.some((gap) => gap.includes(file)), JSON.stringify(gaps))
    })
  }

  for (const specifier of ["@/lib/tfl/arrivals-empty.js", "../../../lib/tfl/arrivals-empty.js", "@/lib/tfl/arrivals-empty"]) {
    it("allows " + specifier + ", which names the shipped .ts file", async () => {
      assert.deepEqual(await boundaryMessages(file, 'import { arrivalsEmpty } from "' + specifier + '"'), [])
      const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
      assert.deepEqual(
        findRegistryImportGaps({ [file]: '\nimport { arrivalsEmpty } from "' + specifier + '"\n' }),
        []
      )
    })
  }
})

describe("registry checks keep directory-only specifiers when comparing installed paths", () => {
  // lib/tfl/arrivals-empty.ts is shipped, but an index in a folder of the same
  // name, lib/tfl/arrivals-empty/index.ts, is not. A directory specifier names
  // only that index, so it must be rejected even though the sibling is shipped.
  const files = [
    "registry/tfl/arrivals/arrivals-board-view.tsx",
    "registry/tfl/arrivals/arrivals-bound-group.tsx",
  ]
  const directorySpecifiers = [
    "../../../lib/tfl/arrivals-empty/.",
    "../../../lib/tfl/arrivals-empty/./",
    "../../../lib/tfl/arrivals-empty/",
    "../../../lib/tfl/arrivals-empty/..",
    "../../../lib/tfl/arrivals-empty/nested/..",
    "@/lib/tfl/arrivals-empty/.",
    "@/lib/tfl/arrivals-empty/",
    // The registry folder itself and its parent, as "." and "..".
    ".",
    "..",
    "./",
    "../",
    "./.",
    "../.",
  ]

  for (const file of files) {
    for (const specifier of directorySpecifiers) {
      const source = 'export { demo } from "' + specifier + '"'
      it("rejects " + JSON.stringify(source) + " in " + file, async () => {
        const messages = await boundaryMessages(file, source)
        assert.ok(messages.some(({ message }) => message.includes("registry/")))
      })

      it("registry import check rejects " + JSON.stringify(source) + " in " + file, async () => {
        const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
        const gaps = findRegistryImportGaps({ [file]: "\n" + source + "\n" })
        assert.ok(gaps.some((gap) => gap.includes(file)), JSON.stringify(gaps))
      })
    }
  }
})

describe("registry checks apply directory-only rules before utility and UI exemptions", () => {
  // lib/utils.ts and components/ui/skeleton.tsx reach consumers, but an index
  // in a folder of the same name does not. A directory specifier names only
  // that index, so the lib/utils and declared UI exemptions must not accept it.
  const files = [
    "registry/tfl/arrivals/arrivals-board-view.tsx",
    "registry/tfl/arrivals/arrivals-bound-group.tsx",
  ]
  const directorySpecifiers = [
    "../../../lib/utils/.",
    "../../../lib/utils/nested/..",
    "../../../lib/utils/",
    "../../../lib/utils/./",
    "@/lib/utils/.",
    "@/lib/utils/",
    "@/lib/utils/./",
    "../../../components/ui/skeleton/.",
    "../../../components/ui/skeleton/nested/..",
    "../../../components/ui/skeleton/",
    "../../../components/ui/skeleton/./",
    "@/components/ui/skeleton/.",
    "@/components/ui/skeleton/",
    "@/components/ui/skeleton/./",
  ]

  for (const file of files) {
    for (const specifier of directorySpecifiers) {
      const source = 'export { demo } from "' + specifier + '"'
      it("rejects " + JSON.stringify(source) + " in " + file, async () => {
        const messages = await boundaryMessages(file, source)
        assert.ok(messages.some(({ message }) => message.includes("registry/")))
      })

      it("registry import check rejects " + JSON.stringify(source) + " in " + file, async () => {
        const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
        const gaps = findRegistryImportGaps({ [file]: "\n" + source + "\n" })
        assert.ok(gaps.some((gap) => gap.includes(file)), JSON.stringify(gaps))
      })
    }
  }

  for (const specifier of [
    "@/lib/utils",
    "../../../lib/utils",
    "@/lib/utils.js",
    "../../../lib/utils.ts",
    "@/components/ui/skeleton",
    "../../../components/ui/skeleton",
    "@/components/ui/skeleton.tsx",
  ]) {
    it("allows " + specifier + ", which names the ordinary file", async () => {
      for (const file of files) {
        assert.deepEqual(await boundaryMessages(file, 'import { demo } from "' + specifier + '"'), [])
        const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
        assert.deepEqual(
          findRegistryImportGaps({ [file]: '\nimport { demo } from "' + specifier + '"\n' }),
          []
        )
      }
    })
  }
})

describe("registry checks resolve directory specifiers to a shipped index", () => {
  // A copy of the registry manifest ships components/demos/sub/inside/index.ts
  // with the arrivals item. The copy, the validators and the shipped sources
  // live in a folder only this run uses, so concurrent runs never share files.
  const importer = "registry/tfl/arrivals/arrivals-board-view.tsx"
  const index = "components/demos/sub/inside/index.ts"

  const shippedIndexResults = (cases) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "registry-index-"))
    try {
      const registry = JSON.parse(fs.readFileSync("registry.json", "utf8"))
      for (const item of registry.items) {
        for (const file of item.files ?? []) {
          fs.mkdirSync(path.dirname(path.join(dir, file.path)), { recursive: true })
          fs.copyFileSync(file.path, path.join(dir, file.path))
        }
        if ((item.files ?? []).some((file) => file.path === importer)) {
          item.files.push({ path: index, type: "registry:lib", target: index })
        }
      }
      fs.mkdirSync(path.join(dir, path.dirname(index)), { recursive: true })
      fs.writeFileSync(path.join(dir, index), "export const demo = 1\n")
      fs.writeFileSync(path.join(dir, "registry.json"), JSON.stringify(registry))
      for (const folder of ["eslint", "scripts"]) fs.mkdirSync(path.join(dir, folder))
      fs.copyFileSync("eslint/boundaries.mjs", path.join(dir, "eslint/boundaries.mjs"))
      fs.copyFileSync(
        "scripts/check-registry-imports.ts",
        path.join(dir, "scripts/check-registry-imports.ts")
      )
      const nodeModules = findFixtureNodeModules(process.cwd())
      fs.symlinkSync(nodeModules, path.join(dir, "node_modules"))
      const script = [
        'import { ESLint } from "eslint"',
        'import { boundaries } from "./eslint/boundaries.mjs"',
        'import { findRegistryImportGaps } from "./scripts/check-registry-imports.ts"',
        "const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: boundaries })",
        "const out = {}",
        "for (const specifier of " + JSON.stringify(cases) + ") {",
        "  const source = 'export { demo } from \"' + specifier + '\"'",
        "  const [result] = await eslint.lintText(source, { filePath: " + JSON.stringify(importer) + " })",
        "  const gaps = findRegistryImportGaps({ [" + JSON.stringify(importer) + "]: \"\\n\" + source + \"\\n\" })",
        "  out[specifier] = [",
        "    result.messages.some(({ fatal }) => fatal)",
        '      ? "parse error"',
        '      : result.messages.filter(({ ruleId }) => ruleId?.startsWith("boundaries/")).length,',
        "    gaps.filter((gap) => gap.includes('arrivals-board-view')).length,",
        "  ]",
        "}",
        "console.log(JSON.stringify(out))",
      ].join("\n")
      // The validators read registry.json when they load, so they run in a fresh process.
      const run = spawnSync(
        process.execPath,
        ["--import", "tsx", "--input-type=module", "-e", script],
        { cwd: dir, encoding: "utf8" }
      )
      assert.equal(run.status, 0, run.stderr)
      return JSON.parse(run.stdout)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }

  it("accepts alias and relative directory imports of the shipped index", () => {
    const allowed = [
      "@/components/demos/sub/inside/.",
      "@/components/demos/sub/inside/./",
      "@/components/demos/sub/inside/nested/..",
      "@/components/demos/sub/inside/",
      "@/components/demos/sub/inside",
      "@/components/demos/sub/inside/index.js",
      "../../demos/sub/inside/.",
      "../../demos/sub/inside/",
      "../../demos/sub/inside",
      "../../demos/sub/inside/index.js",
    ]
    const results = shippedIndexResults(allowed)
    for (const specifier of allowed) {
      assert.deepEqual(results[specifier], [0, 0], specifier + ": " + JSON.stringify(results))
    }
  })

  it("rejects extension-bearing imports when only an extensionless directory index is shipped", () => {
    const rejected = [
      "../../demos/sub/inside.js",
      "@/components/demos/sub/inside.js",
      "@/components/demos/sub/inside/../inside.js",
      "../../demos/sub/inside.ts",
      "@/components/demos/sub/inside.ts",
    ]
    const results = shippedIndexResults(rejected)
    for (const specifier of rejected) {
      assert.deepEqual(results[specifier], [1, 3], specifier + ": " + JSON.stringify(results))
    }
  })

  it("rejects directory imports whose name carries an extension, which need inside.js/index", () => {
    const rejected = [
      "../../demos/sub/inside.js/.",
      "../../demos/sub/inside.js/",
      "../../demos/sub/inside.js/./",
      "@/components/demos/sub/inside.js/.",
      "@/components/demos/sub/inside.ts/.",
    ]
    const results = shippedIndexResults(rejected)
    for (const specifier of rejected) {
      assert.deepEqual(results[specifier], [1, 3], specifier + ": " + JSON.stringify(results))
    }
  })
})

describe("boundary checks normalise backslash-separated relative specifiers", () => {
  const registryFiles = [
    "registry/tfl/arrivals/arrivals-board-view.tsx",
    "registry/tfl/arrivals/arrivals-bound-group.tsx",
  ]
  const rejectedRegistry = [
    "..\\..\\..\\lib\\version",
    "..\\..\\..\\lib\\utils\\.",
    "..\\..\\..\\components\\ui\\skeleton\\nested\\..",
    "..\\..\\..\\lib\\tfl\\arrivals-empty\\",
  ]

  for (const file of registryFiles) {
    for (const specifier of rejectedRegistry) {
      const source = "export { demo } from " + JSON.stringify(specifier)
      it("rejects " + JSON.stringify(specifier) + " in " + file, async () => {
        const messages = await boundaryMessages(file, source)
        assert.ok(messages.some(({ message }) => message.includes("registry/")))
      })

      it("registry import check rejects " + JSON.stringify(specifier) + " in " + file, async () => {
        const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
        const gaps = findRegistryImportGaps({ [file]: "\n" + source + "\n" })
        assert.ok(gaps.some((gap) => gap.includes(file)), JSON.stringify(gaps))
      })
    }
  }

  for (const [file, source] of [
    ["app/fixture.tsx", '"use client"\nimport ' + JSON.stringify("..\\lib\\tfl\\client")],
    ["lib/tfl/fixture.ts", '"use client"\nimport ' + JSON.stringify(".\\client")],
    ["components/fixture.ts", "import " + JSON.stringify("..\\lib\\redis")],
  ]) {
    it("client boundary rejects " + JSON.stringify(source) + " in " + file, async () => {
      const messages = await boundaryMessages(file, source)
      assert.ok(messages.some(({ message }) => message.includes("Server-only")))
    })
  }
})

describe("registry checks reject explicit UI index imports", () => {
  const explicitUiIndexSpecifiers = [
    "@/components/ui/skeleton/./index",
    "@/components/ui/skeleton/index",
    "@/components/ui/skeleton/index.ts",
    "@/components/ui/skeleton/index.tsx",
    "@/components/ui/skeleton/index.js",
  ]

  const helperFile = "lib/tfl/arrivals-prepare.ts"
  for (const specifier of [...explicitUiIndexSpecifiers, "../../components/ui/skeleton/index"]) {
    const source = 'export { demo } from "' + specifier + '"'
    it("registry import check rejects " + JSON.stringify(specifier) + " in " + helperFile, async () => {
      const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
      const gaps = findRegistryImportGaps({ [helperFile]: "\n" + source + "\n" })
      assert.ok(gaps.some((gap) => gap.includes(helperFile)), JSON.stringify(gaps))
    })
  }

  for (const file of [
    "registry/tfl/arrivals/arrivals-board-view.tsx",
    "registry/tfl/arrivals/arrivals-bound-group.tsx",
  ]) {
    for (const specifier of [...explicitUiIndexSpecifiers, "../../../components/ui/skeleton/index"]) {
      const source = 'export { demo } from "' + specifier + '"'
      it("rejects " + JSON.stringify(specifier) + " in " + file, async () => {
        const messages = await boundaryMessages(file, source)
        assert.ok(messages.some(({ message }) => message.includes("registry/")))
      })

      it("registry import check rejects " + JSON.stringify(specifier) + " in " + file, async () => {
        const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
        const gaps = findRegistryImportGaps({ [file]: "\n" + source + "\n" })
        assert.ok(gaps.some((gap) => gap.includes(file)), JSON.stringify(gaps))
      })
    }
  }

  for (const specifier of ["@/components/ui/skeleton", "@/components/ui/skeleton.tsx", "../../components/ui/skeleton"]) {
    it("allows ordinary UI primitive " + specifier + " in " + helperFile, async () => {
      const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
      assert.deepEqual(
        findRegistryImportGaps({ [helperFile]: '\nimport { Skeleton } from "' + specifier + '"\n' }),
        []
      )
    })
  }
})

describe("registry checks strip query and hash before normalising paths", () => {
  const files = [
    "registry/tfl/arrivals/arrivals-board-view.tsx",
    "registry/tfl/arrivals/arrivals-bound-group.tsx",
  ]
  const rejected = [
    "@/lib/version?raw/../tfl/arrivals-empty",
    "@/lib/version#../tfl/arrivals-empty",
    "../../../lib/version?x=../tfl/arrivals-empty",
    "../../../lib/version#../tfl/arrivals-empty",
    "@/lib/utils/.?raw",
    "@/lib/utils/#frag",
  ]

  for (const file of files) {
    for (const specifier of rejected) {
      const source = 'import "' + specifier + '"'
      it("rejects " + JSON.stringify(specifier) + " in " + file, async () => {
        const messages = await boundaryMessages(file, source)
        assert.ok(messages.some(({ message }) => message.includes("registry/")))
      })

      it("registry import check rejects " + JSON.stringify(specifier) + " in " + file, async () => {
        const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
        const gaps = findRegistryImportGaps({ [file]: "\n" + source + "\n" })
        assert.ok(gaps.some((gap) => gap.includes(file)), JSON.stringify(gaps))
      })
    }
  }

  for (const specifier of ["@/lib/tfl/arrivals-empty?raw", "@/lib/utils?raw"]) {
    it("allows shipped module with query " + specifier, async () => {
      for (const file of files) {
        assert.deepEqual(await boundaryMessages(file, 'import "' + specifier + '"'), [])
        const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
        assert.deepEqual(findRegistryImportGaps({ [file]: '\nimport "' + specifier + '"\n' }), [])
      }
    })
  }
})

describe("registry checks reject relocated utility and UI imports that escape the consumer root", () => {
  const anchor = "registry/tfl/arrivals/arrivals-board-view.tsx"
  const libProbe = "lib/tfl/probe.ts"
  const regProbe = "registry/tfl/probe.ts"

  it("rejects ../../lib/utils from files installed at a shallower target depth", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "registry-relocated-"))
    try {
      const registry = JSON.parse(fs.readFileSync("registry.json", "utf8"))
      for (const item of registry.items) {
        for (const file of item.files ?? []) {
          fs.mkdirSync(path.dirname(path.join(dir, file.path)), { recursive: true })
          fs.copyFileSync(file.path, path.join(dir, file.path))
        }
        if ((item.files ?? []).some((file) => file.path === anchor)) {
          item.files.push(
            { path: libProbe, type: "registry:lib", target: "lib/probe.ts" },
            { path: regProbe, type: "registry:component", target: "lib/registry-probe.ts" }
          )
        }
      }
      for (const probe of [libProbe, regProbe]) {
        fs.mkdirSync(path.dirname(path.join(dir, probe)), { recursive: true })
        fs.writeFileSync(path.join(dir, probe), "export const probe = 1\n")
      }
      // Include the repo's utility and UI files so disk-path resolution matches
      // the real repository layout before consumer relocation.
      for (const repoFile of ["lib/utils.ts", "components/ui/skeleton.tsx"]) {
        fs.mkdirSync(path.dirname(path.join(dir, repoFile)), { recursive: true })
        fs.copyFileSync(repoFile, path.join(dir, repoFile))
      }
      fs.writeFileSync(path.join(dir, "registry.json"), JSON.stringify(registry))
      for (const folder of ["eslint", "scripts"]) fs.mkdirSync(path.join(dir, folder))
      fs.copyFileSync("eslint/boundaries.mjs", path.join(dir, "eslint/boundaries.mjs"))
      fs.copyFileSync(
        "scripts/check-registry-imports.ts",
        path.join(dir, "scripts/check-registry-imports.ts")
      )
      const nodeModules = findFixtureNodeModules(process.cwd())
      fs.symlinkSync(nodeModules, path.join(dir, "node_modules"))
      const script = [
        'import { ESLint } from "eslint"',
        'import { boundaries } from "./eslint/boundaries.mjs"',
        'import { findRegistryImportGaps } from "./scripts/check-registry-imports.ts"',
        "const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: boundaries })",
        "const check = async (file, specifier) => {",
        "  const source = 'export { x } from \"' + specifier + '\"'",
        "  const [result] = await eslint.lintText(source, { filePath: file })",
        "  const gaps = findRegistryImportGaps({ [file]: '\\n' + source + '\\n' })",
        "  return [",
        '    result.messages.filter(({ ruleId }) => ruleId?.startsWith("boundaries/")).length,',
        "    gaps.filter((gap) => gap.includes(file)).length,",
        "  ]",
        "}",
        "const out = {",
        '  libEscapeUtils: await check("lib/tfl/probe.ts", "../../lib/utils"),',
        '  libEscapeUi: await check("lib/tfl/probe.ts", "../../components/ui/skeleton"),',
        '  libValidUtils: await check("lib/tfl/probe.ts", "./utils"),',
        '  libValidParentUtils: await check("lib/tfl/probe.ts", "../lib/utils"),',
        '  regEscapeUtils: await check("registry/tfl/probe.ts", "../../lib/utils"),',
        '  regValidUtils: await check("registry/tfl/probe.ts", "./utils"),',
        "}",
        "console.log(JSON.stringify(out))",
      ].join("\n")
      const run = spawnSync(
        process.execPath,
        ["--import", "tsx", "--input-type=module", "-e", script],
        { cwd: dir, encoding: "utf8" }
      )
      assert.equal(run.status, 0, run.stderr)
      const results = JSON.parse(run.stdout)
      // lib/ files only receive the client-directive rule in ESLint; the
      // standalone checker covers all 3 owning items.
      assert.deepEqual(results.libEscapeUtils, [0, 3], JSON.stringify(results))
      assert.deepEqual(results.libEscapeUi, [0, 3], JSON.stringify(results))
      assert.deepEqual(results.libValidUtils, [0, 0], JSON.stringify(results))
      assert.deepEqual(results.libValidParentUtils, [0, 0], JSON.stringify(results))
      // registry/ files are checked by both ESLint and the standalone checker.
      assert.deepEqual(results.regEscapeUtils, [1, 3], JSON.stringify(results))
      assert.deepEqual(results.regValidUtils, [0, 0], JSON.stringify(results))
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("registry checks read query and hash suffixes across line terminators and literally", () => {
  const files = [
    "registry/tfl/arrivals/arrivals-board-view.tsx",
    "registry/tfl/arrivals/arrivals-bound-group.tsx",
  ]
  const helperFile = "lib/tfl/arrivals-prepare.ts"
  const gapsFor = async (file, source) => {
    const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
    return findRegistryImportGaps({ [file]: "\n" + source + "\n" }).filter((gap) => gap.includes(file))
  }
  const importOf = (specifier) => "import " + JSON.stringify(specifier)
  const exportOf = (specifier) => "export { APP_VERSION } from " + JSON.stringify(specifier)

  // A line terminator inside the query must not stop the suffix from being dropped.
  const lineTerminated = ["\n", "\r", "\r\n", "\u2028", "\u2029"].flatMap((terminator) => [
    "@/lib/version?raw" + terminator + "/../tfl/arrivals-empty",
    "../../../lib/version?raw" + terminator + "/../tfl/arrivals-empty",
    "@/lib/version#x" + terminator + "/../tfl/arrivals-empty",
  ])

  // "?" and "#" can be path characters, so the request as written can name an unshipped file.
  const literalTraversals = [
    "@/lib/tfl/arrivals-empty#x/../../version",
    "../../../lib/utils#x/../version",
    "@/lib/tfl/arrivals-empty?x/../../version",
    "../../../lib/tfl/arrivals-empty#x/../../version",
    "@/lib/tfl/arrivals-empty#x\\..\\..\\version",
    "@/lib/tfl/arrivals-empty?a#x/../../version",
  ]

  for (const file of files) {
    for (const specifier of [...lineTerminated, ...literalTraversals]) {
      it("rejects " + JSON.stringify(specifier) + " in " + file, async () => {
        const source = specifier.includes("#x/") || specifier.includes("?x/") || specifier.includes("?a#")
          ? exportOf(specifier)
          : importOf(specifier)
        const messages = await boundaryMessages(file, source)
        assert.ok(messages.some(({ message }) => message.includes("registry/")), JSON.stringify(messages))
        assert.ok((await gapsFor(file, source)).length > 0)
      })
    }
  }

  it("registry import check rejects " + JSON.stringify("@/lib/utils#x/../version") + " in " + helperFile, async () => {
    assert.ok((await gapsFor(helperFile, exportOf("@/lib/utils#x/../version"))).length > 0)
  })

  for (const specifier of ["@/lib/utils#frag", "@/lib/utils?url", "@/lib/tfl/arrivals-empty#section", "@/lib/utils#x/../utils"]) {
    it("allows shipped module with suffix " + specifier, async () => {
      for (const file of [...files, helperFile]) {
        const source = exportOf(specifier)
        if (file !== helperFile) assert.deepEqual(await boundaryMessages(file, source), [])
        assert.deepEqual(await gapsFor(file, source), [])
      }
    })
  }

  for (const file of ["lib/tfl/fixture.ts", "app/fixture.tsx"]) {
    it("client boundary rejects " + JSON.stringify("@/lib/utils#x/../tfl/client") + " in " + file, async () => {
      const messages = await boundaryMessages(file, '"use client"\n' + importOf("@/lib/utils#x/../tfl/client"))
      assert.ok(messages.some(({ message }) => message.includes("Server-only")), JSON.stringify(messages))
    })

    it("client boundary allows " + JSON.stringify("@/lib/utils#frag") + " in " + file, async () => {
      assert.deepEqual(await boundaryMessages(file, '"use client"\n' + importOf("@/lib/utils#frag")), [])
    })
  }
})

describe("literal readings follow normalised paths, emitted extensions and aliases", () => {
  const files = [
    "registry/tfl/arrivals/arrivals-board-view.tsx",
    "registry/tfl/arrivals/arrivals-bound-group.tsx",
  ]
  const helperFile = "lib/tfl/arrivals-prepare.ts"
  const gapsFor = async (file, source) => {
    const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
    return findRegistryImportGaps({ [file]: "\n" + source + "\n" }).filter((gap) => gap.includes(file))
  }
  const exportOf = (specifier) => "export { APP_VERSION } from " + JSON.stringify(specifier)

  // TypeScript resolves each of these, read as written, to a file the arrivals items do not ship.
  const unshippedLiteralReadings = [
    "@/lib/utils#x/../version/.",
    "../../../lib/utils#x/../version/.",
    "@/lib/utils#x/../version/nested/..",
    "@/lib/utils#x/../version.js",
    "@/lib/utils#x/../version.jsx",
    "@/components/tfl/arrivals/chip-text#x/../bus-arrivals",
    "@/lib/utils#x/../../registry.json",
  ]

  for (const file of files) {
    for (const specifier of unshippedLiteralReadings) {
      it("rejects literal reading " + JSON.stringify(specifier) + " in " + file, async () => {
        const source = exportOf(specifier)
        const messages = await boundaryMessages(file, source)
        assert.ok(messages.some(({ message }) => message.includes("registry/")), JSON.stringify(messages))
        assert.equal((await gapsFor(file, source)).length, 3)
      })
    }
  }

  for (const specifier of unshippedLiteralReadings) {
    it("registry import check rejects literal reading " + JSON.stringify(specifier) + " in " + helperFile, async () => {
      assert.equal((await gapsFor(helperFile, exportOf(specifier))).length, 3)
    })
  }

  for (const specifier of ["@/lib/utils#x/../tfl/client/.", "@/lib/utils#x/../tfl/client.jsx"]) {
    for (const file of ["lib/tfl/fixture.ts", "app/fixture.tsx"]) {
      it("client boundary rejects literal reading " + JSON.stringify(specifier) + " in " + file, async () => {
        const messages = await boundaryMessages(file, '"use client"\nimport ' + JSON.stringify(specifier))
        assert.ok(messages.some(({ message }) => message.includes("Server-only")), JSON.stringify(messages))
      })
    }
  }

  // Normalising the literal reading keeps shipped targets allowed.
  for (const specifier of ["@/lib/utils#x/../utils/.", "@/lib/utils#x/../utils.jsx"]) {
    it("allows literal reading " + JSON.stringify(specifier) + " of a shipped target", async () => {
      for (const file of [...files, helperFile]) {
        const source = exportOf(specifier)
        if (file !== helperFile) assert.deepEqual(await boundaryMessages(file, source), [])
        assert.deepEqual(await gapsFor(file, source), [])
      }
    })
  }
})

describe("literal lookups tolerate query contents that cannot name a file", () => {
  const longQuery = "@/lib/utils?x=" + "a".repeat(3000)
  const nulQuery = "@/lib/utils?x=\u0000"

  for (const specifier of [longQuery, nulQuery]) {
    it("lints " + JSON.stringify(specifier.slice(0, 24)) + " without crashing", async () => {
      const source = "import " + JSON.stringify(specifier)
      for (const file of ["registry/tfl/arrivals/arrivals-board-view.tsx", "registry/tfl/arrivals/arrivals-bound-group.tsx"]) {
        assert.deepEqual(await boundaryMessages(file, source), [])
      }
      for (const file of ["lib/tfl/fixture.ts", "app/fixture.tsx"]) {
        assert.deepEqual(await boundaryMessages(file, '"use client"\n' + source), [])
      }
      const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
      const helper = "registry/tfl/arrivals/arrivals-board-view.tsx"
      assert.deepEqual(
        findRegistryImportGaps({ [helper]: "\n" + source + "\n" }).filter((gap) => gap.includes(helper)),
        []
      )
    })
  }
})

describe("registry checks follow each owner's installed target", () => {
  const probe = "registry/tfl/probe.ts"

  // The same source is installed at lib/a.ts by one owner and under lib/tfl by
  // the others, so "../../lib/utils" escapes the consumer root only for the first.
  for (const shallowLast of [false, true]) {
    it("rejects ../../lib/utils when one owner installs the file shallower" + (shallowLast ? " (listed last)" : ""), () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "registry-multi-owner-"))
      try {
        const registry = JSON.parse(fs.readFileSync("registry.json", "utf8"))
        const targets = [
          ["rail-arrivals-board", "lib/a.ts"],
          ["bus-arrivals-board", "lib/tfl/b.ts"],
          ["river-bus-arrivals-board", "lib/tfl/c.ts"],
        ]
        if (shallowLast) {
          // ownersOf reads registry.items in manifest order, so move the shallow
          // owner (rail) after the other two owners to list it last.
          const ownerNames = targets.map(([name]) => name)
          const positions = registry.items.flatMap((item, index) => (ownerNames.includes(item.name) ? [index] : []))
          const reordered = positions.map((index) => registry.items[index])
          reordered.push(reordered.shift())
          positions.forEach((index, i) => {
            registry.items[index] = reordered[i]
          })
        }
        for (const item of registry.items) {
          for (const file of item.files ?? []) {
            fs.mkdirSync(path.dirname(path.join(dir, file.path)), { recursive: true })
            fs.copyFileSync(file.path, path.join(dir, file.path))
          }
        }
        for (const [name, target] of targets) {
          registry.items.find((item) => item.name === name).files.push({ path: probe, type: "registry:lib", target })
        }
        fs.writeFileSync(path.join(dir, probe), "export const probe = 1\n")
        for (const repoFile of ["lib/utils.ts", "components/ui/skeleton.tsx"]) {
          fs.mkdirSync(path.dirname(path.join(dir, repoFile)), { recursive: true })
          fs.copyFileSync(repoFile, path.join(dir, repoFile))
        }
        fs.writeFileSync(path.join(dir, "registry.json"), JSON.stringify(registry))
        for (const folder of ["eslint", "scripts"]) fs.mkdirSync(path.join(dir, folder))
        fs.copyFileSync("eslint/boundaries.mjs", path.join(dir, "eslint/boundaries.mjs"))
        fs.copyFileSync("scripts/check-registry-imports.ts", path.join(dir, "scripts/check-registry-imports.ts"))
        fs.symlinkSync(findFixtureNodeModules(process.cwd()), path.join(dir, "node_modules"))
        const script = [
          'import { ESLint } from "eslint"',
          'import { boundaries } from "./eslint/boundaries.mjs"',
          'import { findRegistryImportGaps } from "./scripts/check-registry-imports.ts"',
          "const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: boundaries })",
          "const out = {}",
          'for (const specifier of ["../../lib/utils", "../../components/ui/skeleton", "../../lib/tfl/arrivals-empty"]) {',
          '  const source = "export { cn } from " + JSON.stringify(specifier)',
          "  const [result] = await eslint.lintText(source, { filePath: " + JSON.stringify(probe) + " })",
          "  const gaps = findRegistryImportGaps({ [" + JSON.stringify(probe) + "]: \"\\n\" + source + \"\\n\" })",
          "  out[specifier] = [",
          '    result.messages.filter(({ ruleId }) => ruleId?.startsWith("boundaries/")).length,',
          "    gaps.filter((gap) => gap.includes(" + JSON.stringify(probe) + ")).length,",
          "  ]",
          "}",
          "console.log(JSON.stringify(out))",
        ].join("\n")
        const run = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
          cwd: dir,
          encoding: "utf8",
        })
        assert.equal(run.status, 0, run.stderr)
        const results = JSON.parse(run.stdout)
        assert.deepEqual(results["../../lib/utils"], [1, 1], JSON.stringify(results))
        assert.deepEqual(results["../../components/ui/skeleton"], [1, 1], JSON.stringify(results))
        assert.deepEqual(results["../../lib/tfl/arrivals-empty"], [1, 1], JSON.stringify(results))
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    })
  }
})

describe("literal and plain readings resolve trailing slashes, aliases and emitted extensions", () => {
  const files = [
    "registry/tfl/arrivals/arrivals-board-view.tsx",
    "registry/tfl/arrivals/arrivals-bound-group.tsx",
  ]
  const helperFile = "lib/tfl/arrivals-prepare.ts"
  const gapsFor = async (file, source) => {
    const { findRegistryImportGaps } = await import("../scripts/check-registry-imports.ts")
    return findRegistryImportGaps({ [file]: "\n" + source + "\n" }).filter((gap) => gap.includes(file))
  }
  const exportOf = (specifier) => "export { APP_VERSION } from " + JSON.stringify(specifier)
  const registryCount = (messages) => messages.filter(({ message }) => message.startsWith("registry/")).length

  // Runs ESLint and the standalone checker in a fresh process, with optional
  // extra files that exist only while the child runs.
  const freshResults = (sources, extraFiles = {}) => {
    const created = []
    const createdDirs = []
    try {
      for (const [file, text] of Object.entries(extraFiles)) {
        assert.ok(!fs.existsSync(file), file + " already exists")
        // Remember only the directories this test creates, so cleanup never
        // removes a directory that already existed.
        for (let dir = path.dirname(file); dir !== "." && !fs.existsSync(dir); dir = path.dirname(dir)) {
          createdDirs.push(dir)
        }
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, text, { flag: "wx" })
        created.push(file)
      }
      const script = [
        'import { ESLint } from "eslint"',
        'import { findRegistryImportGaps } from "./scripts/check-registry-imports.ts"',
        "const eslint = new ESLint()",
        "const out = []",
        "for (const [filePath, source] of " + JSON.stringify(sources) + ") {",
        "  const [result] = await eslint.lintText(source, { filePath })",
        '  const messages = result.messages.filter(({ ruleId }) => ruleId?.startsWith("boundaries/"))',
        '  const name = filePath.split("/").pop().replace(/\\.tsx?$/, "")',
        "  const gaps = findRegistryImportGaps({ [filePath]: \"\\n\" + source + \"\\n\" }).filter((gap) => gap.includes(name))",
        "  out.push([",
        "    result.messages.some(({ fatal }) => fatal) ? \"parse error\" : messages.length,",
        "    gaps.length,",
        "  ])",
        "}",
        "console.log(JSON.stringify(out))",
      ].join("\n")
      const run = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
        encoding: "utf8",
      })
      assert.equal(run.status, 0, run.stderr)
      return JSON.parse(run.stdout)
    } finally {
      for (const file of created.reverse()) fs.rmSync(file, { force: true })
      for (const dir of createdDirs) {
        if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir)
      }
    }
  }

  // Hidden folders are left out of the eager scan, so a helper there is only
  // loaded when a client file imports it, which is what the lazy cases test.
  const makeLazyDir = () => fs.mkdtempSync(".boundary-lazy-")

  // Trailing "/" and "/./" do not make a literal reading a directory specifier.
  const trailingSlashReadings = [
    "@/lib/utils#x/../version/./",
    "@/lib/utils#x/../version/",
    "@/lib/utils#x/../version//",
    "@/lib/utils#x/../../registry.json/./",
    "@/lib/utils#x/../../registry.json/",
  ]

  for (const file of files) {
    for (const specifier of trailingSlashReadings) {
      it("rejects trailing-slash literal reading " + JSON.stringify(specifier) + " in " + file, async () => {
        const source = exportOf(specifier)
        assert.equal(registryCount(await boundaryMessages(file, source)), 1)
        assert.equal((await gapsFor(file, source)).length, 3)
      })
    }
  }

  for (const specifier of trailingSlashReadings) {
    it("registry import check rejects trailing-slash literal reading " + JSON.stringify(specifier) + " in " + helperFile, async () => {
      assert.equal((await gapsFor(helperFile, exportOf(specifier))).length, 3)
    })
  }

  it("client boundary rejects trailing-slash literal readings of lib/tfl/client, directly and through helpers", () => {
    const sources = []
    const specifiers = ["@/lib/utils#x/../tfl/client/./", "@/lib/utils#x/../tfl/client/"]
    const helpers = []
    const lazyDir = makeLazyDir()
    try {
      specifiers.forEach((specifier, index) => {
        const direct = '"use client"\nimport ' + JSON.stringify(specifier)
        sources.push(["app/fixture.tsx", direct])
        for (const kind of ["eager", "lazy"]) {
          const helper =
            kind === "eager"
              ? "lib/.r14-eager-literal-" + index + ".ts"
              : path.join(lazyDir, "literal-" + index + ".ts")
          fs.writeFileSync(helper, "export * from " + JSON.stringify(specifier) + "\n", { flag: "wx" })
          helpers.push(helper)
          const alias = "@/" + helper.replace(/\.ts$/, "")
          sources.push([
            "app/fixture.tsx",
            kind === "eager"
              ? '"use client"\nimport ' + JSON.stringify(alias)
              : '"use client"\nexport const load = () => import(' + JSON.stringify(alias) + ")",
          ])
        }
      })
      const results = freshResults(sources)
      results.forEach(([count], index) => assert.equal(count, 1, index + ": " + JSON.stringify(results)))
    } finally {
      for (const helper of helpers) fs.rmSync(helper, { force: true })
      fs.rmSync(lazyDir, { recursive: true, force: true })
    }
  })

  // Plain specifiers ending in "/." or "/nested/.." resolve to the file, as TypeScript resolves them.
  it("client boundary rejects plain directory-like imports of lib/tfl/client, directly and through helpers", () => {
    const sources = []
    const specifiers = ["@/lib/tfl/client/.", "@/lib/tfl/client/nested/..", "@/lib/tfl/client/"]
    const helpers = []
    const lazyDir = makeLazyDir()
    try {
      specifiers.forEach((specifier, index) => {
        sources.push(["app/fixture.tsx", '"use client"\nexport { getTflClient } from ' + JSON.stringify(specifier)])
        sources.push(["lib/tfl/fixture.ts", '"use client"\nexport { getTflClient } from ' + JSON.stringify(specifier)])
        for (const kind of ["eager", "lazy"]) {
          const helper =
            kind === "eager"
              ? "lib/.r14-eager-plain-" + index + ".ts"
              : path.join(lazyDir, "plain-" + index + ".ts")
          fs.writeFileSync(helper, "export * from " + JSON.stringify(specifier) + "\n", { flag: "wx" })
          helpers.push(helper)
          const alias = "@/" + helper.replace(/\.ts$/, "")
          sources.push([
            "app/fixture.tsx",
            kind === "eager"
              ? '"use client"\nimport ' + JSON.stringify(alias)
              : '"use client"\nexport const load = () => import(' + JSON.stringify(alias) + ")",
          ])
        }
      })
      sources.push(["app/fixture.tsx", '"use client"\nimport "@/lib/utils"'])
      const results = freshResults(sources)
      results.slice(0, -1).forEach(([count], index) => assert.equal(count, 1, index + ": " + JSON.stringify(results)))
      assert.equal(results.at(-1)[0], 0, JSON.stringify(results))
    } finally {
      for (const helper of helpers) fs.rmSync(helper, { force: true })
      fs.rmSync(lazyDir, { recursive: true, force: true })
    }
  })

  // The "@/components/tfl/*" alias maps to registry/tfl/* before ".." segments resolve.
  const aliasReadings = [
    "@/components/tfl/arrivals/chip-text#x/../../../LICENSE",
    "@/components/tfl/arrivals/chip-text?x/../../../LICENSE",
  ]

  for (const file of files) {
    for (const specifier of aliasReadings) {
      it("rejects alias literal reading " + JSON.stringify(specifier) + " in " + file, async () => {
        const source = "import " + JSON.stringify(specifier)
        assert.equal(registryCount(await boundaryMessages(file, source)), 1)
        assert.equal((await gapsFor(file, source)).length, 3)
      })
    }
  }

  it("registry import check rejects alias literal readings that climb out of registry/tfl in " + helperFile, async () => {
    for (const specifier of aliasReadings) {
      assert.equal((await gapsFor(helperFile, "import " + JSON.stringify(specifier))).length, 3)
    }
  })

  it("finds a virtual registry/probe.ts through the alias, in registry files and client code", () => {
    const specifier = "@/components/tfl/arrivals/chip-text#x/../../../probe"
    const lazyDir = makeLazyDir()
    const eager = "lib/.r14-eager-probe.ts"
    const lazy = path.join(lazyDir, "probe.ts")
    const sources = [
      ...files.map((file) => [file, "import " + JSON.stringify(specifier)]),
      [helperFile, "import " + JSON.stringify(specifier)],
      ["app/fixture.tsx", '"use client"\nimport ' + JSON.stringify(specifier)],
      ["app/fixture.tsx", '"use client"\nimport "@/' + eager.replace(/\.ts$/, "") + '"'],
      ["app/fixture.tsx", '"use client"\nexport const load = () => import("@/' + lazy.replace(/\.ts$/, "") + '")'],
    ]
    let results
    try {
      results = freshResults(sources, {
        "registry/probe.ts": 'import "node:fs"\n',
        [eager]: "export * from " + JSON.stringify(specifier) + "\n",
        [lazy]: "export * from " + JSON.stringify(specifier) + "\n",
      })
    } finally {
      fs.rmSync(lazyDir, { recursive: true, force: true })
    }
    assert.deepEqual(results, [[2, 3], [2, 3], [0, 3], [1, 0], [1, 0], [1, 0]], JSON.stringify(results))
  })

  it("resolves .js and .jsx literal readings to each other, but not .js to .mjs", () => {
    const specifiers = [
      "@/lib/utils#x/../onlyjs.jsx",
      "@/lib/utils#x/../onlyjsx.js",
      "@/lib/utils#x/../onlym.mjs",
      "@/lib/utils#x/../onlyc.cjs",
      "@/lib/utils#x/../../eslint.config.js",
    ]
    const sources = specifiers.flatMap((specifier) => [
      ...files.map((file) => [file, exportOf(specifier)]),
      [helperFile, exportOf(specifier)],
      ["app/fixture.tsx", '"use client"\nimport ' + JSON.stringify(specifier)],
    ])
    const results = freshResults(sources, {
      "lib/onlyjs.js": 'import "node:fs"\n',
      "lib/onlyjsx.jsx": 'import "node:fs"\n',
      "lib/onlym.mts": 'import "node:fs"\n',
      "lib/onlyc.cts": 'import "node:fs"\n',
    })
    assert.deepEqual(
      results,
      [
        [2, 3], [2, 3], [0, 3], [1, 0],
        [2, 3], [2, 3], [0, 3], [1, 0],
        [2, 3], [2, 3], [0, 3], [1, 0],
        [2, 3], [2, 3], [0, 3], [1, 0],
        [0, 0], [0, 0], [0, 0], [0, 0],
      ],
      JSON.stringify(results)
    )
  })

  it("client boundary follows .js and .jsx literal readings through helpers", () => {
    const specifiers = ["@/lib/utils#x/../onlyjs.jsx", "@/lib/utils#x/../onlyjsx.js"]
    const extra = {
      "lib/onlyjs.js": 'import "node:fs"\n',
      "lib/onlyjsx.jsx": 'import "node:fs"\n',
    }
    const sources = []
    const lazyDir = makeLazyDir()
    specifiers.forEach((specifier, index) => {
      for (const kind of ["eager", "lazy"]) {
        const helper =
          kind === "eager" ? "lib/.r14-eager-ext-" + index + ".ts" : path.join(lazyDir, "ext-" + index + ".ts")
        extra[helper] = "export * from " + JSON.stringify(specifier) + "\n"
        const alias = "@/" + helper.replace(/\.ts$/, "")
        sources.push([
          "app/fixture.tsx",
          kind === "eager"
            ? '"use client"\nimport ' + JSON.stringify(alias)
            : '"use client"\nexport const load = () => import(' + JSON.stringify(alias) + ")",
        ])
      }
    })
    let results
    try {
      results = freshResults(sources, extra)
    } finally {
      fs.rmSync(lazyDir, { recursive: true, force: true })
    }
    assert.deepEqual(results, [[1, 0], [1, 0], [1, 0], [1, 0]], JSON.stringify(results))
  })

  it("finds a virtual index.json through an extensionless literal reading", () => {
    const sources = files.map((file) => [file, "import " + JSON.stringify("@/lib/utils#x/../demo")])
    sources.push([helperFile, "import " + JSON.stringify("@/lib/utils#x/../demo")])
    const demoDir = fs.mkdtempSync("lib/.boundary-demo-")
    const specifier = "@/lib/utils#x/../" + path.basename(demoDir)
    const demoSources = files.map((file) => [file, "import " + JSON.stringify(specifier)])
    demoSources.push([helperFile, "import " + JSON.stringify(specifier)])
    let results
    try {
      results = freshResults(demoSources, { [path.join(demoDir, "index.json")]: "{}\n" })
    } finally {
      fs.rmSync(demoDir, { recursive: true, force: true })
    }
    assert.deepEqual(results, [[1, 3], [1, 3], [0, 3]], JSON.stringify(results))
  })

  it("registry import check rethrows genuine filesystem errors and treats missing paths as absent", () => {
    const script = [
      'import fs from "node:fs"',
      'import { syncBuiltinESMExports } from "node:module"',
      "const real = fs.statSync",
      "let fault = null",
      "fs.statSync = (candidate, ...args) => {",
      '  if (fault && String(candidate).endsWith("/lib/version.ts")) {',
      '    throw Object.assign(new Error(fault + ": injected"), { code: fault })',
      "  }",
      "  return real(candidate, ...args)",
      "}",
      "syncBuiltinESMExports()",
      'const { findRegistryImportGaps } = await import("./scripts/check-registry-imports.ts")',
      "const out = {}",
      'const file = "registry/tfl/arrivals/arrivals-board-view.tsx"',
      'for (const code of [null, "ENOENT", "ENOTDIR", "ENAMETOOLONG", "ERR_INVALID_ARG_VALUE", "EIO", "EACCES", "ELOOP", "EPERM", "EMFILE"]) {',
      "  fault = code",
      "  try {",
      "    const gaps = findRegistryImportGaps({ [file]: '\\nexport { APP_VERSION } from \"@/lib/utils#x/../version\"\\n' })",
      "    out[code] = gaps.filter((gap) => gap.includes(file)).length",
      "  } catch (error) {",
      '    out[code] = "threw " + error.code',
      "  }",
      "}",
      "console.log(JSON.stringify(out))",
    ].join("\n")
    const run = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
      encoding: "utf8",
    })
    assert.equal(run.status, 0, run.stderr)
    assert.deepEqual(JSON.parse(run.stdout), {
      null: 3,
      ENOENT: 0,
      ENOTDIR: 0,
      ENAMETOOLONG: 0,
      ERR_INVALID_ARG_VALUE: 0,
      EIO: "threw EIO",
      EACCES: "threw EACCES",
      ELOOP: "threw ELOOP",
      EPERM: "threw EPERM",
      EMFILE: "threw EMFILE",
    })
  })
  it("temporary fixture cleanup keeps a directory that already existed", () => {
    const dir = "lib/.boundary-existing-" + process.pid
    assert.ok(!fs.existsSync(dir), dir + " already exists")
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, "keep.ts"), "export const keep = 1\n")
    try {
      freshResults([[helperFile, "export const untouched = 1"]], { [path.join(dir, "index.json")]: "{}\n" })
      assert.ok(fs.existsSync(path.join(dir, "keep.ts")), "cleanup removed a file it did not create")
      assert.ok(!fs.existsSync(path.join(dir, "index.json")), "cleanup left its own fixture behind")
      // A fixture whose file already exists fails before writing, and still keeps the directory.
      fs.writeFileSync(path.join(dir, "index.json"), "{}\n")
      assert.throws(() => freshResults([[helperFile, "export const untouched = 1"]], { [path.join(dir, "index.json")]: "{}\n" }))
      assert.ok(fs.existsSync(path.join(dir, "keep.ts")), "cleanup removed a file it did not create")
      assert.ok(fs.existsSync(path.join(dir, "index.json")), "cleanup removed a file it did not create")
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it("literal directory-shaped readings also reach an unshipped server-only index beside a shipped sibling", () => {
    const specifiers = [
      "../../../lib/utils#x/../utils/",
      "../../../lib/utils#x/../utils/./",
      "../../../lib/utils#x/../utils/.",
      "../../../lib/utils#x/../utils/nested/..",
      "@/lib/utils#x/../utils/",
    ]
    const sources = specifiers.flatMap((specifier) => [
      ...files.map((file) => [file, exportOf(specifier)]),
      [helperFile, exportOf(specifier)],
    ])
    const results = freshResults(sources, { "lib/utils/index.ts": 'import "node:fs"\n' })
    results.forEach(([count, gaps], index) => {
      if (index % 3 !== 2) assert.equal(count, 2, index + ": " + JSON.stringify(results))
      assert.equal(gaps, 3, index + ": " + JSON.stringify(results))
    })
    const client = freshResults(
      [
        ["app/fixture.tsx", '"use client"\nimport "../lib/utils#x/../utils/"'],
        ["app/fixture.tsx", '"use client"\nimport "@/lib/utils#x/../utils/"'],
      ],
      { "lib/utils/index.ts": 'import "node:fs"\n' }
    )
    assert.deepEqual(client, [[1, 0], [1, 0]], JSON.stringify(client))
  })

  it("client boundary accepts relative directory imports whose index is harmless", () => {
    const specifiers = ["../lib/shadow/", "../lib/shadow//", "../lib/shadow/./", "../lib/shadow/nested/../", "../lib/shadow/?raw"]
    const results = freshResults(
      specifiers.map((specifier) => ["app/fixture.tsx", '"use client"\nimport ' + JSON.stringify(specifier)]),
      { "lib/shadow.ts": 'import "node:fs"\n', "lib/shadow/index.ts": "export const n = 1\n" }
    )
    assert.deepEqual(results, specifiers.map(() => [0, 0]), JSON.stringify(results))
  })

  it("client boundary follows directory-like imports that carry a query or fragment", () => {
    const specifiers = [
      "@/lib/tfl/client/.#frag",
      "@/lib/tfl/client/.?raw",
      "@/lib/tfl/client/?url",
      "@/lib/tfl/client/nested/..#frag",
      "../lib/tfl/client/.#frag",
    ]
    const results = freshResults(
      specifiers.map((specifier) => ["app/fixture.tsx", '"use client"\nimport ' + JSON.stringify(specifier)])
    )
    assert.deepEqual(results, specifiers.map(() => [1, 0]), JSON.stringify(results))
  })

  it("resolves written .ts, .tsx, .mts and .cts extensions to their source family", () => {
    const specifiers = [
      "@/lib/utils#x/../version.tsx",
      "@/lib/utils#x/../../eslint.config.mts",
      "@/lib/utils#x/../onlyts.js",
      "@/lib/utils#x/../../eslint.config.js",
    ]
    const sources = specifiers.flatMap((specifier) => [
      ...files.map((file) => [file, exportOf(specifier)]),
      [helperFile, exportOf(specifier)],
    ])
    sources.push(["app/fixture.tsx", '"use client"\nimport "@/lib/utils#x/../tfl/client.tsx"'])
    const results = freshResults(sources, { "lib/onlyts.ts": 'import "node:fs"\n' })
    assert.deepEqual(
      results,
      [
        [1, 3], [1, 3], [0, 3],
        [2, 3], [2, 3], [0, 3],
        [2, 3], [2, 3], [0, 3],
        [0, 0], [0, 0], [0, 0],
        [1, 0],
      ],
      JSON.stringify(results)
    )
  })

  it("registry import check finds .mts, .cts and .cjs directory indexes like ESLint", () => {
    const specifiers = ["@/lib/utils#x/../idxmts", "@/lib/utils#x/../idxcts", "@/lib/utils#x/../idxcjs"]
    const sources = specifiers.flatMap((specifier) => [
      ...files.map((file) => [file, exportOf(specifier)]),
      [helperFile, exportOf(specifier)],
    ])
    const results = freshResults(sources, {
      "lib/idxmts/index.mts": 'import "node:fs"\n',
      "lib/idxcts/index.cts": 'import "node:fs"\n',
      "lib/idxcjs/index.cjs": 'import "node:fs"\n',
    })
    assert.deepEqual(results, specifiers.flatMap(() => [[2, 3], [2, 3], [0, 3]]), JSON.stringify(results))
  })
})
