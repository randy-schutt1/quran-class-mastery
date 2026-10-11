#!/usr/bin/env node
// Fetches an independent word-by-word English gloss of the Qur'an text, to
// support the proposals that scripts/align-translation.mjs makes.
//
// Source: the word-by-word English translation of the Quranic Arabic Corpus
// (corpus.quran.com), as its author publishes it in the corpus's own code
// repository. One gloss a line, one line for each word of the text in the
// order of the grammar file this project already uses (quran/morphology/).
//
// It is evidence for a person reviewing a proposed link, nothing more: it is
// never an answer, never shown in an exercise, never tracked, and not built
// into any copy except inside the proposals file of a build made on this Mac
// to carry the translation (quran/README.md).
//
//   node scripts/fetch-wbw.mjs            fetch it, check it and record it
//   node scripts/fetch-wbw.mjs --check    compare the file on disk with the record

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RECORD_PATH = 'quran/wbw/word-by-word.txt';
const OUT = join(ROOT, RECORD_PATH);
const SOURCES = join(ROOT, 'quran', 'sources.json');
// Pinned to one commit, so the same bytes come back every time.
const COMMIT = '17a9062416eccc332111ef3e84f74072d709e187';
const URL_ = `https://raw.githubusercontent.com/kaisdukes/quranic-corpus-api/${COMMIT}/src/main/resources/data/translation/word-by-word.txt`;
const sha = (text) => createHash('sha256').update(text).digest('hex');

/** How many words the grammar file counts in the whole text. The gloss file must have exactly one line for each. */
function grammarWords() {
  const seen = new Set();
  for (const line of readFileSync(join(ROOT, 'quran', 'morphology', 'quran-morphology.txt'), 'utf8').split('\n')) {
    const at = line.indexOf('\t');
    if (at > 0) seen.add(line.slice(0, line.lastIndexOf(':', at)));
  }
  return seen.size;
}

const sources = JSON.parse(readFileSync(SOURCES, 'utf8'));
const entry = sources.files.find((f) => f.path === RECORD_PATH);

if (process.argv.includes('--check')) {
  if (!entry) {
    console.log('No word-by-word gloss has been fetched. Run: npm run wbw:fetch');
    process.exit(0);
  }
  if (!existsSync(OUT)) {
    console.log('The word-by-word gloss is recorded but not on this machine. Run: npm run wbw:fetch');
    process.exit(0);
  }
  const ok = sha(readFileSync(OUT, 'utf8')) === entry.sha256;
  console.log(ok ? 'quran/wbw/word-by-word.txt is the file that was recorded.' : 'quran/wbw/word-by-word.txt is NOT the file that was recorded. Fetch it again.');
  process.exit(ok ? 0 : 1);
}

const res = await fetch(URL_);
if (!res.ok) {
  console.error(`The source did not return the file (${res.status}).`);
  process.exit(1);
}
const text = await res.text();
const lines = text.split('\n');
if (lines[lines.length - 1] === '') lines.pop();
const expected = grammarWords();
if (lines.length !== expected) {
  console.error(`Expected one gloss for each of the ${expected} words the grammar file counts; the file has ${lines.length} lines. Not saved.`);
  process.exit(1);
}
if (lines.some((l) => l.trim() === '')) {
  console.error('The file has an empty line where a gloss should be. Not saved.');
  process.exit(1);
}
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text);
const next = {
  path: RECORD_PATH,
  what: 'An independent word-by-word English gloss of the text: one line for each word, in the order of the grammar file. Build-time evidence for reviewing proposed translation links; never an answer and never shown in an exercise',
  source: `Quranic Arabic Corpus (corpus.quran.com), word-by-word English translation, as published by the corpus's author in github.com/kaisdukes/quranic-corpus-api at commit ${COMMIT}`,
  url: URL_,
  licence: "That repository states no licence. The corpus's website publishes its data under the GNU General Public License with terms of use, and says its word-by-word glosses derive from a word-for-word translation compiled by Shehnaz Shaikh and Kausar Khatri. Permission to republish has not been asked for: the file is kept on this machine only, is not tracked, and is carried only inside the proposals file of a build made here to carry the translation (quran/README.md).",
  tracked: false,
  retrieved: entry?.sha256 === sha(text) ? entry.retrieved : new Date().toISOString().slice(0, 10),
  bytes: Buffer.byteLength(text),
  sha256: sha(text),
  ayahs: 6236,
  words: lines.length,
};
if (entry) Object.assign(entry, next);
else sources.files.push(next);
writeFileSync(SOURCES, `${JSON.stringify(sources, null, 2)}\n`);
console.log(`Word-by-word gloss saved: ${lines.length} words, ${(next.bytes / 1024).toFixed(0)} KB, sha256 ${next.sha256.slice(0, 16)}…`);
