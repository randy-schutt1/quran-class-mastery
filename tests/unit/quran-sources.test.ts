import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The Qur'an text and the word-by-word grammar file are reference data that
// must never be edited. This checks them against the record made when they
// were downloaded (quran/sources.json). It reads structure only.

const ROOT = process.cwd();
const record = JSON.parse(readFileSync(join(ROOT, 'quran', 'sources.json'), 'utf8')) as {
  files: { path: string; bytes: number; sha256: string; ayahs: number; surahs?: number; words?: number; segments?: number }[];
};
const [text, grammar] = record.files;

describe('quran reference files', () => {
  it('are byte-for-byte what was downloaded', () => {
    for (const file of record.files) {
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
});
