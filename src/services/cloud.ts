// The app's only connection to anything outside the device: optional sync of
// progress with the owner's database. Nothing here runs unless the build was
// given a database address and the owner has turned sync on.
//
// Every call is a function in the quran_mastery schema, reached through the
// database's REST API. The public key below identifies the project and grants
// nothing by itself; what unlocks the owner's rows is the sync code, sent in
// the x-qcm-key header and checked by the database on every call.

export interface CloudConfig {
  url: string;
  key: string;
}

export type CloudProblem =
  /** The request never reached the database: no connection, or it was blocked. */
  | 'offline'
  /**
   * The request was sent and no answer came back in time. It may have arrived
   * and been acted on, or not: nothing is known, so nothing is counted as
   * confirmed. Sending it again is safe, because the database never stores the
   * same answer twice and keeps only the newest version of a record.
   */
  | 'timeout'
  /** The database does not accept this device's sync code. */
  | 'not-registered'
  /** The database refused the request itself; trying again will not help. */
  | 'rejected'
  /** The database or its API is failing or busy; trying again later may work. */
  | 'unavailable';

export class CloudError extends Error {
  constructor(
    readonly problem: CloudProblem,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'CloudError';
  }
}

export type CloudTransport = (fn: string, args: Record<string, unknown>, syncCode: string) => Promise<unknown>;

const SCHEMA = 'quran_mastery';

/**
 * How long one call to the database may take, start to finish. A request can
 * hang for as long as the network likes: a phone that changes network, a
 * connection that accepts and never answers. Without a limit, such a request
 * holds sync's "one at a time" guard for ever and nothing is sent until the
 * app is opened again. With one, the call is given up, reported as not
 * answered, and the next sync starts clean.
 */
export const CLOUD_TIMEOUT_MS = 20_000;
/**
 * For a download, the limit is on silence, not on the whole file: the largest
 * of the owner's files takes minutes on a slow connection. A download is given
 * up when no byte has arrived for this long.
 */
export const DOWNLOAD_IDLE_MS = 30_000;

let timeoutOverride: number | null = null;

/** Tests only: a short limit, so that a test of a stalled request does not take twenty seconds. */
export function setCloudTimeoutForTest(ms: number | null): void {
  timeoutOverride = ms;
}

/** The limit in force. Browser tests set a short one on the page. */
export function cloudTimeout(fallback = CLOUD_TIMEOUT_MS): number {
  if (timeoutOverride !== null) return timeoutOverride;
  const given = typeof window === 'undefined' ? undefined : (window as unknown as { __qcmCloudTimeoutMs?: unknown }).__qcmCloudTimeoutMs;
  return typeof given === 'number' && given > 0 ? given : fallback;
}

/**
 * A stopwatch for one request. `signal` cancels the request when `ms` pass
 * without `touch` being called; `expired` says whether that is why it ended.
 * Always `clear` it, or the timer outlives the request.
 */
export function deadline(ms: number): { signal: AbortSignal; touch: () => void; clear: () => void; expired: () => boolean } {
  const controller = new AbortController();
  let fired = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const arm = () => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      fired = true;
      controller.abort();
    }, ms);
  };
  arm();
  return {
    signal: controller.signal,
    touch: arm,
    clear: () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
    expired: () => fired,
  };
}

/** Where sync would connect, or null when this build has no database configured. */
export function cloudConfig(): CloudConfig | null {
  // Browser tests point the app at a stand-in database with this.
  const override = typeof window === 'undefined' ? undefined : (window as unknown as { __qcmCloud?: Partial<CloudConfig> }).__qcmCloud;
  const url = (override?.url ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const key = (override?.key ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  if (!/^https?:\/\/[^/]+$/.test(url) || key.length === 0) return null;
  return { url, key };
}

export function httpTransport(config: CloudConfig): CloudTransport {
  return async (fn, args, syncCode) => {
    const limit = deadline(cloudTimeout());
    try {
      let response: Response;
      let text: string;
      try {
        response = await fetch(`${config.url}/rest/v1/rpc/${fn}`, {
          method: 'POST',
          cache: 'no-store',
          headers: {
            apikey: config.key,
            Authorization: `Bearer ${config.key}`,
            'Content-Type': 'application/json',
            'Content-Profile': SCHEMA,
            'x-qcm-key': syncCode,
          },
          body: JSON.stringify(args),
          signal: limit.signal,
        });
        // The answer's body is read under the same limit: headers can arrive and the rest never.
        text = await response.text();
      } catch {
        if (limit.expired()) throw new CloudError('timeout', 'The database did not answer in time.');
        throw new CloudError('offline', 'The database could not be reached.');
      }
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = null;
      }
      if (response.ok) return body;
      const code = (body as { code?: string } | null)?.code;
      const detail = (body as { message?: string } | null)?.message ?? `HTTP ${response.status}`;
      if (code === '42501') throw new CloudError('not-registered', detail, code);
      if (response.status >= 500 || response.status === 429 || response.status === 408) throw new CloudError('unavailable', detail, code);
      throw new CloudError('rejected', detail, code);
    } finally {
      limit.clear();
    }
  };
}

let transportOverride: CloudTransport | null = null;

/** Tests only: talk to an in-process database instead of the network. */
export function setCloudTransportForTest(transport: CloudTransport | null): void {
  transportOverride = transport;
}

/** The way to reach the database, or null when sync is not available in this build. */
export function cloudTransport(): CloudTransport | null {
  if (transportOverride) return transportOverride;
  const config = cloudConfig();
  return config ? httpTransport(config) : null;
}
