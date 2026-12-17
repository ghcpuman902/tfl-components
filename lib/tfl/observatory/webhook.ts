import { createHash, createHmac } from "node:crypto"
import {
  CENSUS_IDS,
  CENSUS_LABELS,
  censusSubjectId,
} from "@/lib/tfl/observatory/census"
import { itemCount } from "@/lib/tfl/observatory/hash"
import { SITE_URL } from "@/lib/site"
import type {
  CanonicalPayload,
  CanonicalRouteBranch,
  ObservatoryDirection,
  ObservatoryObservation,
  ObservatoryState,
  ObservatorySubject,
  ObservatorySubjectKind,
} from "@/lib/tfl/observatory/types"

const TIMEOUT_MS = 5_000
const RETRY_DELAY_MS = 500
const MAX_REMEMBERED_IDS = 200

type Value = string | number | string[]

export type ObservatoryWebhookChange = {
  type:
    | "added"
    | "removed"
    | "renamed"
    | "mode-changed"
    | "service-types-changed"
    | "branch-added"
    | "branch-removed"
    | "stations-changed"
    | "station-order-changed"
    | "count-changed"
  id: string
  name: string
  before?: Value
  after?: Value
}

export type ObservatoryWebhookItem = {
  kind: ObservatorySubjectKind | "census"
  state: ObservatoryState
  /** Confirmed by a second read in the same run (state "changed"). */
  confirmed: boolean
  /** Whether this item also passed the email alert threshold on this run. */
  alerted: boolean
  subjectId: string
  label: string
  line: string | null
  lineName: string | null
  mode: string | null
  direction?: ObservatoryDirection
  summary: string
  details: string[]
  count: { before: number | null; after: number | null } | null
  added: string[]
  removed: string[]
  ids: string[]
  changes: ObservatoryWebhookChange[]
}

export type ObservatoryWebhookPayload = {
  event: "observatory.change"
  observationId: string
  observedAt: string
  alerted: boolean
  items: ObservatoryWebhookItem[]
  observatoryUrl: string
}

export type ObservatoryWebhookOutcome =
  "unconfigured" | "no-diff" | "duplicate" | "sent" | "failed"

type Diff = {
  added: string[]
  removed: string[]
  ids: string[]
  changes: ObservatoryWebhookChange[]
}

const EMPTY: Diff = { added: [], removed: [], ids: [], changes: [] }

const sorted = (values: Iterable<string>): string[] =>
  [...new Set(values)].sort((a, b) => a.localeCompare(b, "en"))

type Member = {
  id: string
  name: string
  modeName?: string
  serviceTypes?: string[]
}

const membershipDiff = (
  previous: readonly Member[],
  next: readonly Member[]
): Diff => {
  const before = new Map(previous.map((item) => [item.id, item]))
  const after = new Map(next.map((item) => [item.id, item]))
  const changes: ObservatoryWebhookChange[] = []
  for (const [id, item] of after) {
    const old = before.get(id)
    if (!old) {
      changes.push({ type: "added", id, name: item.name, after: item.name })
      continue
    }
    if (old.name !== item.name) {
      changes.push({
        type: "renamed",
        id,
        name: item.name,
        before: old.name,
        after: item.name,
      })
    }
    if (old.modeName !== undefined && old.modeName !== item.modeName) {
      changes.push({
        type: "mode-changed",
        id,
        name: item.name,
        before: old.modeName,
        after: item.modeName ?? "",
      })
    }
    const oldTypes = (old.serviceTypes ?? []).join(",")
    const newTypes = (item.serviceTypes ?? []).join(",")
    if (oldTypes !== newTypes) {
      changes.push({
        type: "service-types-changed",
        id,
        name: item.name,
        before: old.serviceTypes ?? [],
        after: item.serviceTypes ?? [],
      })
    }
  }
  for (const [id, item] of before) {
    if (!after.has(id)) {
      changes.push({ type: "removed", id, name: item.name, before: item.name })
    }
  }
  changes.sort(
    (a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name, "en")
  )
  return {
    added: sorted(changes.filter((c) => c.type === "added").map((c) => c.name)),
    removed: sorted(
      changes.filter((c) => c.type === "removed").map((c) => c.name)
    ),
    ids: sorted(changes.map((c) => c.id)),
    changes,
  }
}

const branchKey = (branch: CanonicalRouteBranch): string =>
  branch.name || branch.naptanIds.join(",") || "(unnamed)"

