#!/usr/bin/env node
// Compares the fetched English verse translation with Tanzil's copy of the
// translation it names "Saheeh International" (en.sahih), ayah by ayah.
//
// Why: QuranEnc titles the text it publishes under `english_saheeh` after its
// publisher, not as "Saheeh International" (quran/README.md). Whether the two
// are the same text is a question for the owner to settle with the publisher.
// This puts numbers beside the question. It proves nothing about permission.
//
// Reads:   quran/translation/en-saheeh.json        (npm run translation:fetch)
// Fetches: https://tanzil.net/trans/en.sahih   ->  quran/translation/tanzil-en-sahih.txt
//          kept on this machine only, unchanged, never tracked and never built into the app
// Writes:  the counts into the translation's record in quran/sources.json. No text.
//
//   node scripts/compare-translation.mjs            compare, fetching Tanzil's file if it is not here
//   node scripts/compare-translation.mjs --refetch  fetch Tanzil's file again first

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OURS = join(ROOT, 'quran', 'translation', 'en-saheeh.json');
const THEIRS = join(ROOT, 'quran', 'translation', 'tanzil-en-sahih.txt');
const SOURCES = join(ROOT, 'quran', 'sources.json');
const URL_ = 'https://tanzil.net/trans/en.sahih';
const sha = (text) => createHash('sha256').update(text).digest('hex');

if (!existsSync(OURS)) {
  console.error('The translation is not on this machine. Run: npm run translation:fetch');
  process.exit(1);
}
if (!existsSync(THEIRS) || process.argv.includes('--refetch')) {
  const res = await fetch(URL_);
  if (!res.ok) {
    console.error(`Tanzil did not return the file (${res.status}).`);
    process.exit(1);
  }
  writeFileSync(THEIRS, await res.text());
}
const theirsText = readFileSync(THEIRS, 'utf8');
const theirs = new Map();
for (const line of theirsText.split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const [s, a, ...rest] = line.split('|');
  theirs.set(`${Number(s)}:${Number(a)}`, rest.join('|'));
}
const stated = /Last Update:\s*(.+)/.exec(theirsText)?.[1]?.trim() ?? null;
const named = /Name:\s*(.+)/.exec(theirsText)?.[1]?.trim() ?? null;
const oursText = readFileSync(OURS, 'utf8');
const ours = JSON.parse(oursText);
if (theirs.size !== 6236 || ours.ayahs.length !== 6236) {
  console.error(`Expected 6,236 ayahs in each; found ${ours.ayahs.length} and ${theirs.size}.`);
  process.exit(1);
}

// For comparing only. QuranEnc's text carries footnote marks, which Tanzil's has none of; quotation marks and dashes
// are typed differently by different publishers. None of that is a difference in the translation.
const plain = (t) => t.replace(/\[\d+\]/g, '').replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
// Letters and digits alone: case, punctuation and the marks on transliterated letters set aside.
const words = (t) => plain(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// The translators' own additions stand in square brackets, and a later edition has more of them. With every
// bracket set aside (nested ones too), what is left is the rendering of the Arabic itself.
const unbracketed = (t) => {
  let depth = 0;
  let out = '';
  for (const ch of t) {
    if (ch === '[') depth += 1;
    else if (ch === ']') depth = Math.max(0, depth - 1);
    else if (depth === 0) out += ch;
  }
  return words(out);
};

/** How many words apart two sequences of words are: added, left out or changed. */
function wordsApart(a, b) {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

let same = 0;
let punctuation = 0;
let slight = 0;
let sameOutsideBrackets = 0;
const different = [];
for (const [s, a, text] of ours.ayahs) {
  const other = theirs.get(`${s}:${a}`);
  if (other === undefined) {
    different.push(`${s}:${a}`);
    continue;
  }
  if (unbracketed(text) === unbracketed(other)) sameOutsideBrackets += 1;
  if (plain(text) === plain(other)) same += 1;
  else if (words(text) === words(other)) punctuation += 1;
  else {
    different.push(`${s}:${a}`);
    if (wordsApart(words(text).split(' '), words(other).split(' ')) <= 2) slight += 1;
  }
}

const sources = JSON.parse(readFileSync(SOURCES, 'utf8'));
const entry = sources.files.find((f) => f.path === 'quran/translation/en-saheeh.json');
if (!entry || entry.sha256 !== sha(oursText)) {
  console.error('quran/translation/en-saheeh.json is not the file recorded in quran/sources.json. Run: npm run translation:fetch');
  process.exit(1);
}
entry.comparedWith = {
  what: 'Tanzil\'s copy of the translation it names "Saheeh International" (en.sahih). Kept on this machine only; not tracked, not built in.',
  url: URL_,
  namedBySource: named,
  lastUpdateStated: stated,
  retrieved: entry.comparedWith?.sha256 === sha(theirsText) ? entry.comparedWith.retrieved : new Date().toISOString().slice(0, 10),
  bytes: Buffer.byteLength(theirsText),
  sha256: sha(theirsText),
  ayahs: theirs.size,
  // Footnote marks, quotation marks, dashes and spacing set aside.
  sameWording: same,
  // The same words; punctuation, capitals or marks on transliterated letters differ.
  punctuationOnly: punctuation,
  differentWords: different.length,
  // Of those, the ayahs where one or two words differ.
  differByOneOrTwoWords: slight,
  // Ayahs that read the same once everything in square brackets (the translators' additions) is set aside on both sides.
  sameOutsideBrackets,
};
writeFileSync(SOURCES, `${JSON.stringify(sources, null, 2)}\n`);

const pct = (n) => `${((n / 6236) * 100).toFixed(1)}%`;
console.log(`QuranEnc ${ours.source.key} version ${ours.source.version} beside Tanzil en.sahih (${named ?? 'unnamed'}, last update stated: ${stated ?? 'not stated'}), 6,236 ayahs:`);
console.log(`  the same wording: ${same} (${pct(same)})`);
console.log(`  the same words, different punctuation or capitals: ${punctuation} (${pct(punctuation)})`);
console.log(`  different words: ${different.length} (${pct(different.length)}), of which one or two words differ in ${slight}`);
console.log(`  the same words once everything in square brackets is set aside: ${sameOutsideBrackets} (${pct(sameOutsideBrackets)})`);
if (different.length > 0) console.log(`  first ayahs with different words: ${different.slice(0, 12).join(', ')}`);
console.log('Counts recorded in quran/sources.json. This says how alike the two texts are; it does not say who may republish either.');
