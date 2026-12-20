#!/usr/bin/env node
// Proposes links between words of the Qur'an text and the words that render
// them in the English verse translation, for a person to decide on.
//
// Reads, and never changes:
//   private-content/course/pack.json       the course entries (not tracked; scripts/course-files.mjs)
//   private-content/course/ayah-links.json which word of which ayah is which entry
//   quran/text/quran-uthmani.txt           Tanzil's Uthmani text
//   quran/translation/en-saheeh.json       the translation (on this machine only; quran/README.md)
//   quran/wbw/word-by-word.txt             an independent word-by-word gloss, if it has been fetched (npm run wbw:fetch)
//   quran/morphology/quran-morphology.txt  the grammar file, for how many words it counts in each ayah
// Writes:
//   work/translation-candidates.json       the proposals (ignored by Git)
//
// A proposal is not a link. It says only that the course's own meaning for a
// word appears once, more than once, or not at all in the verse. A person
// confirms, adjusts or rejects each one in Owner tools → Translation, and only
// those decisions are ever filed (scripts/translation-links.mjs) or used.
//
// The proposals are made by the same code the review screen runs
// (src/domain/alignment.ts), loaded here as it is, so the two cannot disagree.
// The file holds positions in the verse, never the translation's words.
//
// Where the word-by-word gloss is on this machine, each proposal also carries
// the gloss of its word, says whether a word of that gloss stands where the
// course meaning was found, and, where the course meaning was not found at
// all, where a word of the gloss stands. That is evidence for the person
// deciding. It makes no decision, and the gloss is never an answer.
//
//   node scripts/align-translation.mjs            write the file and print the yield
//   node scripts/align-translation.mjs --check    fail if the file is missing or out of date

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { COURSE_FILES } from './course-files.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'work', 'translation-candidates.json');
const TRANSLATION = join(ROOT, 'quran', 'translation', 'en-saheeh.json');
const sha = (text) => createHash('sha256').update(text).digest('hex');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

if (!existsSync(TRANSLATION)) {
  console.error('The translation is not on this machine. Run: npm run translation:fetch');
  process.exit(1);
}
if (typeof registerHooks !== 'function' || !process.features.typescript) {
  console.error(`This script loads the app's own TypeScript and needs Node 22.18 or newer. This is Node ${process.versions.node}.`);
  process.exit(2);
}

// The app's modules import each other without file endings and through the "@/" alias. Node needs both spelled out.
registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = null;
    if (specifier.startsWith('@/')) target = join(ROOT, 'src', specifier.slice(2));
    else if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) target = resolvePath(dirname(fileURLToPath(context.parentURL)), specifier);
    if (target && !/\.(m?[jt]sx?|json)$/.test(target)) for (const end of ['.ts', '.tsx', '/index.ts']) if (existsSync(target + end)) return nextResolve(pathToFileURL(target + end).href, context);
    if (target) return nextResolve(pathToFileURL(target).href, context);
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    return nextLoad(url, url.endsWith('.ts') ? { ...context, format: 'module-typescript' } : context);
  },
});
const src = (p) => import(pathToFileURL(join(ROOT, 'src', p)).href);
const { buildTranslationIndex, buildWordGlosses, candidatesFor, isTranslationFile, wordsPerAyah } = await src('domain/alignment.ts');
const { buildQuranIndex, isLinksFile } = await src('domain/quran.ts');
const { isVocabEligible, parsePack } = await src('domain/content.ts');

const packText = read(COURSE_FILES.pack);
const linksText = read(COURSE_FILES.links);
const translationText = readFileSync(TRANSLATION, 'utf8');
const translationFile = JSON.parse(translationText);
const linksFile = JSON.parse(linksText);
const parsed = parsePack(JSON.parse(packText)).parsed;
if (!parsed || !isLinksFile(linksFile) || !isTranslationFile(translationFile)) {
  console.error('The course, its ayah links or the translation could not be read.');
  process.exit(1);
}
const translationSha = sha(translationText);
const recorded = JSON.parse(read('quran/sources.json')).files.find((f) => f.path === 'quran/translation/en-saheeh.json');
if (!recorded || recorded.sha256 !== translationSha) {
  console.error('quran/translation/en-saheeh.json is not the file recorded in quran/sources.json. Run: npm run translation:fetch');
  process.exit(1);
}

