#!/usr/bin/env node
// Writes out/sw.js with the list of exported files and a content-derived
// version, so the offline cache changes exactly when the shell changes.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'out');

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const files = walk(OUT)
  .map((f) => relative(OUT, f).split(sep).join('/'))
  .filter((f) => f !== 'sw.js' && !f.endsWith('.map') && !f.startsWith('.'))
  .sort();

const hash = createHash('sha256');
for (const f of files) {
  hash.update(f);
  hash.update(readFileSync(join(OUT, f)));
}
const version = hash.digest('hex').slice(0, 16);
const urls = files.map((f) => `/${f.split('/').map(encodeURIComponent).join('/')}`);
const template = readFileSync(join(ROOT, 'scripts/sw-template.js'), 'utf8');
writeFileSync(join(OUT, 'sw.js'), template.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(urls)));
const bytes = files.reduce((n, f) => n + statSync(join(OUT, f)).size, 0);
writeFileSync(join(OUT, 'build-info.json'), JSON.stringify({ shellVersion: version, files: files.length, bytes, builtAt: new Date().toISOString() }));
console.log(`sw.js: shell ${version}, ${files.length} files, ${(bytes / 1024 / 1024).toFixed(2)} MB precached`);
