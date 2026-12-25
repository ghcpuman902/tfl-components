import { AssertionError } from "node:assert/strict"

/**
 * A behaviour check written against an implementation handed in as a
 * parameter. The real module runs it in the unit suite; a broken stand-in can
 * run it too, to prove the check fails when the behaviour breaks.
 *
 * `fix` says what to change in the code when the check fails.
 */
export type Check<Impl> = {
  readonly name: string
  readonly fix: string
  readonly run: (impl: Impl) => void
}

const isAssertionError = (error: unknown): error is Error =>
  error instanceof AssertionError ||
  (error instanceof Error && error.name === "AssertionError")

/**
 * Run a check; a failed assertion is rethrown with the fix in its message.
 * Any other exception, such as a TypeError from a broken implementation, is
 * rethrown unchanged so it is not mistaken for the check's own assertion.
 */
export const runCheck = <Impl>(check: Check<Impl>, impl: Impl): void => {
  try {
    check.run(impl)
  } catch (error) {
    if (!isAssertionError(error)) throw error
    // Keep the original error, with its expected, actual, operator and stack,
    // and only add the check name and fix to its message.
    const cause = error.message.split("\n")[0] ?? ""
    error.message = `${check.name} (${cause}). Fix: ${check.fix}`
    // Node prints an AssertionError's stack, which it formats once from the
    // original message, so a changed message alone never shows the fix. Put
    // the fix on its own line just above the first stack frame.
    const lines = String(error.stack ?? "").split("\n")
    const frame = lines.findIndex((line) => /^\s+at /.test(line))
    const fixLine = `  ${check.name}. Fix: ${check.fix}`
    error.stack =
      frame === -1
        ? [...lines, fixLine].join("\n")
        : [...lines.slice(0, frame), fixLine, ...lines.slice(frame)].join("\n")
    throw error
  }
}

/**
 * A stand-in for a module whose every export is wrong but still the right
 * shape: functions return what the real function returns, emptied (arrays
 * become [], maps empty maps, objects {}, strings "" and numbers -1), so a
 * check fails on its assertion rather than throwing a TypeError.
 */
export const breakExports = <Impl extends object>(impl: Impl): Impl => {
  const wrong = (value: unknown): unknown => {
    if (Array.isArray(value)) return []
    if (value instanceof Map) return new Map()
    if (value instanceof Set) return new Set()
    if (typeof value === "string") return ""
    if (typeof value === "number") return -1
    if (typeof value === "boolean") return !value
    if (value !== null && typeof value === "object") return {}
    return value
  }
  return Object.fromEntries(
    Object.entries(impl).map(([key, value]) => [
      key,
      typeof value === "function"
        ? (...args: unknown[]) => wrong((value as (...a: unknown[]) => unknown)(...args))
        : wrong(value),
    ])
  ) as Impl
}
