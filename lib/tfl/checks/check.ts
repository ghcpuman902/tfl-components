/**
 * A behaviour check written against an implementation handed in as a
 * parameter. The real module runs it in the unit suite; a broken stand-in can
 * run it too, to prove the check fails when the behaviour breaks.
 */
export type Check<Impl> = {
  readonly name: string
  readonly run: (impl: Impl) => void
}
