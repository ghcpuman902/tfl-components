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
