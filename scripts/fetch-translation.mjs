#!/usr/bin/env node
// Fetches the English verse translation used for two-language exercises and
// records exactly where it came from.
//
//   node scripts/fetch-translation.mjs           fetch (resumes where it stopped)
//   node scripts/fetch-translation.mjs --check   compare the file on disk with the record
//
// Source: QuranEnc.com, translation key `english_saheeh` (the text widely
// known as Saheeh International). QuranEnc's terms allow its translations to
// be downloaded and republished unchanged, with the publisher and QuranEnc
// named and the version number stated. The owner uses it for personal study
// only; quran/README.md says what follows from that.
//
// The text is kept byte for byte as delivered. It is written to
// quran/translation/en-saheeh.json, which Git ignores, and its SHA-256, version
// and counts are written to quran/sources.json, which is tracked. The text is
// in no published build: it reaches the owner's devices from private storage
// (npm run files:upload). QCM_BUNDLE_TRANSLATION=1 builds it into a copy for
// this Mac only.
//
// One surah is one request and one small file on disk. A run that is stopped
// loses nothing: the next run fetches only the surahs still missing.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEY = 'english_saheeh';
const API = 'https://quranenc.com/api/v1';
const DIR = join(ROOT, 'quran', 'translation');
const PARTIAL = join(DIR, '.partial');
const OUT = join(DIR, 'en-saheeh.json');
const SOURCES = join(ROOT, 'quran', 'sources.json');
const TEXT = join(ROOT, 'quran', 'text', 'quran-uthmani.txt');
const RECORD_PATH = 'quran/translation/en-saheeh.json';

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Ayahs per surah, counted from the Qur'an text the app already ships. The translation must have the same shape. */
function ayahCounts() {
  const counts = new Map();
  for (const line of readFileSync(TEXT, 'utf8').split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const surah = Number(line.slice(0, line.indexOf('|')));
    counts.set(surah, (counts.get(surah) ?? 0) + 1);
  }
  return counts;
}

function record() {
  const sources = JSON.parse(readFileSync(SOURCES, 'utf8'));
  return { sources, entry: sources.files.find((f) => f.path === RECORD_PATH) };
}

if (process.argv.includes('--check')) {
  const { entry } = record();
  if (!entry) {
    console.log('No translation is recorded in quran/sources.json.');
    process.exit(0);
  }
  if (!existsSync(OUT)) {
    console.log(`Recorded (version ${entry.version}) but not on this machine. Run: npm run translation:fetch`);
    process.exit(0);
  }
  const ok = sha(readFileSync(OUT)) === entry.sha256;
  console.log(ok ? `The translation on disk is the recorded one (version ${entry.version}, ${entry.ayahs} ayahs).` : 'The translation on disk is NOT the recorded one.');
  process.exit(ok ? 0 : 1);
}

async function getJson(url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt >= 4) throw new Error(`${url}: ${err.message}`);
      await sleep(1500 * attempt);
    }
  }
}

mkdirSync(PARTIAL, { recursive: true });
const list = await getJson(`${API}/translations/list/en`);
const meta = (list.translations ?? list).find((t) => t.key === KEY);
if (!meta) throw new Error(`QuranEnc no longer lists the translation "${KEY}".`);
console.log(`QuranEnc lists ${KEY} as "${meta.title}", version ${meta.version}, last updated ${new Date(Number(meta.last_update) * 1000).toISOString().slice(0, 10)}.`);

// Surah files from another version are not mixed in.
const stamp = join(PARTIAL, 'version.txt');
if (existsSync(stamp) && readFileSync(stamp, 'utf8') !== meta.version) rmSync(PARTIAL, { recursive: true, force: true });
mkdirSync(PARTIAL, { recursive: true });
writeFileSync(stamp, meta.version);

