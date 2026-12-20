#!/usr/bin/env node
// Checks that no private course material or secret reached a place it must
// not be: the build output, or the files Git tracks or has staged.
//
//   node scripts/scan-artifacts.mjs out               scan the exported build
//   node scripts/scan-artifacts.mjs out --published   the same, for a copy that is or will be published
//   node scripts/scan-artifacts.mjs --git             scan tracked + staged files
//
// It looks for forbidden file types, for distinctive strings taken from the
// course pack (Arabic entries, ayah text, longer glosses), and for credential
// patterns. It prints counts and file names, never the matched course text.
//
// The course itself is meant to be in two places: private-content/course/ on
// the owner's Mac (never tracked: the repository is public, owner decision
// 2026-12-19) and the course/ folder of a build. Of the course/ folder in the
// repository only the link rules and the confirmed translation links are
// tracked. Finding course text anywhere else (a test, a doc, a source file, a
// stray copy) is a problem, and so is any of the course's own files in Git.
//
// The owner's own files are meant to be in neither: the course PDFs, the
// English verse translation and the proposals made with the word-by-word gloss
// may be used by the owner for personal study only. They travel from this Mac
// to private storage and from there to a device that has the sync code
// (scripts/private-files.mjs), never through Git or a published build. A build
// made on this Mac with QCM_BUNDLE_TRANSLATION=1 does carry the translation;
// with --published that is a problem, so such a build cannot be passed off as
// one to publish.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COURSE_FILES } from './course-files.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2];
const published = process.argv.includes('--published');
if (!target) {
  console.error('Usage: node scripts/scan-artifacts.mjs <directory> [--published] | --git');
  process.exit(2);
}

const FORBIDDEN_EXT = new Set(['.pdf', '.docx', '.mp3', '.wav', '.m4a', '.sqlite']);
const FORBIDDEN_PATH = /(^|\/)(private-(materials|content|reference)|work|evidence|public\/course)\//;
// The places the course is meant to be: the built-in copy in a build, and
// the two files of it the repository tracks.
const BUNDLED_COURSE = /(^|\/)course\/(pack\.json|manifest\.json|ayah-links\.json|repeated-ayahs\.json|quran-uthmani\.txt|translation-en\.json|translation-links\.json|translation-candidates\.json)$/;
const TRACKED_COURSE = /^course\/(link-rules|translation-links)\.json$/;
// The course's own files, made from the books (scripts/course-files.mjs). Never tracked, wherever they are.
const RESTRICTED_COURSE = /(^|\/)(pack|ayah-links|repeated-ayahs)\.json$/;
// The English verse translation and the word-by-word gloss are fetched to
// quran/translation/ and quran/wbw/ on this Mac and are never committed: the
// owner's permission is for personal use (quran/README.md).
const UNTRACKED_ONLY = /^quran\/(translation\/.+\.(json|txt)|wbw\/.+)$/;
// In a build: the translation's text, and the proposals as the alignment script wrote them (which carry gloss text).
const OWNER_ONLY_IN_BUILD = /(^|\/)course\/(translation-en|translation-candidates)\.json$/;
// Reference copies of the Qur'an text and its grammar (quran/README.md). They
// are meant to hold ayah text, so the course-text check does not apply to them;
// forbidden file types and credentials are still checked.
const QURAN_REFERENCE = /^quran\//;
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
const packPath = [join(ROOT, COURSE_FILES.pack), join(ROOT, 'course', 'pack.json'), join(ROOT, 'private-content', 'quran-class-mastery-pack.v2.json'), join(ROOT, 'private-content', 'quran-85-part-1-foundations-pack.json')].find(existsSync);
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

// The code that reads the owner's files for the tests lives in .env.local only.
const envFile = join(ROOT, '.env.local');
const filesCode = existsSync(envFile) ? (/^QCM_FILES_CODE=["']?([A-Za-z0-9_-]{40,128})/m.exec(readFileSync(envFile, 'utf8'))?.[1] ?? null) : null;

const findings = [];
const bundled = [];
let scannedText = 0;
for (const file of files) {
  const rel = relative(ROOT, file);
  if (published && OWNER_ONLY_IN_BUILD.test(rel)) {
    findings.push({ file: rel, problem: 'the verse translation or its proposals in a copy meant to be published; they belong in private storage only' });
    continue;
  }
  if (target === '--git' && RESTRICTED_COURSE.test(rel) && /^(course|private-content)\//.test(rel)) {
    findings.push({ file: rel, problem: `the course's own file in Git; it is made from the books and lives in ${COURSE_FILES.pack.replace(/[^/]+$/, '')} only` });
    continue;
  }
  if (target === '--git' ? TRACKED_COURSE.test(rel) : BUNDLED_COURSE.test(rel)) {
    bundled.push(rel);
    continue;
  }
  const ext = extname(file).toLowerCase();
  if (FORBIDDEN_EXT.has(ext)) findings.push({ file: rel, problem: `forbidden file type ${ext}` });
  if (target === '--git' && UNTRACKED_ONLY.test(rel)) findings.push({ file: rel, problem: 'the translation and the word-by-word gloss must not be committed' });
  if (target === '--git' ? FORBIDDEN_PATH.test(rel) : /(^|\/)__local(\/|$)/.test(rel)) findings.push({ file: rel, problem: 'private or local-only path' });
  if (!TEXT_EXT.has(ext) || statSync(file).size > 20 * 1024 * 1024) continue;
  const text = readFileSync(file, 'utf8');
  scannedText += 1;
  let hits = 0;
  if (!(target === '--git' && QURAN_REFERENCE.test(rel))) for (const fp of unique) if (text.includes(fp)) hits += 1;
  if (hits > 0) findings.push({ file: rel, problem: `${hits} string(s) from the course pack` });
  for (const [name, re] of SECRET_PATTERNS) if (re.test(text)) findings.push({ file: rel, problem: `looks like a ${name}` });
  if (filesCode && text.includes(filesCode)) findings.push({ file: rel, problem: 'holds the files-only code from .env.local' });
}

console.log(`Scanned ${files.length} files (${scannedText} as text) in ${label}; ${unique.length} course fingerprints${packPath ? '' : ' (no course pack found, content check skipped)'}.`);
if (bundled.length > 0) console.log(`The course is where it belongs: ${bundled.join(', ')}.`);
if (findings.length === 0) {
  console.log(`Clean: no course text${bundled.length ? ' anywhere else' : ''}, no forbidden files, no credentials.`);
} else {
  for (const f of findings) console.log(`PROBLEM  ${f.file}: ${f.problem}`);
  console.log(`${findings.length} problem(s) found.`);
  process.exit(1);
}
