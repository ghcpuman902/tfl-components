/** Whether this browser can give a map a WebGL context, checked on a throwaway canvas. */
export const webglAvailable = (
  createCanvas: () => HTMLCanvasElement = () => document.createElement("canvas")
): boolean => {
  try {
    const canvas = createCanvas()
    // The attributes MapLibre asks for, so the probe fails wherever MapLibre would.
    const attributes: WebGLContextAttributes = {
      alpha: true,
      depth: true,
      stencil: true,
      antialias: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
      failIfMajorPerformanceCaveat: false,
    }
    const gl =
      canvas.getContext("webgl2", attributes) ?? canvas.getContext("webgl", attributes)
    if (!gl) return false
    gl.getExtension("WEBGL_lose_context")?.loseContext()
    return true
  } catch {
    return false
  }
}
