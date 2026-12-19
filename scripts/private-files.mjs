#!/usr/bin/env node
// The owner's own files, from this Mac to private storage.
//
// The verse translation and the course PDFs may be used by the owner for
// personal study only, so they are in neither Git nor the hosted app. They are
// kept in a private bucket in the owner's database project, which hands them
// only to a device that presents the sync code (supabase/README.md). This
// script puts them there and checks that they arrived and that nobody else can
// read them.
//
//   node scripts/private-files.mjs prepare   lay out what would be uploaded in work/private-files/ and print it
//   node scripts/private-files.mjs upload    upload what the storage lacks, then tell the database what is there
//   node scripts/private-files.mjs check     read everything back through the public API, with and without a code
//   node scripts/private-files.mjs reader    make the files-only code the browser tests use, and print how to register it
//
// What goes up:
//   quran/translation/en-saheeh.json         unchanged, and only if it is the file recorded in quran/sources.json
//   work/translation-candidates.json         the proposals for reviewing links, WITHOUT the words of the word-by-word
//                                            gloss: the places it points at stay, as positions
//   private-materials/<each course PDF>      only if it is the very file the course was built from (same checksum),
//                                            cut into pieces of at most 40 MB
//
// Uploading changes the owner's cloud project, so it is done only when the
// owner has said so. `prepare` and `check` change nothing anywhere but this Mac.
//
// An upload can be stopped and started again: every piece is recorded in
// work/private-files/uploaded.json as soon as it is up, and the database is
// told about the new list only after every piece is there.

import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ON_REQUEST_BYTES, parsePrivateList, partSizes, withoutGlossText } from '../src/lib/private-list.mjs';
import { COURSE_FILES } from './course-files.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STAGE = join(ROOT, 'work', 'private-files');
const OBJECTS = join(STAGE, 'objects');
const LIST = join(STAGE, 'list.json');
const UPLOADED = join(STAGE, 'uploaded.json');
const BUCKET = 'quran-mastery';
const SCHEMA = 'quran_mastery';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const mb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const stamp = () => new Date().toISOString().slice(11, 19);
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
/** A value as text with the keys of every object in one fixed order, for comparing two copies of the same data. The database hands a stored object back with its keys in its own order. */
const canonical = (value) => JSON.stringify(value, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));

function envLocal() {
  const out = {};
  const file = join(ROOT, '.env.local');
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const at = line.indexOf('=');
      if (at > 0 && !line.trim().startsWith('#')) out[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/^["']|["']$/g, '');
    }
  }
  return { ...out, ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('NEXT_PUBLIC_SUPABASE_') || k === 'QCM_FILES_CODE')) };
}

/** Write one staged object unless the very same bytes are already there. */
function stage(path, data) {
  const file = join(OBJECTS, path);
  if (existsSync(file) && statSync(file).size === data.length && sha(readFileSync(file)) === sha(data)) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
}

/** Lay out what the storage should hold, and return the list that describes it. */
function prepare() {
  const pack = readJson(join(ROOT, COURSE_FILES.pack));
  const packSha = sha(readFileSync(join(ROOT, COURSE_FILES.pack)));
  const linksSha = sha(readFileSync(join(ROOT, COURSE_FILES.links)));
  const recorded = readJson(join(ROOT, 'quran', 'sources.json')).files;
  const notes = [];
  const list = { format: 'qcm-private-files', version: 1, madeAt: '', translation: null, candidates: null, pdfs: [] };

  const translationFile = join(ROOT, 'quran', 'translation', 'en-saheeh.json');
  if (!existsSync(translationFile)) notes.push('No verse translation on this Mac (npm run translation:fetch), so none is uploaded.');
  else {
    const data = readFileSync(translationFile);
    const record = recorded.find((f) => f.path === 'quran/translation/en-saheeh.json');
    if (!record || record.sha256 !== sha(data)) fail('quran/translation/en-saheeh.json is not the file recorded in quran/sources.json. Run: npm run translation:fetch');
    const path = `v1/translation/${record.sha256}.json`;
    stage(path, data);
    list.translation = { path, bytes: data.length, sha256: record.sha256, key: 'english_saheeh', version: record.version };

    const candidatesFile = join(ROOT, 'work', 'translation-candidates.json');
    if (!existsSync(candidatesFile)) notes.push('No proposals file (npm run translation:align), so the review screen will work the proposals out on each device, without a second source.');
    else {
      const made = readJson(candidatesFile);
      const from = made.sources ?? {};
      if (from.translation?.sha256 !== record.sha256 || from.course?.sha256 !== packSha || from.links?.sha256 !== linksSha) fail('work/translation-candidates.json was made from another course, other ayah links or another translation. Run: npm run translation:align');
      const text = `${JSON.stringify(withoutGlossText(made))}\n`;
      // The gloss's own words must not leave this Mac. Refuse to go on if any did.
      if (/"gloss"\s*:/.test(text)) fail('The proposals still carry word-by-word gloss text. Nothing was staged.');
      const data = Buffer.from(text);
      const path = `v1/translation/candidates-${sha(data)}.json`;
      stage(path, data);
      list.candidates = { path, bytes: data.length, sha256: sha(data), translationSha256: record.sha256, courseSha256: packSha };
      const pointed = made.candidates.filter((c) => (c.supported?.length ?? 0) > 0 || (c.suggested?.length ?? 0) > 0).length;
      notes.push(`Proposals: ${made.candidates.length}, of which ${pointed} keep a place the word-by-word source points at. Its words were removed from all of them.`);
    }
  }

  for (const source of pack.sources.filter((s) => s.fileName && /\.pdf$/i.test(s.fileName))) {
    const file = join(ROOT, 'private-materials', source.fileName);
    if (!existsSync(file)) {
      notes.push(`“${source.fileName}” is not in private-materials/ and is not uploaded.`);
      continue;
    }
    const data = readFileSync(file);
    const whole = sha(data);
    if (source.sha256 && source.sha256 !== whole) fail(`private-materials/${source.fileName} is not the file the course was built from (its checksum differs). Nothing was staged for it.`);
    const parts = [];
    let at = 0;
    for (const [i, size] of partSizes(data.length).entries()) {
      const piece = data.subarray(at, at + size);
      const path = `v1/pdf/${whole}/${String(i).padStart(3, '0')}`;
      stage(path, piece);
      parts.push({ path, bytes: size, sha256: sha(piece) });
      at += size;
    }
    list.pdfs.push({ name: source.fileName, bytes: data.length, sha256: whole, onRequest: data.length > ON_REQUEST_BYTES, parts });
  }

  // The list keeps its date unless what it lists has changed.
  const before = existsSync(LIST) ? readJson(LIST) : null;
  const same = before && JSON.stringify({ ...before, madeAt: '' }) === JSON.stringify(list);
  list.madeAt = same ? before.madeAt : new Date().toISOString();
  if (!parsePrivateList(list)) fail('The list that was made is not one the app would accept. Nothing was written.');
  mkdirSync(STAGE, { recursive: true });
  if (!same) writeFileSync(LIST, `${JSON.stringify(list, null, 1)}\n`);
  return { list, notes };
}

