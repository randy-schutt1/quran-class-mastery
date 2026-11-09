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
    // The ayahs the Qur'an repeats word for word, by place only (scripts/course-merge-yaqeen.mjs).
    const REPEATED = join(ROOT, 'course', 'repeated-ayahs.json');
    if (existsSync(REPEATED)) {
      const repeated = readFileSync(REPEATED);
      if (JSON.parse(repeated.toString('utf8')).quran.sha256 !== quranSha) {
        console.error('course/repeated-ayahs.json was made from a different Qur\'an text. Run: node scripts/course-merge-yaqeen.mjs');
        process.exit(1);
      }
      writeFileSync(join(TARGET, 'repeated-ayahs.json'), repeated);
      manifest.repeatedAyahs = { sha256: createHash('sha256').update(repeated).digest('hex'), count: JSON.parse(repeated.toString('utf8')).items.length };
    }
    manifest.quran = { linksSha256: createHash('sha256').update(links).digest('hex'), textSha256: quranSha, counts: described.counts };
    console.log(`Qur'an built in: ${described.counts.ayahs} ayahs, ${described.counts.wordsLinked} of ${described.counts.words} words linked to ${described.counts.entriesLinked} course entries.`);
  }
  // The English verse translation. The owner may use it for personal study
  // only, so its text is not in a build that is published: the hosted app has
  // no login. Every build names the one translation it will accept, by the
  // checksum recorded in quran/sources.json, and a device fetches that text
  // from the owner's private storage once it has the sync code
  // (src/services/private-files.ts). The owner's confirmed links are positions
  // only, with none of the translation's words, and go into every build.
  const TRANSLATION = join(ROOT, 'quran', 'translation', 'en-saheeh.json');
  const REVIEWED = join(ROOT, 'course', 'translation-links.json');
  const recorded = JSON.parse(readFileSync(join(ROOT, 'quran', 'sources.json'), 'utf8')).files.find((f) => f.path === 'quran/translation/en-saheeh.json');
  let reviewed = false;
  if (recorded && existsSync(REVIEWED)) {
    const links = readFileSync(REVIEWED);
    if (JSON.parse(links.toString('utf8')).translation?.sha256 === recorded.sha256) {
      writeFileSync(join(TARGET, 'translation-links.json'), links);
      reviewed = true;
    } else console.log('course/translation-links.json was made for another version of the translation and was left out.');
  }
  // QCM_BUNDLE_TRANSLATION=1 puts the text itself in this build, for work on
  // this Mac without the storage. Such a build must never be published; the
  // scan of a published copy fails if it finds the text (scripts/scan-hosted.mjs).
  if (process.env.QCM_BUNDLE_TRANSLATION === '1') {
    if (process.env.VERCEL || process.env.CI) {
      console.error('QCM_BUNDLE_TRANSLATION=1 is for builds on the owner\'s Mac. A build made by a host must not carry the translation.');
      process.exit(1);
    }
    if (!existsSync(TRANSLATION)) {
      console.log('QCM_BUNDLE_TRANSLATION=1 but the translation is not on this machine. Run: npm run translation:fetch');
    } else {
      const translation = readFileSync(TRANSLATION);
      const sha256 = createHash('sha256').update(translation).digest('hex');
      if (!recorded || recorded.sha256 !== sha256) {
        console.error('quran/translation/en-saheeh.json is not the file recorded in quran/sources.json. Run: npm run translation:fetch');
        process.exit(1);
      }
      writeFileSync(join(TARGET, 'translation-en.json'), translation);
      manifest.translation = { sha256, key: 'english_saheeh', version: recorded.version, links: reviewed, candidates: false };
      // The proposals for the review screen, made by scripts/align-translation.mjs. Positions only. Carried when they
      // were made from exactly this course, these ayah links and this translation; otherwise the screen works them out itself.
      const CANDIDATES = join(ROOT, 'work', 'translation-candidates.json');
      if (existsSync(CANDIDATES)) {
        const proposals = readFileSync(CANDIDATES);
        const from = JSON.parse(proposals.toString('utf8')).sources ?? {};
        if (from.translation?.sha256 === sha256 && from.course?.sha256 === manifest.sha256 && from.links?.sha256 === manifest.quran?.linksSha256) {
          writeFileSync(join(TARGET, 'translation-candidates.json'), proposals);
          manifest.translation.candidates = true;
        } else console.log('work/translation-candidates.json was made from other files and was left out. Run: npm run translation:align');
      } else console.log('No proposals file; the review screen will work the proposals out itself. To make one: npm run translation:align');
      console.log(`Translation built in, for this Mac only: version ${recorded.version}${manifest.translation.links ? ', with the reviewed links' : ''}${manifest.translation.candidates ? ', with the proposals for review' : ''}. Do not publish this build.`);
    }
  } else if (recorded) {
    manifest.translationPinned = { sha256: recorded.sha256, key: 'english_saheeh', version: recorded.version, links: reviewed };
    console.log(`Translation expected from the owner's private storage: version ${recorded.version}${reviewed ? ', with the reviewed links built in' : ''}. Its text is not in this build.`);
  }
  writeFileSync(join(TARGET, 'manifest.json'), JSON.stringify(manifest));
  console.log(`Course built in: ${manifest.counts.vocabulary} words, ${manifest.counts.lessons} lessons, ${manifest.counts.examples} ayah examples (${(manifest.bytes / 1024).toFixed(0)} KB).`);
}
