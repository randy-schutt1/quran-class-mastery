import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { join } from 'node:path';
import { CloudCallError, createFakeCloud, type FakeCloud } from '../shared/fake-cloud';

// A stand-in for the sync database's API and its file storage, for browser
// tests only. It answers the same requests the app sends to Supabase:
//
//   POST /rest/v1/rpc/<function>                             by running the real migration on an in-process Postgres
//   GET  /storage/v1/object/authenticated/quran-mastery/…    by handing a file over only when the bucket's rule, from
//                                                            that same migration, shows it to the caller
//
// The translation from HTTP to SQL here is this project's own approximation of
// those services, so these tests show the app and the database rules working
// together; they do not show Supabase's API or its storage service themselves.
//
// Extra routes for the tests:
//   POST /__test/reset            a fresh database and an empty bucket
//   GET  /__test/events           how many events and link decisions the database holds
//   POST /__test/outage?on=1|0    make the API and the storage drop every connection, the way a lost network does
//   POST /__test/stall?on=1|after|0   make them accept every request and never answer, the way a stalled connection
//                                 does; with "after", the request is acted on first and then never answered
//   POST /__test/files            put invented files in the bucket: { list, objects: { path: base64 } }
//   POST /__test/own-files        put the owner's real files there, from what `npm run files:prepare` laid out on
//                                 this Mac (work/private-files/); answers { staged: false } where that is absent
//   POST /__test/reader?code=…    register a files-only code, as the project owner does once

export const CLOUD_PORT = Number(process.env.E2E_CLOUD_PORT ?? 3047);
const BUCKET = 'quran-mastery';
const STAGED = join(process.cwd(), 'work', 'private-files');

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
  // Requests held open without an answer, so they can be let go when the stall ends.
  let stall: 'off' | 'before' | 'after' = 'off';
  const held = new Set<import('node:net').Socket>();
  const hold = (req: IncomingMessage) => {
    held.add(req.socket);
    req.socket.once('close', () => held.delete(req.socket));
  };
  // Files too large to hold in memory are served from where they were staged.
  let onDisk = new Map<string, string>();
  const server: Server = createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    void (async () => {
      try {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const path = url.pathname;
        if (path === '/__test/outage' && req.method === 'POST') {
          outage = url.searchParams.get('on') === '1';
          return send(200, { outage });
        }
        if (path === '/__test/stall' && req.method === 'POST') {
          const on = url.searchParams.get('on');
          stall = on === '1' ? 'before' : on === 'after' ? 'after' : 'off';
          if (stall === 'off') for (const socket of held) socket.destroy();
          return send(200, { stall });
        }
        if (outage && (path.startsWith('/rest/') || path.startsWith('/storage/'))) return void req.socket.destroy();
        if (stall === 'before' && req.method !== 'OPTIONS' && (path.startsWith('/rest/') || path.startsWith('/storage/'))) return void hold(req);
        if (req.method === 'OPTIONS') return send(200, {});
        if (path === '/__test/reset' && req.method === 'POST') {
          await cloud.close();
          cloud = await createFakeCloud();
          onDisk = new Map();
          outage = false;
          stall = 'off';
          for (const socket of held) socket.destroy();
          return send(200, { ok: true });
        }
        if (path === '/__test/events') {
          const [row] = await cloud.admin<{ n: number; decisions: number }>('select (select count(*)::int from quran_mastery.review_events) as n, (select count(*)::int from quran_mastery.link_decisions) as decisions');
          return send(200, row);
        }
        if (path === '/__test/files' && req.method === 'POST') {
          const body = JSON.parse(await readBody(req)) as { list: unknown; objects: Record<string, string> };
          for (const [name, base64] of Object.entries(body.objects)) await cloud.files.put(name, new Uint8Array(Buffer.from(base64, 'base64')));
          await cloud.files.list(body.list);
          return send(200, { ok: true, objects: Object.keys(body.objects).length });
        }
        if (path === '/__test/own-files' && req.method === 'POST') {
          const listFile = join(STAGED, 'list.json');
          if (!existsSync(listFile)) return send(200, { staged: false });
          const list = JSON.parse(readFileSync(listFile, 'utf8')) as { translation: { path: string } | null; candidates: { path: string } | null; pdfs: { parts: { path: string }[] }[] };
          const paths = [list.translation?.path, list.candidates?.path, ...list.pdfs.flatMap((p) => p.parts.map((part) => part.path))].filter((p): p is string => !!p);
          if (!paths.every((p) => existsSync(join(STAGED, 'objects', p)))) return send(200, { staged: false });
          for (const p of paths) {
            onDisk.set(p, join(STAGED, 'objects', p));
            await cloud.files.register(p);
          }
          await cloud.files.list(list);
          return send(200, { staged: true, list });
        }
        if (path === '/__test/reader' && req.method === 'POST') {
          await cloud.files.reader(url.searchParams.get('code') ?? '');
          return send(200, { ok: true });
        }
        const key = typeof req.headers['x-qcm-key'] === 'string' ? req.headers['x-qcm-key'] : null;
        const object = new RegExp(`^/storage/v1/object/authenticated/${BUCKET}/(.+)$`).exec(path);
        if (object && req.method === 'GET') {
          // What the storage service answers for a file that is not there and for one the caller may not read.
          const notFound = () => send(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
          if (!req.headers.apikey) return send(400, { statusCode: '401', error: 'Unauthorized', message: 'No API key' });
          const name = decodeURIComponent(object[1]);
          const file = onDisk.get(name);
          if (file) {
            if (!(await cloud.files.visible(name, key))) return notFound();
            res.writeHead(200, { ...CORS, 'Content-Type': 'application/octet-stream', 'Content-Length': statSync(file).size, 'Cache-Control': 'no-store' });
            return void createReadStream(file).pipe(res);
          }
          const data = await cloud.files.get(name, key);
          if (!data) return notFound();
          res.writeHead(200, { ...CORS, 'Content-Type': 'application/octet-stream', 'Content-Length': data.byteLength, 'Cache-Control': 'no-store' });
          return void res.end(Buffer.from(data));
        }
        const rpc = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(path);
        if (!rpc || req.method !== 'POST') return send(404, { code: 'PGRST125', message: 'Not found' });
        if (!req.headers.apikey || req.headers['content-profile'] !== 'quran_mastery') return send(401, { code: 'PGRST301', message: 'No API key or schema' });
        const args = JSON.parse((await readBody(req)) || '{}') as Record<string, unknown>;
        const result = await cloud.call(rpc[1], args, key);
        // Acted on, and the answer never sent.
        if (stall === 'after') return void hold(req);
        return send(200, result);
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
    for (const socket of held) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await cloud.close();
  };
}
