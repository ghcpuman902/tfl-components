/**
 * Task-completion events for the Customise editor. Lightweight on purpose:
 * one name and a local buffer. The C/D/R split is gone, so nothing is sent
 * to Vercel Analytics.
 */

export const CUSTOMISE_EVENT_NAMES = [
  "customise_station_changed",
  "customise_solo_used",
  "customise_reorder_saved",
  "customise_done",
] as const
export type CustomiseEventName = (typeof CUSTOMISE_EVENT_NAMES)[number]

export type CustomiseEvent = {
  name: CustomiseEventName
  variant: "r"
}

export type CustomiseEventSink = (event: CustomiseEvent) => void

export type CustomiseEventLogger = (name: CustomiseEventName) => void

/** Events stay local now the split is gone. */
export const createCustomiseEventLogger =
  ({ local }: { local: CustomiseEventSink }): CustomiseEventLogger =>
  (name) => {
    local({ name, variant: "r" })
  }
