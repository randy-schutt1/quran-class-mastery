import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The Qur'an text and the word-by-word grammar file are reference data that
// must never be edited. This checks them against the record made when they
// were downloaded (quran/sources.json). It reads structure only.

const ROOT = process.cwd();
const record = JSON.parse(readFileSync(join(ROOT, 'quran', 'sources.json'), 'utf8')) as {
  files: { path: string; bytes: number; sha256: string; ayahs: number; surahs?: number; words?: number; segments?: number; tracked?: boolean }[];
};
const [text, grammar] = record.files;

describe('quran reference files', () => {
  it('are byte-for-byte what was downloaded', () => {
    for (const file of record.files) {
      // The verse translation is recorded here but kept out of Git; it is checked wherever it has been fetched.
      if (file.tracked === false && !existsSync(join(ROOT, file.path))) continue;
      const data = readFileSync(join(ROOT, file.path));
      expect(data.byteLength, file.path).toBe(file.bytes);
      expect(createHash('sha256').update(data).digest('hex'), file.path).toBe(file.sha256);
    }
  });

  it('the text has every ayah once, in order, and keeps its copyright block', () => {
    const lines = readFileSync(join(ROOT, text.path), 'utf8').split('\n');
    const ayahs = lines.filter((l) => l && !l.startsWith('#')).map((l) => l.split('|'));
    expect(ayahs).toHaveLength(text.ayahs);
    expect(ayahs.every((p) => p.length === 3 && p[2].length > 0)).toBe(true);
    expect(new Set(ayahs.map((p) => p[0])).size).toBe(text.surahs);
    expect(new Set(ayahs.map((p) => `${p[0]}:${p[1]}`)).size).toBe(text.ayahs);
    expect(ayahs.every((p, i) => i === 0 || Number(p[0]) > Number(ayahs[i - 1][0]) || (p[0] === ayahs[i - 1][0] && Number(p[1]) === Number(ayahs[i - 1][1]) + 1))).toBe(true);
    const notice = lines.filter((l) => l.startsWith('#')).join('\n');
    expect(notice).toContain('Tanzil Quran Text (Uthmani, Version 1.1)');
    expect(notice).toContain('PLEASE DO NOT REMOVE OR CHANGE THIS COPYRIGHT BLOCK');
  });

  it('the grammar file covers every ayah of the text', () => {
    const rows = readFileSync(join(ROOT, grammar.path), 'utf8').split('\n').filter(Boolean).map((l) => l.split('\t'));
    expect(rows.length).toBe(grammar.segments);
    expect(rows.every((r) => r.length === 4 && /^\d+:\d+:\d+:\d+$/.test(r[0]))).toBe(true);
    const words = new Set(rows.map((r) => r[0].slice(0, r[0].lastIndexOf(':'))));
    expect(words.size).toBe(grammar.words);
    const ayahs = new Set(rows.map((r) => r[0].split(':').slice(0, 2).join(':')));
    expect(ayahs.size).toBe(grammar.ayahs);
  });

  it('the verse translation, where it has been fetched, has one row for every ayah of the text, in the same order', () => {
    const entry = record.files.find((f) => f.path === 'quran/translation/en-saheeh.json');
    if (!entry || !existsSync(join(ROOT, entry.path))) return;
    const file = JSON.parse(readFileSync(join(ROOT, entry.path), 'utf8')) as { format: string; ayahs: [number, number, string, string][] };
    expect(file.format).toBe('qcm-translation');
    expect(file.ayahs).toHaveLength(text.ayahs);
    const order = readFileSync(join(ROOT, text.path), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('|').slice(0, 2).join(':'));
    expect(file.ayahs.map((a) => `${a[0]}:${a[1]}`)).toEqual(order);
    expect(file.ayahs.every((a) => typeof a[2] === 'string' && a[2].length > 0 && typeof a[3] === 'string')).toBe(true);
    // Square brackets always close. (A few verses nest one inside another.) The app relies on that to keep the translators' added words and the footnote marks apart from the text.
    const balanced = (t: string) => {
      let depth = 0;
      for (const ch of t) {
        if (ch === '[') depth += 1;
        if (ch === ']') depth -= 1;
        if (depth < 0) return false;
      }
      return depth === 0;
    };
    expect(file.ayahs.every((a) => balanced(a[2]))).toBe(true);
  });
});
