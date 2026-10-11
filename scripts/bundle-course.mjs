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
  // The English verse translation, only when this build is asked to carry it.
  // It is left out by default: permission to republish it is not settled
  // (quran/README.md), so a build made by the host from the repository has none.
  const TRANSLATION = join(ROOT, 'quran', 'translation', 'en-saheeh.json');
  const REVIEWED = join(ROOT, 'course', 'translation-links.json');
  if (process.env.QCM_BUNDLE_TRANSLATION === '1') {
    if (!existsSync(TRANSLATION)) {
      console.log('QCM_BUNDLE_TRANSLATION=1 but the translation is not on this machine. Run: npm run translation:fetch');
    } else {
      const translation = readFileSync(TRANSLATION);
      const sha256 = createHash('sha256').update(translation).digest('hex');
      const recorded = JSON.parse(readFileSync(join(ROOT, 'quran', 'sources.json'), 'utf8')).files.find((f) => f.path === 'quran/translation/en-saheeh.json');
      if (!recorded || recorded.sha256 !== sha256) {
        console.error('quran/translation/en-saheeh.json is not the file recorded in quran/sources.json. Run: npm run translation:fetch');
        process.exit(1);
      }
      writeFileSync(join(TARGET, 'translation-en.json'), translation);
      manifest.translation = { sha256, key: 'english_saheeh', version: recorded.version, links: false, candidates: false };
      if (existsSync(REVIEWED)) {
        const links = readFileSync(REVIEWED);
        if (JSON.parse(links.toString('utf8')).translation?.sha256 === sha256) {
          writeFileSync(join(TARGET, 'translation-links.json'), links);
          manifest.translation.links = true;
        } else console.log('course/translation-links.json was made for another version of the translation and was left out.');
      }
      // The proposals for the review screen, made by scripts/align-translation.mjs. Positions only. Carried when they
      // were made from exactly this course, these ayah links and this translation; otherwise the screen works them out itself.
      const CANDIDATES = join(ROOT, 'work', 'translation-candidates.json');
      manifest.translation.candidates = false;
      if (existsSync(CANDIDATES)) {
        const proposals = readFileSync(CANDIDATES);
        const from = JSON.parse(proposals.toString('utf8')).sources ?? {};
        if (from.translation?.sha256 === sha256 && from.course?.sha256 === manifest.sha256 && from.links?.sha256 === manifest.quran?.linksSha256) {
          writeFileSync(join(TARGET, 'translation-candidates.json'), proposals);
          manifest.translation.candidates = true;
        } else console.log('work/translation-candidates.json was made from other files and was left out. Run: npm run translation:align');
      } else console.log('No proposals file; the review screen will work the proposals out itself. To make one: npm run translation:align');
      console.log(`Translation built in: version ${recorded.version}${manifest.translation.links ? ', with the reviewed links' : ''}${manifest.translation.candidates ? ', with the proposals for review' : ''}.`);
    }
  }
  writeFileSync(join(TARGET, 'manifest.json'), JSON.stringify(manifest));
  console.log(`Course built in: ${manifest.counts.vocabulary} words, ${manifest.counts.lessons} lessons, ${manifest.counts.examples} ayah examples (${(manifest.bytes / 1024).toFixed(0)} KB).`);
}
