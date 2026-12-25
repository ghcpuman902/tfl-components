import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { ESLint } from "eslint"

import { boundaries } from "./boundaries.mjs"

const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: boundaries })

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

const boundaryMessages = async (filePath, source) => {
  const [result] = await projectEslint.lintText(source, { filePath })
  return result.messages.filter(({ ruleId }) => ruleId?.startsWith("boundaries/"))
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
        assert.deepEqual(result.messages.filter(({ ruleId }) => ruleId?.startsWith("boundaries/")), [])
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
    ["app/fixture.tsx", `${CLIENT}import { TFL_BLUE } from "@/lib/tfl/brand"`],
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
