import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { webglAvailable } from "@/lib/tfl/webgl-available"

type Context = "webgl" | "webgl2"

const fakeCanvas = (
  supported: readonly Context[],
  lost: Context[],
  asked: string[] = [],
  askedAttributes: (WebGLContextAttributes | undefined)[] = []
) =>
  (() => ({
    getContext: (type: string, attributes?: WebGLContextAttributes) => {
      asked.push(type)
      askedAttributes.push(attributes)
      if (!supported.includes(type as Context)) return null
      return {
        getExtension: (name: string) =>
          name === "WEBGL_lose_context"
            ? { loseContext: () => lost.push(type as Context) }
            : null,
      }
    },
  })) as unknown as () => HTMLCanvasElement

describe("webglAvailable", () => {
  it("is true with WebGL 2, and releases the probe context", () => {
    const lost: Context[] = []
    assert.equal(webglAvailable(fakeCanvas(["webgl2", "webgl"], lost)), true)
    assert.deepEqual(lost, ["webgl2"])
  })

  it("falls back to WebGL 1, and releases that probe context", () => {
    const lost: Context[] = []
    const asked: string[] = []
    assert.equal(webglAvailable(fakeCanvas(["webgl"], lost, asked)), true)
    assert.deepEqual(asked, ["webgl2", "webgl"])
    assert.deepEqual(lost, ["webgl"])
  })

  it("asks for the context attributes MapLibre needs, including a stencil buffer", () => {
    const askedAttributes: (WebGLContextAttributes | undefined)[] = []
    webglAvailable(fakeCanvas(["webgl2"], [], [], askedAttributes))
    assert.equal(askedAttributes[0]?.stencil, true)
    assert.equal(askedAttributes[0]?.powerPreference, "high-performance")
  })

  it("is false when neither context can be made", () => {
    const lost: Context[] = []
    assert.equal(webglAvailable(fakeCanvas([], lost)), false)
    assert.deepEqual(lost, [])
  })

  it("is false when asking for a context throws", () => {
    const throwing = (() => ({
      getContext: () => {
        throw new Error("blocked")
      },
    })) as unknown as () => HTMLCanvasElement
    assert.equal(webglAvailable(throwing), false)
  })
})
