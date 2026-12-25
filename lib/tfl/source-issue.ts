/**
 * Data-source status types for {@link SourceNotice}.
 *
 * Shaped after the provider plan's `SourceIssue`, with `type` as the
 * discriminator. The installed tfl-ts `tfl-ts/providers` uses `kind`
 * instead, has no `relay-unreachable`, and leaves `envVars` off
 * `CredentialSpec`. `normalizeSourceIssue` accepts either shape, so the
 * component can take issues straight from tfl-ts today and switch to the
 * plan's shape later without changing callers.
 */

export type ProviderId =
  "tfl-unified" | "tfl-trackernet" | "bods" | "nrod" | "relay" | (string & {})

export type Capability =
  | "arrivals"
  | "vehicle-positions"
  | "movements"
  | "berth-steps"
  | "segment-times"

export type TravelMode =
  | "tube"
  | "elizabeth-line"
  | "overground"
  | "dlr"
  | "tram"
  | "bus"
  | "river-bus"
  | "cable-car"
  | "national-rail"

export interface CredentialSpec {
  kind: "api-key" | "username-password" | "url"
  /** Env var names the library reads by default. */
  envVars?: readonly string[]
  /** Config keys for explicit passing, e.g. apiKey for new BodsProvider({ apiKey }). */
  configKeys: readonly string[]
  free: boolean
  signupUrl: string
  docsUrl: string
  /** One plain sentence for UI copy. */
  summary: string
}

/**
 * Plain JSON copy of a source issue. It keeps the original metadata, including
 * names, identifiers, credential summaries, URLs and relay hints, so it is not
 * safe to send to the browser by itself. Pass issues through SourceNotice or
 * buildSourceNoticeLines, or redact those fields, before sending untrusted
 * metadata to the client.
 */
export type SourceIssue =
  | {
      type: "missing-credentials"
      providerId: ProviderId
      name: string
      credentials: CredentialSpec
      affects?: readonly Capability[]
    }
  | {
      type: "invalid-credentials"
      providerId: ProviderId
      name: string
      credentials: CredentialSpec
    }
  | {
      type: "unsupported-runtime"
      providerId: ProviderId
      name: string
      needs: "node" | "relay"
      relayHint?: string
    }
  | {
      type: "relay-unreachable"
      providerId: ProviderId
      name: string
      /** Epoch milliseconds when the relay stopped answering. */
      since: number
    }
  | {
      type: "stale"
      providerId: ProviderId
      name: string
      /** Milliseconds since the last update, when known. */
      ageMs?: number
    }
  | {
      type: "rate-limited"
      providerId: ProviderId
      name?: string
      retryAfterMs?: number
    }
  | {
      type: "no-coverage"
      providerId: ProviderId
      name?: string
      /** When missing, the notice uses mode-neutral copy. */
      mode?: TravelMode
    }
  | { type: "unavailable"; providerId: ProviderId; name?: string }

export type SourceNoticeAudience = "developer" | "visitor"
