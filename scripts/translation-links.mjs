#!/usr/bin/env node
// The reviewed links between words of the Qur'an text and the words that
// render them in the English verse translation (course/translation-links.json).
//
//   node scripts/translation-links.mjs                    check the tracked file against the text and the translation
//   node scripts/translation-links.mjs --apply <file>     add decisions downloaded from Owner tools → Translation
//
// A link is a person's decision. This script never makes one: it only checks
// that each decision still points at real text, and files it. The tracked file
// holds positions, never translation text. Proposals for a person to decide on
// are made by scripts/align-translation.mjs and are never filed here.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COURSE_FILES } from './course-files.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(ROOT, 'course', 'translation-links.json');
const TRANSLATION = join(ROOT, 'quran', 'translation', 'en-saheeh.json');
const LINKS = join(ROOT, COURSE_FILES.links);
const TEXT = join(ROOT, 'quran', 'text', 'quran-uthmani.txt');

if (!existsSync(TRANSLATION)) {
  console.error('The translation is not on this machine. Run: npm run translation:fetch');
  process.exit(1);
}
const translationText = readFileSync(TRANSLATION, 'utf8');
const sha256 = createHash('sha256').update(translationText).digest('hex');
const translation = JSON.parse(translationText);
const verses = new Map(translation.ayahs.map(([s, a, text]) => [`${s}:${a}`, text]));
const links = JSON.parse(readFileSync(LINKS, 'utf8'));
const lines = readFileSync(TEXT, 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
const ayahIndex = new Map(lines.map((l, i) => [l.split('|').slice(0, 2).join(':'), i]));

/** Is this decision well formed, and does it point at a real word and real text? Returns the reason if not. */
function problem(m) {
  if (!m || typeof m.id !== 'string' || typeof m.vocabId !== 'string' || !/^quran:\d+:\d+$/.test(m.exampleId ?? '')) return 'not a link record';
  if (m.status !== 'reviewed' && m.status !== 'rejected') return 'unknown status';
  if (m.glossMatch !== undefined && !['exact', 'synonym', 'divergent'].includes(m.glossMatch)) return 'unknown judgement about the wording';
  if (m.translationSha256 !== sha256) return 'made on another version of the translation';
  const key = m.exampleId.slice('quran:'.length);
  const index = ayahIndex.get(key);
  const verse = verses.get(key);
  if (index === undefined || verse === undefined) return 'no such ayah';
  const [skip, raw] = links.ayahs[index];
  const vocabIndex = links.vocab.indexOf(m.vocabId);
  // The word must be one the rule-made links tie to this entry, as a word of its own.
  if (!raw.some(([token, v, kind]) => token - skip === m.token && v === vocabIndex && kind !== 3)) return 'the Arabic word is not linked to this entry';
  if (m.status === 'rejected') return null;
  const s = m.english;
  if (!s || !Number.isInteger(s.start) || !Number.isInteger(s.end) || s.start < 0 || s.end <= s.start || s.end > verse.length) return 'the English span is outside the verse';
  if (/[[\]]/.test(verse.slice(s.start, s.end))) return 'the English span touches bracketed words or a footnote mark';
  return null;
}

const current = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { format: 'qcm-translation-links', version: 1, translation: { key: translation.source.key, version: translation.source.version, sha256 }, mappings: [] };
if (current.translation.sha256 !== sha256) {
  // A newer version of the translation. A decision stays where its verse reads exactly as it did; where the verse
  // changed, positions in it mean nothing any more and the decision goes back to review. That needs the old text,
  // which the fetch script keeps beside the new one.
  const PREVIOUS = join(ROOT, 'quran', 'translation', 'en-saheeh.previous.json');
  const previousText = existsSync(PREVIOUS) ? readFileSync(PREVIOUS, 'utf8') : null;
  const kept = [];
  if (previousText && createHash('sha256').update(previousText).digest('hex') === current.translation.sha256) {
    const old = new Map(JSON.parse(previousText).ayahs.map(([s, a, text]) => [`${s}:${a}`, text]));
    for (const m of current.mappings) {
      const key = String(m.exampleId ?? '').slice('quran:'.length);
      if (old.has(key) && old.get(key) === verses.get(key)) kept.push({ ...m, translationVersion: translation.source.version, translationSha256: sha256 });
    }
    const back = current.mappings.length - kept.length;
    console.log(`course/translation-links.json was made for version ${current.translation.version}. Of its ${current.mappings.length} decisions, ${kept.length} ${kept.length === 1 ? 'is on a verse that reads' : 'are on verses that read'} the same in version ${translation.source.version} and ${kept.length === 1 ? 'is' : 'are'} kept; ${back} ${back === 1 ? 'goes' : 'go'} back to review.`);
  } else {
    console.log(`course/translation-links.json was made for another version of the translation, and that version is not on this machine to compare. Its ${current.mappings.length} decisions go back to review.`);
  }
  current.translation = { key: translation.source.key, version: translation.source.version, sha256 };
  current.mappings = kept;
  if (!process.argv.includes('--apply')) writeFileSync(FILE, `${JSON.stringify(current, null, 1)}\n`);
}

const at = process.argv.indexOf('--apply');
if (at >= 0) {
  const path = process.argv[at + 1];
  if (!path || !existsSync(resolve(path))) {
    console.error('Give the file downloaded from Owner tools: npm run translation:links -- --apply <file>');
    process.exit(2);
  }
  const incoming = JSON.parse(readFileSync(resolve(path), 'utf8'));
  if (incoming.format !== 'qcm-translation-links' || !Array.isArray(incoming.mappings)) {
    console.error('That file is not a set of translation link decisions.');
    process.exit(2);
  }
  const byId = new Map(current.mappings.map((m) => [m.id, m]));
  let added = 0;
  let refused = 0;
  for (const m of incoming.mappings) {
    const why = problem(m);
    if (why) {
      refused += 1;
      console.log(`  refused ${m?.id ?? '(no id)'}: ${why}`);
      continue;
    }
    const mine = byId.get(m.id);
    if (!mine || mine.reviewedAt < m.reviewedAt) {
      byId.set(m.id, m);
      added += 1;
    }
  }
  current.mappings = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  writeFileSync(FILE, `${JSON.stringify(current, null, 1)}\n`);
  console.log(`${added} decisions filed, ${refused} refused. course/translation-links.json now holds ${current.mappings.length}.`);
  process.exit(refused > 0 ? 1 : 0);
}

const bad = current.mappings.map((m) => [m, problem(m)]).filter(([, why]) => why);
for (const [m, why] of bad) console.log(`  ${m.id}: ${why}`);
const confirmed = current.mappings.filter((m) => m.status === 'reviewed');
const noted = confirmed.filter((m) => m.glossMatch === 'divergent').length;
console.log(`${current.mappings.length} decisions (${confirmed.length} confirmed, covering ${new Set(confirmed.map((m) => m.vocabId)).size} entries; ${noted} of them marked as a different wording, which are shown as notes and never scored); ${bad.length} no longer fit the text.`);
process.exit(bad.length > 0 ? 1 : 0);
