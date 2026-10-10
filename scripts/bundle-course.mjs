#!/usr/bin/env node
// Builds the owner's course into the app so there is no pack to import.
//
// Copies the audited pack from private-content/ to public/course/ (ignored by
// Git) with a small manifest. The app installs it automatically on first
// launch. On a machine without the private pack (a fresh clone, a hosted
// build from Git) nothing is written and the app falls back to importing.
//
// Set QCM_BUNDLE_COURSE=0 to build without the course on purpose, for a copy
// that may be published.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'private-content', 'quran-class-mastery-pack.v2.json');
const TARGET = join(ROOT, 'public', 'course');

rmSync(TARGET, { recursive: true, force: true });

if (process.env.QCM_BUNDLE_COURSE === '0') {
  console.log('Course not built in (QCM_BUNDLE_COURSE=0). The app will ask for a pack file.');
} else if (!existsSync(SOURCE)) {
  console.log('No audited course pack on this machine; the app will ask for a pack file. Run: npm run audit:content');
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
  writeFileSync(join(TARGET, 'manifest.json'), JSON.stringify(manifest));
  console.log(`Course built in: ${manifest.counts.vocabulary} words, ${manifest.counts.lessons} lessons, ${manifest.counts.examples} ayah examples (${(manifest.bytes / 1024).toFixed(0)} KB).`);
}
