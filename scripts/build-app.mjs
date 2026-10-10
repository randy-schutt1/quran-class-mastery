#!/usr/bin/env node
// Builds the app and writes what the open app and the checks read afterwards.
//
// Every build has a name of its own. `next build` is given it, so the app
// carries it (NEXT_PUBLIC_BUILD), and the server publishes it:
//
//   out/version.json     the name of the published build. A copy of the app
//                        that stays open asks for it when it comes to the
//                        front, and loads itself again when it is not the
//                        build that is running (src/lib/keep-current.ts).
//   out/build-info.json  the same name, the size of the export and the list of
//                        exported files (diagnostics, scripts/scan-hosted.mjs).
//   out/sw.js            the worker that retires the offline shell of 0.4.0 to
//                        0.5.0 (scripts/sw-retire.js).
//
// Nothing of the app is kept in the browser any more: there is no offline
// shell, and every opening loads from the server.

import { spawnSync } from 'node:child_process';
import { copyFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'out');
const build = Date.now().toString(36);

const next = spawnSync(process.execPath, [join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next'), 'build'], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, NEXT_PUBLIC_BUILD: build },
});
if (next.status !== 0) process.exit(next.status ?? 1);

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

copyFileSync(join(ROOT, 'scripts', 'sw-retire.js'), join(OUT, 'sw.js'));
writeFileSync(join(OUT, 'version.json'), `${JSON.stringify({ build })}\n`);

const files = walk(OUT)
  .map((f) => relative(OUT, f).split(sep).join('/'))
  .filter((f) => f !== 'build-info.json' && !f.endsWith('.map') && !f.startsWith('.'))
  .sort();
const bytes = files.reduce((n, f) => n + statSync(join(OUT, f)).size, 0);
const paths = files.map((f) => `/${f.split('/').map(encodeURIComponent).join('/')}`);
writeFileSync(join(OUT, 'build-info.json'), JSON.stringify({ build, files: files.length, bytes, builtAt: new Date().toISOString(), paths }));
console.log(`build ${build}: ${files.length} files, ${(bytes / 1024 / 1024).toFixed(2)} MB exported`);
