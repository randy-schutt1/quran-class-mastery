#!/usr/bin/env node
// Checks a deployed copy.
//
// Downloads every file the deployed service worker lists into work/hosted-site
// (ignored by Git), confirms the built-in course on the host is byte-for-byte
// the tracked course/pack.json, and runs the same scan the build uses: no
// course text outside the course files, no PDFs or other private files, no
// credentials.
//
//   node scripts/scan-hosted.mjs https://quran-class-mastery.vercel.app

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

const sha = (data) => createHash('sha256').update(data).digest('hex');
const tracked = sha(readFileSync(join(ROOT, 'course', 'pack.json')));
const hostedPack = await fetch(`${base}/course/pack.json`, { cache: 'no-store' });
const hostedManifest = await fetch(`${base}/course/manifest.json`, { cache: 'no-store' });
if (hostedPack.status !== 200 || hostedManifest.status !== 200) {
  console.error(`The built-in course is missing on the host (pack ${hostedPack.status}, manifest ${hostedManifest.status}).`);
  failed += 1;
} else {
  const served = sha(Buffer.from(await hostedPack.arrayBuffer()));
  const manifest = await hostedManifest.json();
  const same = served === tracked && manifest.sha256 === tracked;
  console.log(`Built-in course on the host: ${manifest.counts.vocabulary} words, version ${manifest.version}; ${same ? 'identical to course/pack.json' : 'DIFFERENT from course/pack.json'}.`);
  if (!same) failed += 1;
}

for (const [served, tracked] of [['/course/ayah-links.json', 'course/ayah-links.json'], ['/course/quran-uthmani.txt', 'quran/text/quran-uthmani.txt']]) {
  const res = await fetch(base + served, { cache: 'no-store' });
  const same = res.status === 200 && sha(Buffer.from(await res.arrayBuffer())) === sha(readFileSync(join(ROOT, tracked)));
  console.log(`${served}: ${same ? `identical to ${tracked}` : res.status === 200 ? `DIFFERENT from ${tracked}` : `missing (${res.status})`}.`);
  if (!same) failed += 1;
}

const scan = spawnSync(process.execPath, [join(ROOT, 'scripts', 'scan-artifacts.mjs'), TARGET], { stdio: 'inherit' });
process.exit(failed > 0 || scan.status !== 0 ? 1 : 0);