const branchDiff = (
  previous: readonly CanonicalRouteBranch[],
  next: readonly CanonicalRouteBranch[]
): Diff => {
  const before = new Map(previous.map((branch) => [branchKey(branch), branch]))
  const after = new Map(next.map((branch) => [branchKey(branch), branch]))
  const changes: ObservatoryWebhookChange[] = []
  const ids: string[] = []
  for (const [key, branch] of after) {
    const old = before.get(key)
    if (!old) {
      changes.push({
        type: "branch-added",
        id: key,
        name: key,
        after: branch.naptanIds,
      })
      ids.push(...branch.naptanIds)
      continue
    }
    if (old.naptanIds.join(",") === branch.naptanIds.join(",")) continue
    const oldSet = new Set(old.naptanIds)
    const newSet = new Set(branch.naptanIds)
    const moved = [
      ...branch.naptanIds.filter((id) => !oldSet.has(id)),
      ...old.naptanIds.filter((id) => !newSet.has(id)),
    ]
    changes.push({
      type: moved.length === 0 ? "station-order-changed" : "stations-changed",
      id: key,
      name: key,
      before: old.naptanIds,
      after: branch.naptanIds,
    })
    ids.push(...moved)
  }
  for (const [key, branch] of before) {
    if (after.has(key)) continue
    changes.push({
      type: "branch-removed",
      id: key,
      name: key,
      before: branch.naptanIds,
    })
    ids.push(...branch.naptanIds)
  }
  return {
    added: sorted(
      changes.filter((c) => c.type === "branch-added").map((c) => c.name)
    ),
    removed: sorted(
      changes.filter((c) => c.type === "branch-removed").map((c) => c.name)
    ),
    ids: sorted(ids),
    changes,
  }
}

/** Every added, removed and changed entity between two canonical payloads. */
export const structuredDiff = (
  previous: CanonicalPayload | null | undefined,
  next: CanonicalPayload | null | undefined
): Diff => {
  if (!previous || !next) return EMPTY
  if (previous.kind === "line-catalogue" && next.kind === "line-catalogue") {
    return membershipDiff(previous.lines, next.lines)
  }
  if (previous.kind === "stop-points" && next.kind === "stop-points") {
    return membershipDiff(previous.stops, next.stops)
  }
  if (previous.kind === "route-sequence" && next.kind === "route-sequence") {
    return branchDiff(previous.branches, next.branches)
  }
  return EMPTY
}

const observedPayload = (
  subject: ObservatorySubject
): CanonicalPayload | null => {
  if (subject.state === "changed") return subject.baseline?.canonical ?? null
  if (subject.state === "suspect")
    return subject.pendingSuspect?.canonical ?? null
  return null
}

const subjectItem = (
  subject: ObservatorySubject,
  previous: ObservatorySubject | undefined,
  alerted: boolean
): ObservatoryWebhookItem | null => {
  if (subject.state === "current") return null
  const payload = observedPayload(subject)
  const diff = structuredDiff(previous?.baseline?.canonical, payload)
  const isProblem =
    subject.state === "incomplete" || subject.state === "unavailable"
  return {
    kind: subject.kind,
    state: subject.state,
    confirmed: subject.state === "changed",
    alerted,
    subjectId: subject.id,
    label: subject.label,
    line: subject.lineId ?? null,
    lineName: subject.lineName ?? null,
    mode: subject.modeName ?? null,
    ...(subject.direction ? { direction: subject.direction } : {}),
    summary: subject.lastObservation?.summary ?? "",
    details: isProblem
      ? []
      : subject.state === "changed"
        ? (subject.lastChange?.details ?? [])
        : (subject.pendingSuspect?.details ?? []),
    count: {
      before: previous?.baseline?.itemCount ?? null,
      after: payload
        ? itemCount(payload)
        : (subject.lastObservation?.itemCount ?? null),
    },
    ...diff,
  }
}

/**
 * Every diff and TfL response problem the pass observed, with no alert
 * threshold. An empty list means the run saw nothing new.
 */
