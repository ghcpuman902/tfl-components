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

/** Run a check; any failure is rethrown with the fix in its message. */
export const runCheck = <Impl>(check: Check<Impl>, impl: Impl): void => {
  try {
    check.run(impl)
  } catch (error) {
    const cause = error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error)
    throw new AssertionError({
      message: `${check.name} (${cause}). Fix: ${check.fix}`,
    })
  }
}

/**
 * A stand-in for a module whose every export is wrong: functions return
 * nothing, strings are empty and numbers are -1. Any check that still passes
 * against it cannot fail, so it proves nothing.
 */
export const breakExports = <Impl extends object>(impl: Impl): Impl =>
  Object.fromEntries(
    Object.entries(impl).map(([key, value]) => [
      key,
      typeof value === "function"
        ? () => undefined
        : typeof value === "string"
          ? ""
          : typeof value === "number"
            ? -1
            : value,
    ])
  ) as Impl
