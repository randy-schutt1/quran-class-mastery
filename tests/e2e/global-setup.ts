import { createServer, type IncomingMessage, type Server } from 'node:http';
import { CloudCallError, createFakeCloud, type FakeCloud } from '../shared/fake-cloud';

// A stand-in for the sync database's API, for browser tests only. It answers
// the same requests the app sends to Supabase (POST /rest/v1/rpc/<function>)
// by running the real migration on an in-process Postgres. The translation
// from HTTP to SQL here is this project's own approximation of that API, so
// these tests show the app and the database rules working together; they do
// not show Supabase's API itself.
//
// Extra routes for the tests: POST /__test/reset starts a fresh database,
// GET /__test/events returns how many events it holds, and POST
// /__test/outage?on=1 (or on=0) makes the API drop every connection, the way
// a lost network does.

export const CLOUD_PORT = Number(process.env.E2E_CLOUD_PORT ?? 3047);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'apikey,authorization,content-profile,content-type,x-qcm-key',
  'Access-Control-Max-Age': '600',
};

const STATUS: Record<string, number> = { '42501': 401, '23505': 409, PGRST202: 404 };

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  let cloud: FakeCloud = await createFakeCloud();
  let outage = false;
  const server: Server = createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    void (async () => {
      try {
        const path = (req.url ?? '').split('?')[0];
        if (path === '/__test/outage' && req.method === 'POST') {
          outage = (req.url ?? '').includes('on=1');
          return send(200, { outage });
        }
        if (outage && path.startsWith('/rest/')) return void req.socket.destroy();
        if (req.method === 'OPTIONS') return send(200, {});
        if (path === '/__test/reset' && req.method === 'POST') {
          await cloud.close();
          cloud = await createFakeCloud();
          outage = false;
          return send(200, { ok: true });
        }
        if (path === '/__test/events') {
          const [row] = await cloud.admin<{ n: number }>('select count(*)::int as n from quran_mastery.review_events');
          return send(200, row);
        }
        const rpc = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(path);
        if (!rpc || req.method !== 'POST') return send(404, { code: 'PGRST125', message: 'Not found' });
        if (!req.headers.apikey || req.headers['content-profile'] !== 'quran_mastery') return send(401, { code: 'PGRST301', message: 'No API key or schema' });
        const key = typeof req.headers['x-qcm-key'] === 'string' ? req.headers['x-qcm-key'] : null;
        const args = JSON.parse((await readBody(req)) || '{}') as Record<string, unknown>;
        return send(200, await cloud.call(rpc[1], args, key));
      } catch (error) {
        if (error instanceof CloudCallError) return send(STATUS[error.code] ?? 400, { code: error.code, message: error.message });
        return send(500, { code: 'XX000', message: String((error as Error)?.message ?? error) });
      }
    })();
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(CLOUD_PORT, '127.0.0.1', resolve);
  });
  return async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await cloud.close();
  };
}
