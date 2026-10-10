#!/usr/bin/env node
// Checks a deployed copy for private course text.
//
// Downloads every file the deployed service worker lists into work/hosted-site
// (ignored by Git), confirms the built-in course is absent, and runs the same
// fingerprint scan the build uses. Run it on this Mac, where the private pack
// that the fingerprints come from exists.
//
//   node scripts/scan-hosted.mjs https://quran-class-mastery.vercel.app

import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.argv[2] ?? '').replace(/\/$/, '');
if (!/^https?:\/\//.test(base)) {
  console.error('Usage: node scripts/scan-hosted.mjs https://your-deployment.example');
  process.exit(2);
}

const TARGET = join('work', 'hosted-site');
rmSync(join(ROOT, TARGET), { recursive: true, force: true });

const sw = await (await fetch(`${base}/sw.js`, { cache: 'no-store' })).text();
const list = sw.match(/const PRECACHE = (\[[^\]]*\]);/);
if (!list) {
  console.error('Could not read the file list from sw.js.');
  process.exit(1);
}
const paths = ['/sw.js', ...JSON.parse(list[1])];

let failed = 0;
for (const path of paths) {
  const response = await fetch(base + path, { cache: 'no-store', redirect: 'manual' });
  if (response.status !== 200) {
    console.error(`${response.status} ${path}`);
    failed += 1;
    continue;
  }
  const local = path.endsWith('/') ? `${path}index.html` : path;
  const file = join(ROOT, TARGET, local);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(await response.arrayBuffer()));
}
console.log(`Downloaded ${paths.length - failed} of ${paths.length} files from ${base}.`);

for (const path of ['/course/manifest.json', '/course/pack.json']) {
  const response = await fetch(base + path, { cache: 'no-store', redirect: 'manual' });
  const present = response.status === 200 && (response.headers.get('content-type') ?? '').includes('json');
  console.log(`${path}: ${present ? 'PRESENT' : `absent (${response.status})`}`);
  if (present) failed += 1;
}

const scan = spawnSync(process.execPath, [join(ROOT, 'scripts', 'scan-artifacts.mjs'), TARGET], { stdio: 'inherit' });
process.exit(failed > 0 || scan.status !== 0 ? 1 : 0);
