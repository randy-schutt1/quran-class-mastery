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
    let response: Response;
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
      });
    } catch {
      throw new CloudError('offline', 'The database could not be reached.');
    }
    const text = await response.text();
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
