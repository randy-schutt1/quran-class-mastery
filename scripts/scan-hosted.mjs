#!/usr/bin/env node
// Checks a deployed copy.
//
// Downloads every file the deployed build lists (build-info.json) into work/hosted-site
// (ignored by Git), confirms the built-in course on the host is byte-for-byte
// this Mac's private-content/course/pack.json (not tracked; scripts/course-files.mjs), and runs the same scan the build uses: no
// course text outside the course files, no PDFs or other private files, no
// credentials. It also confirms that the host has none of the owner's own
// files: the verse translation and its proposals are for personal use and
// reach a device from private storage, never from the published copy.
//
//   node scripts/scan-hosted.mjs https://quran-class-mastery.vercel.app

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COURSE_FILES } from './course-files.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.argv[2] ?? '').replace(/\/$/, '');
if (!/^https?:\/\//.test(base)) {
  console.error('Usage: node scripts/scan-hosted.mjs https://your-deployment.example');
  process.exit(2);
}

const TARGET = join('work', 'hosted-site');
rmSync(join(ROOT, TARGET), { recursive: true, force: true });

const info = await (await fetch(`${base}/build-info.json`, { cache: 'no-store' })).json().catch(() => null);
if (!info || !Array.isArray(info.paths) || info.paths.length === 0) {
  console.error('Could not read the file list from build-info.json.');
  process.exit(1);
}
const paths = ['/build-info.json', ...info.paths];

// The host must keep nothing of the app in the browser: the only service
// worker it may serve is the one that retires the old offline shell.
const worker = await (await fetch(`${base}/sw.js`, { cache: 'no-store' })).text();
if (/addEventListener\(\s*['"]fetch['"]|caches\.open|\.addAll\(/.test(worker)) {
  console.error('The deployed sw.js still serves or stores files. It should only retire the old offline shell.');
  process.exit(1);
}
const version = await (await fetch(`${base}/version.json`, { cache: 'no-store' })).json().catch(() => null);
console.log(`Published build ${version?.build ?? 'unknown'}${version?.build === info.build ? '' : ' (DIFFERENT from build-info.json)'}; no offline shell.`);

let failed = 0;
if (version?.build !== info.build) failed += 1;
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
const tracked = sha(readFileSync(join(ROOT, COURSE_FILES.pack)));
const hostedPack = await fetch(`${base}/course/pack.json`, { cache: 'no-store' });
const hostedManifest = await fetch(`${base}/course/manifest.json`, { cache: 'no-store' });
if (hostedPack.status !== 200 || hostedManifest.status !== 200) {
  console.error(`The built-in course is missing on the host (pack ${hostedPack.status}, manifest ${hostedManifest.status}).`);
  failed += 1;
} else {
  const served = sha(Buffer.from(await hostedPack.arrayBuffer()));
  const manifest = await hostedManifest.json();
  const same = served === tracked && manifest.sha256 === tracked;
  console.log(`Built-in course on the host: ${manifest.counts.vocabulary} words, version ${manifest.version}; ${same ? `identical to ${COURSE_FILES.pack}` : `DIFFERENT from ${COURSE_FILES.pack}`}.`);
  if (!same) failed += 1;
}

for (const [served, tracked] of [['/course/ayah-links.json', COURSE_FILES.links], ['/course/repeated-ayahs.json', COURSE_FILES.repeated], ['/course/quran-uthmani.txt', 'quran/text/quran-uthmani.txt']]) {
  const res = await fetch(base + served, { cache: 'no-store' });
  const same = res.status === 200 && sha(Buffer.from(await res.arrayBuffer())) === sha(readFileSync(join(ROOT, tracked)));
  console.log(`${served}: ${same ? `identical to ${tracked}` : res.status === 200 ? `DIFFERENT from ${tracked}` : `missing (${res.status})`}.`);
  if (!same) failed += 1;
}

// The owner's own files must not be on the host, and the build must name the translation recorded in the project.
const hosted = hostedManifest.status === 200 ? await (await fetch(`${base}/course/manifest.json`, { cache: 'no-store' })).json() : {};
const recorded = JSON.parse(readFileSync(join(ROOT, 'quran', 'sources.json'), 'utf8')).files.find((f) => f.path === 'quran/translation/en-saheeh.json');
for (const path of ['/course/translation-en.json', '/course/translation-candidates.json']) {
  const res = await fetch(base + path, { cache: 'no-store', redirect: 'manual' });
  const absent = res.status === 404;
  console.log(`${path}: ${absent ? 'not on the host' : `ON THE HOST (${res.status}). It belongs in private storage only`}.`);
  if (!absent) failed += 1;
}
if (hosted.translation) {
  console.log('The published build says it carries the verse translation. It must not.');
  failed += 1;
} else if (recorded) {
  const same = hosted.translationPinned?.sha256 === recorded.sha256;
  console.log(`Translation the published build accepts from private storage: ${same ? `version ${hosted.translationPinned.version}, the one recorded in quran/sources.json` : 'NOT the one recorded in quran/sources.json'}.`);
  if (!same) failed += 1;
}

const scan = spawnSync(process.execPath, [join(ROOT, 'scripts', 'scan-artifacts.mjs'), TARGET, '--published'], { stdio: 'inherit' });
process.exit(failed > 0 || scan.status !== 0 ? 1 : 0);