// The independent gloss, when it is here and is the file that was recorded.
const WBW = join(ROOT, 'quran', 'wbw', 'word-by-word.txt');
let glosses = null;
if (existsSync(WBW)) {
  const wbwText = readFileSync(WBW, 'utf8');
  const wbwRecord = JSON.parse(read('quran/sources.json')).files.find((f) => f.path === 'quran/wbw/word-by-word.txt');
  if (!wbwRecord || wbwRecord.sha256 !== sha(wbwText)) {
    console.error('quran/wbw/word-by-word.txt is not the file recorded in quran/sources.json. Run: npm run wbw:fetch');
    process.exit(1);
  }
  glosses = buildWordGlosses(wbwText, wordsPerAyah(read('quran/morphology/quran-morphology.txt')), { name: 'Quranic Arabic Corpus, word-by-word English', sha256: wbwRecord.sha256 });
}

const quran = buildQuranIndex(read('quran/text/quran-uthmani.txt'), linksFile);
const translation = buildTranslationIndex(translationFile, translationSha);
const lessonOrder = new Map(parsed.lessons.map((l, i) => [l.id, i]));
// The same entries the review screen offers: usable ones, in course order.
const entries = parsed.vocabulary.filter((v) => isVocabEligible(v)).sort((a, b) => (lessonOrder.get(a.lessonId) ?? 0) - (lessonOrder.get(b.lessonId) ?? 0) || a.order - b.order);

const candidates = [];
const blank = () => ({ entries: 0, withAyah: 0, candidates: 0, unique: 0, ambiguous: 0, divergent: 0, entriesWithUnique: 0, glossed: 0, supported: 0, suggested: 0 });
const counts = blank();
const byPart = new Map();
const partOf = new Map(parsed.lessons.map((l) => [l.id, l.partId]));
for (const v of entries) {
  const own = candidatesFor(v, quran, translation, glosses);
  const part = partOf.get(v.lessonId) ?? '';
  if (!byPart.has(part)) byPart.set(part, blank());
  for (const tally of [counts, byPart.get(part)]) {
    tally.entries += 1;
    if (own.length > 0) tally.withAyah += 1;
    if (own.some((c) => c.kind === 'unique')) tally.entriesWithUnique += 1;
    for (const c of own) {
      tally.candidates += 1;
      tally[c.kind] += 1;
      if (c.gloss) tally.glossed += 1;
      if (c.supported?.length) tally.supported += 1;
      if (c.suggested?.length) tally.suggested += 1;
    }
  }
  candidates.push(...own);
}

const file = {
  format: 'qcm-translation-candidates',
  version: 1,
  note: 'Proposals for a person to decide on in Owner tools, made by scripts/align-translation.mjs. Positions in each verse only; no translation text. Where a word-by-word source was on the machine, each proposal carries that source\u2019s gloss of its word, as evidence. A proposal is not a link and is never used in an exercise.',
  sources: {
    course: { id: parsed.pack.id, version: parsed.pack.version, sha256: sha(packText) },
    links: { sha256: sha(linksText) },
    translation: { key: translationFile.source.key, version: translationFile.source.version, sha256: translationSha },
    wordByWord: glosses ? glosses.source : null,
  },
  counts,
  candidates,
};
const text = `${JSON.stringify(file)}\n`;

const line = (name, t) => `${name}: ${t.entries} entries, ${t.withAyah} with a short ayah, ${t.candidates} proposals; the course meaning appears once in ${t.unique}, more than once in ${t.ambiguous}, not at all in ${t.divergent}. Entries with at least one single-hit proposal: ${t.entriesWithUnique}.`;
console.log(line('Whole course', counts));
if (glosses) {
  const found = counts.unique + counts.ambiguous;
  console.log(`  Independent word-by-word gloss: on ${counts.glossed} of ${counts.candidates} proposals. Where the course meaning was found (${found}), a word of the gloss stands there too in ${counts.supported}. Where it was not found (${counts.divergent}), a word of the gloss stands somewhere in the verse in ${counts.suggested}.`);
} else console.log('  No independent word-by-word gloss on this machine (npm run wbw:fetch); proposals rest on the course meaning alone.');
for (const part of parsed.pack.outline ?? []) if (byPart.has(part.id)) console.log(line(`  ${part.title}`, byPart.get(part.id)));

if (process.argv.includes('--check')) {
  const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : null;
  if (current !== text) {
    console.error(current === null ? 'work/translation-candidates.json is missing. Run: npm run translation:align' : 'work/translation-candidates.json is out of date. Run: npm run translation:align');
    process.exit(1);
  }
  console.log('work/translation-candidates.json is up to date.');
} else {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, text);
  console.log(`work/translation-candidates.json: ${(Buffer.byteLength(text) / 1024).toFixed(0)} KB. npm run files:upload carries it, without the gloss's words, to the review screen on the owner's devices.`);
}
