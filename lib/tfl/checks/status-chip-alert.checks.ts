import assert from "node:assert/strict"
import type * as StatusChipAlert from "@/lib/tfl/status-chip-alert"
import type { Check } from "./check"

type Impl = typeof StatusChipAlert

const row = (statusSeverity: number, description: string, category?: string) => ({
  statusSeverity,
  statusSeverityDescription: description,
  disruption: category ? { category } : undefined,
})

export const statusChipAlertChecks: readonly Check<Impl>[] = [
  {
    name: "a part closure is a severe mark",
    fix:
      "add severity 11 (Part Closed) to SEVERE_LEVELS in lib/tfl/status-chip-alert.ts.",
    run: (impl) => {
      assert.equal(impl.statusChipAlertFor(row(11, "Part Closed", "RealTime")), "severe")
    },
  },
  {
    name: "a line with one minor status gets a minor mark and one with none gets nothing",
    fix:
      "make statusChipAlertForLine return the mark of the line's worst current status, and undefined when it has no statuses.",
    run: (impl) => {
      assert.equal(impl.statusChipAlertForLine([row(9, "Minor Delays", "RealTime")]), "minor")
      assert.equal(impl.statusChipAlertForLine(undefined), undefined)
    },
  },
  {
    name: "maps line ids to marks, skipping good lines and rows with no id",
    fix:
      "in statusChipAlertsById, key each row by its trimmed line id, fall back to the trimmed line name, and leave out good-service lines and rows with neither.",
    run: (impl) => {
      const alerts = impl.statusChipAlertsById([
        { line: { id: "central", name: "Central", lineStatuses: [row(6, "Severe Delays", "RealTime")] } },
        { line: { id: " victoria ", name: "Victoria", lineStatuses: [row(9, "Minor Delays", "RealTime")] } },
        { line: { id: "jubilee", name: "Jubilee", lineStatuses: [row(10, "Good Service")] } },
        { line: { id: "", name: " Northern ", lineStatuses: [row(9, "Minor Delays", "RealTime")] } },
        { line: { id: null, name: null, lineStatuses: [row(6, "Severe Delays", "RealTime")] } },
      ])
      assert.equal(alerts.get("central"), "severe")
      assert.equal(alerts.get("victoria"), "minor")
      assert.equal(alerts.has("jubilee"), false)
      assert.equal(alerts.get("Northern"), "minor")
      assert.equal(alerts.size, 3)
    },
  },
]