const objectsOf = (list) => [list.translation, list.candidates, ...list.pdfs.flatMap((p) => p.parts)].filter(Boolean);

function describe({ list, notes }) {
  const objects = objectsOf(list);
  console.log(`Staged in work/private-files/: ${objects.length} objects, ${mb(objects.reduce((n, o) => n + o.bytes, 0))}.`);
  if (list.translation) console.log(`  Verse translation ${list.translation.key} version ${list.translation.version}: ${mb(list.translation.bytes)}.`);
  if (list.candidates) console.log(`  Proposed links: ${mb(list.candidates.bytes)}.`);
  for (const p of list.pdfs) console.log(`  ${p.name}: ${mb(p.bytes)} in ${p.parts.length} ${p.parts.length === 1 ? 'piece' : 'pieces'}; ${p.onRequest ? 'fetched only on request' : 'arrives by itself'}.`);
  for (const note of notes) console.log(`  ${note}`);
}

function supabase(args, input) {
  return spawnSync('supabase', args, { cwd: ROOT, encoding: 'utf8', input, maxBuffer: 16 * 1024 * 1024 });
}

function upload() {
  const prepared = prepare();
  describe(prepared);
  const { list } = prepared;
  const objects = objectsOf(list);
  const done = existsSync(UPLOADED) ? readJson(UPLOADED) : {};
  const record = (path, hash) => {
    done[path] = hash;
    writeFileSync(`${UPLOADED}.part`, `${JSON.stringify(done, null, 1)}\n`);
    renameSync(`${UPLOADED}.part`, UPLOADED);
  };
  const todo = objects.filter((o) => done[o.path] !== o.sha256);
  console.log(`${stamp()} ${objects.length - todo.length} of ${objects.length} objects are recorded as uploaded; ${todo.length} to go (${mb(todo.reduce((n, o) => n + o.bytes, 0))}).`);
  for (const [i, object] of todo.entries()) {
    const run = supabase(['storage', 'cp', join(OBJECTS, object.path), `ss:///${BUCKET}/${object.path}`, '--experimental', '--linked', '--content-type', 'application/octet-stream', '--cache-control', 'no-store']);
    const said = `${run.stdout ?? ''}${run.stderr ?? ''}`;
    // Every path is named for its contents, so a file already there under this name is this file.
    if (run.status !== 0 && !/already exists|Duplicate/i.test(said)) fail(`${stamp()} Upload stopped at ${object.path}:\n${said.trim()}\nWhat was uploaded so far is recorded; run the same command again to go on.`);
    record(object.path, object.sha256);
    console.log(`${stamp()} ${i + 1}/${todo.length} ${object.path} (${mb(object.bytes)})${run.status === 0 ? '' : ', already there'}`);
  }
  // Only now, with every piece in place, is the database told what is there.
  const sql = `insert into ${SCHEMA}.file_list (slot, body) values (1, $qcm$${JSON.stringify(list)}$qcm$::jsonb)\n  on conflict (slot) do update set body = excluded.body, updated_at = now();\n`;
  const told = supabase(['db', 'query', '--linked', sql]);
  if (told.status !== 0) fail(`${stamp()} The files are up, but the database could not be told:\n${`${told.stdout ?? ''}${told.stderr ?? ''}`.trim()}`);
  console.log(`${stamp()} The database now lists ${objects.length} objects. Next: npm run files:check`);
}

