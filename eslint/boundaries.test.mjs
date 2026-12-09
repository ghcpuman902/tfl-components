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