const counts = ayahCounts();
let fetched = 0;
for (let surah = 1; surah <= 114; surah += 1) {
  const file = join(PARTIAL, `${String(surah).padStart(3, '0')}.json`);
  if (existsSync(file)) continue;
  const body = await getJson(`${API}/translation/sura/${KEY}/${surah}`);
  const rows = body.result;
  if (!Array.isArray(rows) || rows.length !== counts.get(surah)) throw new Error(`Surah ${surah}: expected ${counts.get(surah)} ayahs, the source gave ${Array.isArray(rows) ? rows.length : 'none'}.`);
  rows.forEach((r, i) => {
    if (Number(r.sura) !== surah || Number(r.aya) !== i + 1 || typeof r.translation !== 'string') throw new Error(`Surah ${surah}: ayah ${i + 1} is out of order or has no text.`);
  });
  // Written under another name first, so a file is either whole or absent.
  writeFileSync(`${file}.tmp`, JSON.stringify(rows.map((r) => [Number(r.sura), Number(r.aya), r.translation, r.footnotes ?? ''])));
  renameSync(`${file}.tmp`, file);
  fetched += 1;
  console.log(`  surah ${surah}: ${rows.length} ayahs saved (${surah} of 114)`);
  await sleep(200);
}

const ayahs = [];
for (const name of readdirSync(PARTIAL).filter((n) => /^\d{3}\.json$/.test(n)).sort()) ayahs.push(...JSON.parse(readFileSync(join(PARTIAL, name), 'utf8')));
if (ayahs.length !== 6236) throw new Error(`Expected 6,236 ayahs, assembled ${ayahs.length}.`);

const retrieved = existsSync(OUT) && fetched === 0 ? JSON.parse(readFileSync(OUT, 'utf8')).source.retrievedAt : new Date().toISOString().slice(0, 10);
const file = {
  format: 'qcm-translation',
  version: 1,
  language: 'en',
  source: {
    name: 'QuranEnc.com',
    key: KEY,
    title: meta.title,
    description: meta.description ?? '',
    knownAs: 'Saheeh International',
    version: meta.version,
    lastUpdate: new Date(Number(meta.last_update) * 1000).toISOString().slice(0, 10),
    retrievedAt: retrieved,
    page: `https://quranenc.com/en/browse/${KEY}`,
    api: `${API}/translation/sura/${KEY}/{surah}`,
  },
  // One row per ayah, in the order of the Qur'an text: surah, ayah, the translation exactly as delivered, its footnotes exactly as delivered.
  ayahs,
};
const text = `${JSON.stringify(file)}\n`;
// A new version replaces the old one. The old one is kept beside it (not tracked), so that the links confirmed on it
// can be carried over where the verse did not change: npm run translation:links
if (existsSync(OUT)) {
  const before = readFileSync(OUT, 'utf8');
  if (before !== text && JSON.parse(before).source.version !== file.source.version) {
    writeFileSync(join(DIR, 'en-saheeh.previous.json'), before);
    const old = new Map(JSON.parse(before).ayahs.map(([s, a, t]) => [`${s}:${a}`, t]));
    const changed = ayahs.filter(([s, a, t]) => old.get(`${s}:${a}`) !== t).length;
    console.log(`Version ${JSON.parse(before).source.version} is replaced by ${file.source.version}: the text of ${changed} of ${ayahs.length} ayahs changed. The old file is kept as quran/translation/en-saheeh.previous.json.`);
  }
}
writeFileSync(OUT, text);

const { sources, entry } = record();
const next = {
  path: RECORD_PATH,
  what: 'English verse translation, one row per ayah as surah, ayah, text, footnotes; kept exactly as delivered',
  source: `QuranEnc.com, translation key ${KEY}, titled "${meta.title}" by the source; the text widely known as Saheeh International`,
  url: `https://quranenc.com/en/browse/${KEY}`,
  api: `${API}/translation/sura/${KEY}/{surah}`,
  licence: 'QuranEnc terms: may be downloaded and republished unchanged; name the publisher and QuranEnc.com; state the version number; keep the transcript information; report notes to the source; keep up to date. The publisher’s own permission for this use is not confirmed (quran/README.md).',
  tracked: false,
  version: meta.version,
  lastUpdate: file.source.lastUpdate,
  retrieved,
  bytes: Buffer.byteLength(text),
  sha256: sha(text),
  ayahs: ayahs.length,
  surahs: 114,
};
// A comparison made against another file says nothing about this one.
if (entry && entry.sha256 !== next.sha256) delete entry.comparedWith;
if (entry) Object.assign(entry, next);
else sources.files.push(next);
writeFileSync(SOURCES, `${JSON.stringify(sources, null, 2)}\n`);
console.log(`Translation saved: ${ayahs.length} ayahs, version ${meta.version}, ${(next.bytes / 1024 / 1024).toFixed(2)} MB, sha256 ${next.sha256.slice(0, 16)}… (${fetched} surahs fetched this run).`);
