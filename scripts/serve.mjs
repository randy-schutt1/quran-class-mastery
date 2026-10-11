#!/usr/bin/env node
// Local launcher for the exported app. Serves ./out on localhost and, on this
// Mac only, offers the private course pack and reference PDFs to the import
// screens through /__local/*. Those routes exist only in this script: they are
// not part of the build and cannot be deployed with it.
//
// Usage: node scripts/serve.mjs [--port 3036] [--host 127.0.0.1] [--no-local] [--connect <origin>]

import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'out');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PORT = Number(arg('port', process.env.PORT || 3036));
const HOST = arg('host', process.env.HOST || '127.0.0.1');
const LOCAL = !args.includes('--no-local');

// The one outside address the page may talk to: the sync database, when the
// build was given one (.env.local, the same file the build reads). Browser
// tests pass --connect to allow their stand-in database.
function syncOrigin() {
  let url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const envFile = join(ROOT, '.env.local');
  if (!url && existsSync(envFile)) {
    const line = readFileSync(envFile, 'utf8').split(/\r?\n/).find((l) => l.startsWith('NEXT_PUBLIC_SUPABASE_URL='));
    if (line) url = line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '');
  }
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
}
const CONNECT = ["'self'", syncOrigin(), arg('connect', null)].filter(Boolean).join(' ');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
};

// Next.js inlines small bootstrap scripts, so scripts and styles allow inline.
// Everything else is locked to this origin; blob: is for locally stored PDFs.
// frame-ancestors is 'self', not 'none': a stored PDF is shown in a frame from
// a blob: address, which takes on this page's policy, and WebKit (every browser
// on an iPhone) then refuses to show it in the Library if no page at all may
// frame it. No other site can frame the app either way.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src ${CONNECT}`,
  "frame-src 'self' blob:",
  "object-src 'self' blob:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

const SECURITY = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

const isLoopback = (addr = '') => addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
const isLocalHostHeader = (host = '') => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);

function privatePack() {
  for (const name of ['quran-class-mastery-pack.v2.json', 'quran-85-part-1-foundations-pack.json']) {
    const path = join(ROOT, 'private-content', name);
    if (existsSync(path)) return { name, path, bytes: statSync(path).size };
  }
  return null;
}

function privateMaterials() {
  const dir = join(ROOT, 'private-materials');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.pdf'))
    .map((name) => ({ name, path: join(dir, name), bytes: statSync(join(dir, name)).size }));
}

function send(res, status, headers, body) {
  res.writeHead(status, { ...SECURITY, ...headers });
  res.end(body);
}

function sendFile(res, path, status = 200, extra = {}, head = false) {
  const size = statSync(path).size;
  res.writeHead(status, { ...SECURITY, 'Content-Type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': size, ...extra });
  if (head) return res.end();
  createReadStream(path).pipe(res);
}

function handleLocal(req, res, pathname) {
  // Private files are offered only to a browser on this machine, addressed as localhost.
  if (!LOCAL || !isLoopback(req.socket.remoteAddress) || !isLocalHostHeader(req.headers.host)) {
    return send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not found');
  }
  const noStore = { 'Cache-Control': 'no-store' };
  if (pathname === '/__local/status') {
    const pack = privatePack();
    return send(res, 200, { 'Content-Type': TYPES['.json'], ...noStore }, JSON.stringify({ pack: pack ? { name: pack.name, bytes: pack.bytes } : null, materials: privateMaterials().map(({ name, bytes }) => ({ name, bytes })) }));
  }
  if (pathname === '/__local/pack') {
    const pack = privatePack();
    if (!pack) return send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'No pack on this Mac');
    return sendFile(res, pack.path, 200, noStore);
  }
  if (pathname.startsWith('/__local/material/')) {
    const wanted = decodeURIComponent(pathname.slice('/__local/material/'.length));
    const file = privateMaterials().find((m) => m.name === wanted);
    if (!file) return send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not found');
    return sendFile(res, file.path, 200, noStore);
  }
  return send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not found');
}

const server = createServer((req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' }, 'Method not allowed');
    const url = new URL(req.url ?? '/', 'http://localhost');
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return send(res, 400, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Bad request');
    }
    if (pathname.startsWith('/__local/')) return handleLocal(req, res, pathname);

    const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    let file = resolve(OUT, `.${safe.startsWith(sep) || safe.startsWith('/') ? safe : `/${safe}`}`);
    if (file !== OUT && !file.startsWith(OUT + sep)) return send(res, 403, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Forbidden');
    if (existsSync(file) && statSync(file).isDirectory()) {
      if (!pathname.endsWith('/')) return send(res, 308, { Location: `${pathname}/${url.search}` }, '');
      file = join(file, 'index.html');
    }
    if (!existsSync(file) && existsSync(`${file}.html`)) file = `${file}.html`;
    if (!existsSync(file)) {
      const notFound = join(OUT, '404.html');
      if (existsSync(notFound)) return sendFile(res, notFound, 404, { 'Cache-Control': 'no-cache' }, req.method === 'HEAD');
      return send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not found');
    }
    const immutable = pathname.startsWith('/_next/static/');
    sendFile(res, file, 200, { 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' }, req.method === 'HEAD');
  } catch (err) {
    send(res, 500, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Server error');
    console.error(err);
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Stop the other process, or run with --port <number>.`);
    process.exit(1);
  }
  throw err;
});

if (!existsSync(join(OUT, 'index.html'))) {
  console.error('No build found in ./out. Run: npm run build');
  process.exit(1);
}

server.listen(PORT, HOST, () => {
  const shown = HOST === '127.0.0.1' ? 'localhost' : HOST;
  console.log(`Quran Class Mastery is running at http://${shown}:${PORT}`);
  if (HOST !== '127.0.0.1' && HOST !== 'localhost') console.log('Listening beyond this machine. Use only on a network you trust; private files are still offered to localhost only.');
  const pack = LOCAL ? privatePack() : null;
  console.log(pack ? `Local course pack available to the import screen: private-content/${pack.name}` : 'No local course pack offered (import with the file picker).');
});