async function check() {
  const env = envLocal();
  const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
  const code = env.QCM_FILES_CODE ?? '';
  if (!url || !key) fail('No database address on this Mac (.env.local).');
  if (!code) fail('No code to read with. Set QCM_FILES_CODE in .env.local (npm run files:reader makes a files-only one).');
  const headers = (k) => ({ apikey: key, Authorization: `Bearer ${key}`, ...(k ? { 'x-qcm-key': k } : {}) });
  const ask = async (k) => {
    const res = await fetch(`${url}/rest/v1/rpc/files`, { method: 'POST', headers: { ...headers(k), 'Content-Type': 'application/json', 'Content-Profile': SCHEMA }, body: '{}' });
    return res.ok ? res.json() : { error: res.status };
  };
  const get = (path, k) => fetch(`${url}/storage/v1/object/authenticated/${BUCKET}/${path}`, { headers: headers(k), cache: 'no-store' });
  const stranger = randomBytes(32).toString('base64url');
  let failed = 0;
  const say = (ok, text) => {
    if (!ok) failed += 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
  };

  const mine = await ask(code);
  say(mine.allowed === true, 'the code on this Mac may read the files');
  const list = parsePrivateList(mine.list);
  say(!!list, 'the database lists what the storage holds');
  if (!list) return process.exit(1);
  if (existsSync(LIST)) say(canonical(readJson(LIST)) === canonical(mine.list), 'that list is the one prepared on this Mac');
  for (const [who, k] of [['no code', null], ['a code that was never registered', stranger]]) {
    const theirs = await ask(k);
    say(theirs.allowed === false && theirs.list == null, `with ${who}, the database says nothing about the files`);
  }

  const objects = objectsOf(list);
  let bytes = 0;
  let whole = 0;
  for (const [i, object] of objects.entries()) {
    const res = await get(object.path, code);
    const data = res.ok ? Buffer.from(await res.arrayBuffer()) : null;
    const same = !!data && data.length === object.bytes && sha(data) === object.sha256;
    bytes += data?.length ?? 0;
    if (same) whole += 1;
    else say(false, `${object.path}: ${res.ok ? 'arrived, but not as it was stored' : `the storage answered ${res.status}`}`);
    if ((i + 1) % 3 === 0 || i === objects.length - 1) console.log(`     ${stamp()} ${i + 1}/${objects.length} read back (${mb(bytes)}), ${whole} whole`);
  }
  // Counted by itself: an earlier check failing must not make this one read as failed.
  say(whole === objects.length, `${whole} of ${objects.length} objects read back whole with the code, each with the size and SHA-256 the list gives (${mb(bytes)})`);

  const probe = objects[0];
  for (const [who, k] of [['no code', null], ['a code that was never registered', stranger]]) {
    const res = await get(probe.path, k);
    say(!res.ok, `with ${who}, the storage hands over nothing (${res.status})`);
  }
  const open = await fetch(`${url}/storage/v1/object/public/${BUCKET}/${probe.path}`, { cache: 'no-store' });
  say(!open.ok, `the bucket has no public address (${open.status})`);
  const listed = await fetch(`${url}/storage/v1/object/list/${BUCKET}`, { method: 'POST', headers: { ...headers(null), 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: 'v1', limit: 10 }) });
  const names = listed.ok ? await listed.json() : [];
  say(!listed.ok || (Array.isArray(names) && names.length === 0), `with no code, the storage lists nothing (${listed.status})`);
  console.log(failed === 0 ? 'The files are in the storage, whole, and only a registered code reads them.' : `${failed} check(s) failed.`);
  process.exit(failed === 0 ? 0 : 1);
}

function reader() {
  const env = envLocal();
  let code = env.QCM_FILES_CODE;
  if (!code) {
    code = randomBytes(32).toString('base64url');
    appendFileSync(join(ROOT, '.env.local'), `\n# A code that can read the owner's files in private storage and nothing else. For the browser tests\n# that check the live site (npm run e2e:hosted) and for npm run files:check. Not a public value.\nQCM_FILES_CODE=${code}\n`);
    console.log('A files-only code was made and saved in .env.local (ignored by Git). It is not shown here.');
  } else console.log('This Mac already has a files-only code in .env.local. It is not shown here.');
  console.log('To register it, the project owner runs this once (only its checksum is stored):\n');
  console.log(`insert into ${SCHEMA}.file_reader (slot, key_hash) values (1, '${sha(code)}')\n  on conflict (slot) do update set key_hash = excluded.key_hash, added_at = now();`);
}

const command = process.argv[2];
if (command === 'prepare') describe(prepare());
else if (command === 'upload') upload();
else if (command === 'check') await check();
else if (command === 'reader') reader();
else {
  console.error('Usage: node scripts/private-files.mjs prepare | upload | check | reader');
  process.exit(2);
}
