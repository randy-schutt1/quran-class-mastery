#!/usr/bin/env node
// Builds the course into the app so there is nothing to install.
//
// Copies course/pack.json (tracked; see course/README.md) to public/course/
// (generated, ignored by Git) with a small manifest. The app installs it
// automatically on first launch and checks the manifest's hash first.
//
// Set QCM_BUNDLE_COURSE=0 to build a copy without the course on purpose.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'course', 'pack.json');
const TARGET = join(ROOT, 'public', 'course');

rmSync(TARGET, { recursive: true, force: true });

if (process.env.QCM_BUNDLE_COURSE === '0') {
  console.log('Course not built in (QCM_BUNDLE_COURSE=0). The app will ask for a pack file.');
} else if (!existsSync(SOURCE)) {
  console.log('course/pack.json is missing; the app will ask for a pack file.');
} else {
  const text = readFileSync(SOURCE, 'utf8');
  const pack = JSON.parse(text);
  mkdirSync(TARGET, { recursive: true });
  writeFileSync(join(TARGET, 'pack.json'), text);
  const manifest = {
    id: pack.id,
    version: pack.version,
    title: pack.title,
    sha256: createHash('sha256').update(text).digest('hex'),
    bytes: Buffer.byteLength(text),
    counts: { lessons: pack.lessons.length, vocabulary: pack.vocabulary.length, examples: pack.examples.length },
  };
  // The whole Qur'an linked to this course: Tanzil's text, copied unchanged
  // (its licence requires that), and the links made from it.
  const LINKS = join(ROOT, 'course', 'ayah-links.json');
  const QURAN = join(ROOT, 'quran', 'text', 'quran-uthmani.txt');
  if (existsSync(LINKS) && existsSync(QURAN)) {
    const links = readFileSync(LINKS);
    const quran = readFileSync(QURAN);
    const described = JSON.parse(links.toString('utf8'));
    const quranSha = createHash('sha256').update(quran).digest('hex');
    if (described.sources.text.sha256 !== quranSha || described.sources.course.sha256 !== manifest.sha256) {
      console.error('course/ayah-links.json was made from a different course or Qur\'an text. Run: npm run link:ayahs');
      process.exit(1);
    }
    writeFileSync(join(TARGET, 'ayah-links.json'), links);
    writeFileSync(join(TARGET, 'quran-uthmani.txt'), quran);
    manifest.quran = { linksSha256: createHash('sha256').update(links).digest('hex'), textSha256: quranSha, counts: described.counts };
    console.log(`Qur'an built in: ${described.counts.ayahs} ayahs, ${described.counts.wordsLinked} of ${described.counts.words} words linked to ${described.counts.entriesLinked} course entries.`);
  }
  writeFileSync(join(TARGET, 'manifest.json'), JSON.stringify(manifest));
  console.log(`Course built in: ${manifest.counts.vocabulary} words, ${manifest.counts.lessons} lessons, ${manifest.counts.examples} ayah examples (${(manifest.bytes / 1024).toFixed(0)} KB).`);
}
