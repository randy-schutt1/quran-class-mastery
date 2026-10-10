#!/usr/bin/env node
// Checks that no private course material or secret reached a place it must
// not be: the build output, or the files Git tracks or has staged.
//
//   node scripts/scan-artifacts.mjs out      scan the exported build
//   node scripts/scan-artifacts.mjs --git    scan tracked + staged files
//
// It looks for forbidden file types, for distinctive strings taken from the
// private pack on this machine (Arabic entries, ayah text, longer glosses),
// and for credential patterns. It prints counts and file names, never the
// matched course text.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2];
if (!target) {
  console.error('Usage: node scripts/scan-artifacts.mjs <directory> | --git');
  process.exit(2);
}

const FORBIDDEN_EXT = new Set(['.pdf', '.docx', '.mp3', '.wav', '.m4a', '.sqlite']);
const FORBIDDEN_PATH = /(^|\/)(private-(materials|content|reference)|work|evidence|public\/course)\//;
// The one place a build may hold the course: the owner's built-in copy.
const BUNDLED_COURSE = /(^|\/)course\/(pack|manifest)\.json$/;
const TEXT_EXT = new Set(['.html', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.css', '.json', '.txt', '.md', '.webmanifest', '.svg', '.map', '.sh', '.yml', '.yaml', '.sql', '.toml', '']);
const SECRET_PATTERNS = [
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['Supabase secret key', /\bsb_secret_[A-Za-z0-9_-]{16,}\b/],
  ['JWT-shaped service key', /\beyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/],
  ['generic secret key', /\bsk-[A-Za-z0-9]{24,}\b/],
];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

let files;
let label;
if (target === '--git') {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
  const staged = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
  files = [...new Set([...tracked, ...staged])].filter((f) => existsSync(join(ROOT, f))).map((f) => join(ROOT, f));
  label = 'tracked and staged files';
} else {
  const dir = join(ROOT, target);
  if (!existsSync(dir)) {
    console.error(`Nothing to scan: ${target} does not exist.`);
    process.exit(2);
  }
  files = walk(dir);
  label = target;
}

// Fingerprints from the private pack, when it is present on this machine.
const fingerprints = [];
const packPath = ['quran-class-mastery-pack.v2.json', 'quran-85-part-1-foundations-pack.json'].map((n) => join(ROOT, 'private-content', n)).find(existsSync);
if (packPath) {
  const pack = JSON.parse(readFileSync(packPath, 'utf8'));
  const vocab = pack.vocabulary ?? pack.vocabularyItems ?? [];
  const examples = pack.examples ?? pack.quranExamples ?? [];
  for (const v of vocab) {
    if ([...v.arabic].length >= 5) fingerprints.push(v.arabic);
    for (const m of v.meanings ?? v.englishMeanings ?? []) if (m.trim().split(/\s+/).length >= 4) fingerprints.push(m);
  }
  for (const e of examples) fingerprints.push([...e.arabicText].slice(0, 24).join(''));
}
const unique = [...new Set(fingerprints)].filter((s) => s.length >= 5);

const findings = [];
const bundled = [];
let scannedText = 0;
for (const file of files) {
  const rel = relative(ROOT, file);
  if (target !== '--git' && BUNDLED_COURSE.test(rel)) {
    bundled.push(rel);
    continue;
  }
  const ext = extname(file).toLowerCase();
  if (FORBIDDEN_EXT.has(ext)) findings.push({ file: rel, problem: `forbidden file type ${ext}` });
  if (target === '--git' ? FORBIDDEN_PATH.test(rel) : /(^|\/)__local(\/|$)/.test(rel)) findings.push({ file: rel, problem: 'private or local-only path' });
  if (!TEXT_EXT.has(ext) || statSync(file).size > 20 * 1024 * 1024) continue;
  const text = readFileSync(file, 'utf8');
  scannedText += 1;
  let hits = 0;
  for (const fp of unique) if (text.includes(fp)) hits += 1;
  if (hits > 0) findings.push({ file: rel, problem: `${hits} string(s) from the private course pack` });
  for (const [name, re] of SECRET_PATTERNS) if (re.test(text)) findings.push({ file: rel, problem: `looks like a ${name}` });
}

console.log(`Scanned ${files.length} files (${scannedText} as text) in ${label}; ${unique.length} private-pack fingerprints${packPath ? '' : ' (no private pack on this machine, content check skipped)'}.`);
if (bundled.length > 0) {
  console.log(`NOTE: this build has the course built in (${bundled.join(', ')}), as the owner asked. It is fine on this Mac. Publishing this build publishes the course text; use "npm run build:public" for a copy without it.`);
}
if (findings.length === 0) {
  console.log(`Clean: no private course text${bundled.length ? ' outside the built-in course' : ''}, forbidden files or credentials found.`);
} else {
  for (const f of findings) console.log(`PROBLEM  ${f.file}: ${f.problem}`);
  console.log(`${findings.length} problem(s) found.`);
  process.exit(1);
}
