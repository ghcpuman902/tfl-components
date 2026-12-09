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
    run: (impl) => {
      assert.equal(impl.statusChipAlertFor(row(11, "Part Closed", "RealTime")), "severe")
    },
  },
  {
    name: "a line with one minor status gets a minor mark and one with none gets nothing",
    run: (impl) => {
      assert.equal(impl.statusChipAlertForLine([row(9, "Minor Delays", "RealTime")]), "minor")
      assert.equal(impl.statusChipAlertForLine(undefined), undefined)
    },
  },
  {
    name: "maps line ids to marks, skipping good lines and rows with no id",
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
