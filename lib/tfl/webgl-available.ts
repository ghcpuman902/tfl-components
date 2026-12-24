/** Whether this browser can give a map a WebGL context, checked on a throwaway canvas. */
export const webglAvailable = (
  createCanvas: () => HTMLCanvasElement = () => document.createElement("canvas")
): boolean => {
  try {
    const canvas = createCanvas()
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl")
    if (!gl) return false
    gl.getExtension("WEBGL_lose_context")?.loseContext()
    return true
  } catch {
    return false
  }
}