export const collectObservatoryDiffs = (
  observation: ObservatoryObservation
): ObservatoryWebhookItem[] => {
  const { observedAt, previous, next } = observation
  const alertedIds = new Set(
    observation.alerted.map((event) => event.subjectId)
  )
  const items: ObservatoryWebhookItem[] = []

  for (const subject of Object.values(next.subjects)) {
    if (subject.lastObservation?.at !== observedAt) continue
    const item = subjectItem(
      subject,
      previous.subjects[subject.id],
      alertedIds.has(subject.id)
    )
    if (item) items.push(item)
  }

  for (const id of CENSUS_IDS) {
    const record = next.census?.[id]
    if (!record || record.at !== observedAt) continue
    const unchanged =
      record.state === "current" &&
      record.observedCount === record.baselineCount
    if (unchanged) continue
    const subjectId = censusSubjectId(id)
    items.push({
      kind: "census",
      state: record.state,
      confirmed: false,
      alerted: alertedIds.has(subjectId),
      subjectId,
      label: CENSUS_LABELS[id],
      line: null,
      lineName: null,
      mode: null,
      summary: record.summary,
      details: [],
      count: { before: record.baselineCount, after: record.observedCount },
      added: [],
      removed: [],
      ids: [id],
      changes: [
        {
          type: "count-changed",
          id,
          name: CENSUS_LABELS[id],
          before: record.baselineCount,
          ...(record.observedCount == null
            ? {}
            : { after: record.observedCount }),
        },
      ],
    })
  }

  return items.sort((a, b) => a.subjectId.localeCompare(b.subjectId, "en"))
}

export const buildObservatoryWebhookPayload = (
  observation: ObservatoryObservation,
  siteUrl: string = SITE_URL
): ObservatoryWebhookPayload | null => {
  const items = collectObservatoryDiffs(observation)
  if (items.length === 0) return null
  return {
    event: "observatory.change",
    observationId:
      "obs_" +
      createHash("sha256")
        .update(
          observation.observedAt +
            "\n" +
            items.map((item) => item.subjectId).join("\n")
        )
        .digest("hex")
        .slice(0, 32),
    observedAt: observation.observedAt,
    alerted: items.some((item) => item.alerted),
    items,
    observatoryUrl: siteUrl + "/observatory",
  }
}

export const signObservatoryWebhookBody = (
  body: string,
  secret: string
): string => "sha256=" + createHmac("sha256", secret).update(body).digest("hex")

const sentObservationIds = new Set<string>()

const remember = (id: string) => {
  sentObservationIds.add(id)
  if (sentObservationIds.size <= MAX_REMEMBERED_IDS) return
  const oldest = sentObservationIds.values().next().value
  if (oldest !== undefined) sentObservationIds.delete(oldest)
}

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * POSTs every diff from one observatory pass to OBSERVATORY_WEBHOOK_URL,
 * signed with OBSERVATORY_WEBHOOK_SECRET. Independent of the email alert
 * threshold. Never throws, so it cannot fail the run or the email.
 */
export const sendObservatoryWebhook = async (
  observation: ObservatoryObservation,
  options: {
    env?: Readonly<Record<string, string | undefined>>
    fetchImpl?: typeof fetch
    timeoutMs?: number
    retryDelayMs?: number
  } = {}
): Promise<ObservatoryWebhookOutcome> => {
  try {
    const env = options.env ?? process.env
    const url = env.OBSERVATORY_WEBHOOK_URL?.trim()
    const secret = env.OBSERVATORY_WEBHOOK_SECRET
    if (!url || !secret) return "unconfigured"
    if (!/^https?:\/\//.test(url)) {
      console.warn("[observatory] webhook URL is not http(s); skipped")
      return "unconfigured"
    }

    const payload = buildObservatoryWebhookPayload(observation)
    if (!payload) return "no-diff"
    if (sentObservationIds.has(payload.observationId)) return "duplicate"
    remember(payload.observationId)

    const body = JSON.stringify(payload)
    const headers = {
      "content-type": "application/json",
      "user-agent": "tfl-components-observatory",
      "x-observatory-event": payload.event,
      "idempotency-key": payload.observationId,
      "x-hub-signature-256": signObservatoryWebhookBody(body, secret),
    }
    const fetchImpl = options.fetchImpl ?? fetch
    const timeoutMs = options.timeoutMs ?? TIMEOUT_MS

    let status: number | null = null
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (attempt > 0) await wait(options.retryDelayMs ?? RETRY_DELAY_MS)
      try {
        const response = await fetchImpl(url, {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(timeoutMs),
        })
        status = response.status
        if (response.ok) return "sent"
        if (status < 500) break
      } catch {
        status = null
      }
    }

    sentObservationIds.delete(payload.observationId)
    console.warn("[observatory] webhook delivery failed", {
      status: status ?? "network error or timeout",
    })
    return "failed"
  } catch {
    console.warn("[observatory] webhook delivery failed")
    return "failed"
  }
}
