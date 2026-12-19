#!/usr/bin/env node
// Links the course's words to the ayahs of the whole Qur'an.
//
// Reads, and never changes:
//   private-content/course/pack.json       the course entries (not tracked; scripts/course-files.mjs)
//   course/link-rules.json                 hand-written rules for words with several uses
//   quran/text/quran-uthmani.txt           Tanzil's Uthmani text
//   quran/morphology/quran-morphology.txt  word-by-word grammar (root, dictionary form, role)
// Writes:
//   private-content/course/ayah-links.json for every ayah, which word is which course entry
//   work/ayah-links-report.json            per-entry detail for review (ignored by Git)
//
// A link says "this word in this ayah is a form of this course entry". It is
// made by rule from the grammar file, not by a person, and it does not say the
// word carries the entry's listed meaning in that ayah.
//
// How a word is matched, most specific first:
//   phrase  consecutive words equal to a multi-word entry
//   form    the written word (without attached prefixes) equals the entry as written
//   lemma   the word's dictionary form in the grammar file equals the entry
// Entries added to the course from 2026.11.09-1 never take a word from it:
//   linkAs "after"  (common words) are matched in a second round, only on words
//                   the first round left without a link
//   linkAs "over"   (common phrases) are laid over the words with the kind
//                   "over"; every word keeps its own link as well
// "Equals" means the same letters, and vowel marks that agree wherever both
// sides have one. The same letters with different vowels is never a match.
//
//   node scripts/link-ayahs.mjs            write the files and print a summary
//   node scripts/link-ayahs.mjs --check    fail if private-content/course/ayah-links.json is out of date

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agrees, letters, shape, unify } from '../src/lib/arabic-forms.mjs';
import { COURSE_FILES } from './course-files.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const sha = (text) => createHash('sha256').update(text).digest('hex');

const packText = read(COURSE_FILES.pack);
const pack = JSON.parse(packText);
const rules = JSON.parse(read('course/link-rules.json'));
const quranText = read('quran/text/quran-uthmani.txt');
const grammarText = read('quran/morphology/quran-morphology.txt');

// Spelling: one writing convention for the course, the text and the grammar file, and the comparison that makes a
// link. Shared with the app, which holds written answers to the same conventions.

// ---------------------------------------------------------------- the text

const MARK_ONLY = /^[ۖ-۞۩۝]+$/;
const ayahs = [];
for (const line of quranText.split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const [s, a, text] = line.split('|');
  ayahs.push({ surah: Number(s), ayah: Number(a), text, tokens: text.split(' ') });
}
const basmala = ayahs[0].tokens.map((t) => letters(shape(t)));
for (const y of ayahs) {
  // Tanzil prints the basmala in front of the first ayah of every surah but 1 and 9.
  const opens = y.ayah === 1 && y.surah !== 1 && y.surah !== 9 && basmala.every((b, i) => letters(shape(y.tokens[i] ?? '')) === b);
  y.skip = opens ? basmala.length : 0;
  y.wordTokens = [];
  y.tokens.forEach((t, i) => {
    if (i >= y.skip && !MARK_ONLY.test(t)) y.wordTokens.push(i);
  });
}

// ---------------------------------------------------------------- the grammar file

const ROLE_NAMES = new Set(['NEG', 'REL', 'INTG', 'COND', 'DEM', 'SUB', 'RES', 'EXP', 'CERT', 'VOC', 'PRO', 'PRP', 'CIRC', 'SUP', 'REM', 'CONJ', 'EMPH', 'FUT', 'T', 'LOC', 'ACC', 'P', 'PN', 'PRON', 'ADJ', 'INL', 'ANS', 'AMD', 'AVR', 'CAUS', 'COM', 'EQ', 'EXH', 'EXL', 'IMPN', 'INC', 'INT', 'PREV', 'RET', 'RSLT', 'SUR', 'DIST', 'ATT', 'ADDR', 'IMPV', 'PASS', 'ACT_PCPL', 'PASS_PCPL', 'VN']);
const words = new Map();
for (const line of grammarText.split('\n')) {
  if (!line) continue;
  const [ref, form, tag, featText] = line.split('\t');
  const [s, a, w] = ref.split(':').map(Number);
  const key = `${s}:${a}`;
  if (!words.has(key)) words.set(key, []);
  const list = words.get(key);
  if (!list[w - 1]) list[w - 1] = [];
  const feats = featText.split('|');
  list[w - 1].push({
    form,
    tag,
    feats: new Set(feats),
    lem: feats.find((f) => f.startsWith('LEM:'))?.slice(4) ?? null,
    root: feats.find((f) => f.startsWith('ROOT:'))?.slice(5) ?? null,
    prefix: feats.includes('PREF'),
    suffix: feats.includes('SUFF'),
  });
}

/** Everything about one word of the text that matching needs. */
function describe(segments) {
  const stem = segments.find((g) => !g.prefix && !g.suffix) ?? null;
  const core = segments.filter((g) => !g.prefix);
  // A doubling mark on the first letter of a word shows how it runs on from
  // the word or article before it when recited. It is not part of the word.
  const written = (parts) => {
    const sh = shape(parts.map((g) => g.form).join(''));
    if (sh.length) sh[0].d = false;
    return sh;
  };
  const roles = new Set();
  for (const g of core) if (!g.suffix || g === stem) for (const f of g.feats) if (ROLE_NAMES.has(f)) roles.add(f);
  return {
    stem,
    prefixes: segments.filter((g) => g.prefix && g.lem).map((g) => ({ lemmaText: g.lem, roles: new Set([...g.feats].filter((f) => ROLE_NAMES.has(f))) })),
    hasArticle: segments.some((g) => g.prefix && g.feats.has('DET')),
    root: stem?.root ?? null,
    verbForm: stem ? Number([...stem.feats].find((f) => f.startsWith('VF:'))?.slice(3) ?? 0) : 0,
    tag: stem?.tag ?? null,
    lemma: stem?.lem ? shape(stem.lem) : null,
    lemmaText: stem?.lem ?? null,
    whole: written(segments),
    core: written(core),
    bare: written(core.filter((g) => !g.suffix || g === stem)),
    roles,
  };
}

const skipped = [];
const mismatched = [];
let alignedWords = 0;
for (const y of ayahs) {
  const key = `${y.surah}:${y.ayah}`;
  const list = words.get(key) ?? [];
  y.words = null;
  // The grammar file must describe the same words, in the same order, as the
  // text. An ayah with a different number of words is left out whole; a single
  // word spelled differently is left out by itself.
  if (list.length !== y.wordTokens.length) {
    skipped.push(key);
    continue;
  }
  y.words = list.map((segs, i) => {
    const word = describe(segs);
    if (letters(word.whole) !== letters(shape(y.tokens[y.wordTokens[i]]))) {
      mismatched.push(`${key}:${i + 1}`);
      word.stem = null;
      word.prefixes = [];
    }
    return word;
  });
  alignedWords += list.length;
}

// ---------------------------------------------------------------- verbs
//
// The course lists a verb in its dictionary form ("he did"). The grammar file
// names a verb by a form that occurs in the Qur'an, which is often another
// tense, so the two cannot always be compared as written. Every verb in the
// grammar file does carry its root and its pattern number, and from those the
// letters of the dictionary form follow by rule. A course verb is matched when
// its letters are the letters that rule gives. Vowels are not compared here.

const HAMZA = /[\u0623\u0625\u0624\u0626\u0621]/g;
const skeleton = (sh) => sh.map((x) => (x.d ? `${x.c}\u0651` : x.c)).join('').replace(HAMZA, '\u0621');
const WEAK = new Set(['\u0648', '\u064A']);

function dictionarySkeletons(root, form) {
  const r = [...root.replace(HAMZA, '\u0621')];
  if (r.length === 4) return form === 1 ? [r.join('')] : form === 2 ? [`\u062A${r.join('')}`] : [];
  if (r.length !== 3) return [];
  const [a, b, c] = r;
  const first = [a];
  const middle = WEAK.has(b) ? [b, '\u0627'] : [b];
  const last = WEAK.has(c) ? [c, '\u0627', '\u064A'] : [c];
  const out = new Set();
  const add = (...parts) => out.add(parts.join(''));
  const D = '\u0651'; // a doubled letter
  for (const A of first) for (const B of middle) for (const C of last) {
    // Two identical last letters are written once, doubled.
    const tails = b === c ? [`${B}${D}`, `${B}${C}`] : [`${B}${C}`];
    for (const BC of tails) {
      if (form === 1) add(A, BC);
      if (form === 3) add(A, '\u0627', BC);
      if (form === 4) {
        add('\u0621', A, BC);
        if (A === '\u0621') add('\u0621\u0627', BC); // hamza + hamza is written as a long alef
        if (WEAK.has(a)) add('\u0621', '\u0648', BC);
      }
      if (form === 6) add('\u062A', A, '\u0627', BC);
      if (form === 7) add('\u0627\u0646', A, BC);
      if (form === 8) {
        add('\u0627', A, '\u062A', BC);
        if (WEAK.has(a) || A === '\u0621' || A === '\u062A') add('\u0627\u062A', D, BC); // the first letter merges into a doubled t
        if ('\u0635\u0636\u0637\u0638'.includes(A)) add('\u0627', A, '\u0637', BC);
        if ('\u062F\u0630\u0632'.includes(A)) {
          add('\u0627', A, '\u062F', BC);
          add('\u0627', A, D, BC);
        }
      }
      if (form === 10) add('\u0627\u0633\u062A', A, BC);
    }
    if (form === 2) add(A, B, D, C);
    if (form === 5) add('\u062A', A, B, D, C);
    if (form === 9) add('\u0627', A, B, C, D);
  }
  return [...out];
}

// ---------------------------------------------------------------- the course entries

const verbGroups = new Map(); // skeleton -> Set("root|form")
for (const y of ayahs) {
  for (const w of y.words ?? []) {
    if (w.tag !== 'V' || !w.root || !w.verbForm) continue;
    const id = `${w.root}|${w.verbForm}`;
    for (const k of dictionarySkeletons(w.root, w.verbForm)) {
      if (!verbGroups.has(k)) verbGroups.set(k, new Set());
      verbGroups.get(k).add(id);
    }
  }
}

const VERB_LESSON = /^(Measure|Irregular Verbs)/;
const SEPARATORS = /[\/۞←(){}]/;

// The course copies some entries with the run-on doubling mark the text gives their first letter; see describe().
const firstLetterPlain = (sh) => {
  if (sh.length) sh[0].d = false;
  return sh;
};

const primaryForms = new Map();
const entries = pack.vocabulary.map((v) => {
  const rule = rules.entries[v.id] ?? {};
  const raw = unify(v.arabic);
  const parts = raw.split(SEPARATORS).map((p) => p.trim()).filter(Boolean);
  const alternatives = parts
    .filter((p) => !p.includes('...'))
    .map((p) => p.split(/\s+/).filter(Boolean).map((w) => firstLetterPlain(shape(w))))
    .filter((p) => p.length > 0 && p.every((w) => w.length > 0));
  for (const extra of rule.alsoForms ?? []) alternatives.push([firstLetterPlain(shape(extra))]);
  const verb = VERB_LESSON.test(v.category ?? '') || !!v.morphology?.measure;
  // Which verbs of the grammar file this entry is the dictionary form of.
  const verbIds = new Set();
  if (verb) for (const alt of alternatives) if (alt.length === 1) for (const id of verbGroups.get(skeleton(alt[0])) ?? []) verbIds.add(id);
  if (rule.verbIs) {
    verbIds.clear();
    for (const id of rule.verbIs) verbIds.add(id);
  }
  return { v, rule, raw, alternatives, split: raw.includes('...'), verb, verbIds, articleOnly: [], over: v.linkAs === 'over' };
});
for (const e of entries) {
  // Only the course's own entries: an entry added later never takes a spelling from it.
  if (e.v.linkAs) continue;
  const first = e.alternatives[0];
  if (first && first.length === 1) {
    const k = letters(first[0]);
    if (!primaryForms.has(k)) primaryForms.set(k, []);
    primaryForms.get(k).push({ id: e.v.id, shape: first[0] });
  }
}
// "before (from)": a bracketed helper word that is a course entry in its own
// right belongs to that entry, not to this one.
for (const e of entries) {
  e.dropped = [];
  e.alternatives = e.alternatives.filter((alt, i) => {
    if (i === 0 || alt.length !== 1) return true;
    const clash = (primaryForms.get(letters(alt[0])) ?? []).some((p) => p.id !== e.v.id && agrees(p.shape, alt[0]));
    if (clash) e.dropped.push(letters(alt[0]));
    return !clash;
  });
}

// An entry written with the article ("the Hereafter") is also looked for
// without it, but only on words that carry the article.
for (const e of entries) {
  for (const alt of [...e.alternatives]) {
    if (alt.length === 1 && alt[0].length > 3 && alt[0][0].c === '\u0627' && alt[0][1].c === '\u0644') e.articleOnly.push(alt[0].slice(2));
  }
}

// ---------------------------------------------------------------- matching

// Lower is more specific. "whole" and "core" are both reported as "form".
const METHOD = { phrase: 0, whole: 1, core: 2, lemma: 3 };
const KIND = { phrase: 0, form: 1, lemma: 2, attached: 3, shared: 4, over: 5 };
const kindOf = (method) => (method === METHOD.phrase ? KIND.phrase : method === METHOD.lemma ? KIND.lemma : KIND.form);

function rolesAllow(rule, word) {
  if (rule.requireRoles && !rule.requireRoles.some((r) => word.roles.has(r))) return false;
  if (rule.excludeRoles && rule.excludeRoles.some((r) => word.roles.has(r))) return false;
  if (rule.requireLemma && !rule.requireLemma.includes(word.lemmaText)) return false;
  if (rule.requireRoot && !rule.requireRoot.includes(word.root)) return false;
  return true;
}

function matchWord(e, alt, word) {
  if (!word.stem) return null;
  if (e.verb ? word.tag !== 'V' : word.tag === 'V' && !e.rule.allowVerb) return null;
  if (!rolesAllow(e.rule, word)) return null;
  if (e.verb && !e.rule.allowVerb) {
    // By root and pattern; see "verbs" above.
    return e.verbIds.has(`${word.root}|${word.verbForm}`) ? METHOD.lemma : null;
  }
  // An entry written with the article does not outrank the same noun listed
  // without it: "the city" in the text may be either entry.
  const withArticle = alt.length > 3 && alt[0].c === '\u0627' && alt[1].c === '\u0644' && word.hasArticle;
  if (agrees(alt, word.whole, true)) return withArticle ? METHOD.core : METHOD.whole;
  if (agrees(alt, word.core, true) || agrees(alt, word.bare, true)) return METHOD.core;
  if (e.rule.formOnly) return null;
  if (word.lemma && agrees(alt, word.lemma)) return METHOD.lemma;
  return null;
}

/** For an entry written with the article: the same word, on a word of the text that has the article. */
function matchWithArticle(e, bare, word) {
  if (!word.stem || !word.hasArticle || word.tag === 'V' || !rolesAllow(e.rule, word)) return null;
  if (agrees(bare, word.bare, true)) return METHOD.core;
  if (word.lemma && agrees(bare, word.lemma)) return METHOD.lemma;
  return null;
}

/** A word of a phrase: the written word, with or without its prefixes, or its dictionary form. */
function matchPhraseWord(shapeOfWord, word) {
  return agrees(shapeOfWord, word.whole, true) || agrees(shapeOfWord, word.core, true) || agrees(shapeOfWord, word.bare, true) || (word.lemma ? agrees(shapeOfWord, word.lemma, true) : false);
}

const claims = new Map(); // "ayahIndex:wordIndex" -> [{ entry, method }]
const claim = (ai, wi, entry, method) => {
  const k = `${ai}:${wi}`;
  if (!claims.has(k)) claims.set(k, []);
  const list = claims.get(k);
  const had = list.find((c) => c.entry === entry);
  if (had) had.method = Math.min(had.method, method);
  else list.push({ entry, method });
};

const attachedByAyah = ayahs.map(() => []);

// Course entries first; entries added later (`linkAs: "after"`) in a second round. Phrases laid over words come last.
const isLater = (e) => e.v.linkAs === 'after';
function claimRound(round) {
  ayahs.forEach((y, ai) => {
    if (!y.words) return;
    for (const e of round) {
      if (e.rule.skip || e.over) continue;
      // A particle written onto the front of another word ("and", "in", "for").
      if (e.rule.attached) {
        y.words.forEach((word, wi) => {
          if (word.prefixes.some((p) => e.rule.attached.includes(p.lemmaText) && (!e.rule.requireRoles || e.rule.requireRoles.some((r) => p.roles.has(r))))) attachedByAyah[ai].push([y.wordTokens[wi], e]);
        });
      }
      for (const bare of e.articleOnly) {
        y.words.forEach((word, wi) => {
          const m = matchWithArticle(e, bare, word);
          if (m !== null) claim(ai, wi, e, m);
        });
      }
      for (const alt of e.alternatives) {
        // The attached particle itself was handled above; its other spellings ("hal") are matched as words.
        if (e.rule.attached && alt.length === 1 && alt[0].length < 2) continue;
        if (alt.length === 1) {
          y.words.forEach((word, wi) => {
            const m = matchWord(e, alt[0], word);
            if (m !== null) claim(ai, wi, e, m);
          });
        } else {
          for (let wi = 0; wi + alt.length <= y.words.length; wi += 1) {
            if (alt.every((w, k) => matchPhraseWord(w, y.words[wi + k]))) for (let k = 0; k < alt.length; k += 1) claim(ai, wi + k, e, METHOD.phrase);
          }
        }
      }
      // "nothing ... but": both halves in the same ayah, in order, each in the named role.
      if (e.split && e.rule.pair) {
        const [first, second] = e.rule.pair;
        const at = (spec, from) => y.words.findIndex((w, i) => i >= from && spec.lemma.includes(w.lemmaText) && (!spec.roles || spec.roles.some((r) => w.roles.has(r))));
        let from = 0;
        for (;;) {
          const i = at(first, from);
          if (i < 0) break;
          const j = at(second, i + 1);
          if (j < 0) break;
          // The second half stays with its own entry ("except").
          claim(ai, i, e, METHOD.phrase);
          from = j + 1;
        }
      }
    }
  });
}
claimRound(entries.filter((e) => !isLater(e)));

// One entry per word: the most specific match wins. Two entries matching
// equally well is a real ambiguity and the word is left unlinked.
const stats = new Map(entries.map((e) => [e.v.id, { id: e.v.id, arabic: e.v.arabic, meanings: e.v.meanings, category: e.v.category, words: 0, ayahs: new Set(), byMethod: [0, 0, 0], lostTo: {}, tiedWith: {}, lemmas: {}, roles: {}, roots: {}, shared: 0, attached: 0 }]));
const vocabIndex = new Map(pack.vocabulary.map((v, i) => [v.id, i]));
const linksByAyah = ayahs.map(() => []);
let tiedWords = 0;
function resolveClaims(onlyFree) {
  for (const [k, list] of claims) {
    const [ai, wi] = k.split(':').map(Number);
    // The second round takes only words the first left without a link.
    if (onlyFree && linksByAyah[ai].some((l) => l[0] === ayahs[ai].wordTokens[wi])) continue;
    const best = Math.min(...list.map((c) => c.method));
    let winners = list.filter((c) => c.method === best);
    if (winners.length > 1) {
      const preferred = winners.filter((c) => c.entry.rule.prefer);
      if (preferred.length === 1) winners = preferred;
    }
    for (const c of list) {
      if (winners.includes(c)) continue;
      const s = stats.get(c.entry.v.id);
      for (const w of winners) s.lostTo[w.entry.v.id] = (s.lostTo[w.entry.v.id] ?? 0) + 1;
    }
    if (winners.length > 1) {
      for (const c of winners) for (const o of winners) if (o !== c) stats.get(c.entry.v.id).tiedWith[o.entry.v.id] = (stats.get(c.entry.v.id).tiedWith[o.entry.v.id] ?? 0) + 1;
      // The course teaches one spelling under several meanings ("this" and
      // "these"). Such a word is linked to each of them, marked as one of several.
      // Any other tie is a real ambiguity and the word is left unlinked.
      const forms = (c) => [...c.entry.alternatives.filter((a) => a.length === 1).map((a) => a[0]), ...c.entry.articleOnly];
      const sameSpelling = winners.every((c) => forms(c).some((a) => forms(winners[0]).some((b) => agrees(a, b))));
      if (!sameSpelling) {
        tiedWords += 1;
        continue;
      }
      const y = ayahs[ai];
      for (const c of winners) {
        linksByAyah[ai].push([y.wordTokens[wi], vocabIndex.get(c.entry.v.id), KIND.shared]);
        const s = stats.get(c.entry.v.id);
        s.words += 1;
        s.shared += 1;
        s.ayahs.add(ai);
      }
      continue;
    }
    const { entry, method } = winners[0];
    const y = ayahs[ai];
    const word = y.words[wi];
    linksByAyah[ai].push([y.wordTokens[wi], vocabIndex.get(entry.v.id), kindOf(method)]);
    const s = stats.get(entry.v.id);
    s.words += 1;
    s.ayahs.add(ai);
    s.byMethod[kindOf(method)] += 1;
    if (word.lemmaText) s.lemmas[word.lemmaText] = (s.lemmas[word.lemmaText] ?? 0) + 1;
    if (word.root) s.roots[word.root] = (s.roots[word.root] ?? 0) + 1;
    const roleKey = [...word.roles].sort().join('+') || word.tag;
    s.roles[roleKey] = (s.roles[roleKey] ?? 0) + 1;
  }
}
resolveClaims(false);
claims.clear();
claimRound(entries.filter(isLater));
resolveClaims(true);

attachedByAyah.forEach((list, ai) => {
  for (const [token, e] of list) {
    const v = vocabIndex.get(e.v.id);
    if (linksByAyah[ai].some((l) => l[0] === token && l[1] === v)) continue;
    linksByAyah[ai].push([token, v, KIND.attached]);
    const s = stats.get(e.v.id);
    s.words += 1;
    s.attached += 1;
    s.ayahs.add(ai);
  }
});
// Phrases laid over the words: every run of words that is the phrase, each word keeping its own link as well.
const overEntries = entries.filter((e) => e.over);
ayahs.forEach((y, ai) => {
  if (!y.words) return;
  for (const e of overEntries) {
    const v = vocabIndex.get(e.v.id);
    for (const alt of e.alternatives) {
      for (let wi = 0; wi + alt.length <= y.words.length; wi += 1) {
        if (!alt.every((w, k) => matchPhraseWord(w, y.words[wi + k]))) continue;
        for (let k = 0; k < alt.length; k += 1) {
          const token = y.wordTokens[wi + k];
          if (!linksByAyah[ai].some((l) => l[0] === token && l[1] === v)) linksByAyah[ai].push([token, v, KIND.over]);
        }
        const st = stats.get(e.v.id);
        st.words += alt.length;
        st.ayahs.add(ai);
      }
    }
  }
});
for (const list of linksByAyah) list.sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1]);

// ---------------------------------------------------------------- the course's own examples
//
// The course pack came with its own ayah examples, each marking one word as an
// entry. Those marks were made by an earlier app from spelling alone. Here each
// is compared with the grammar file. Where the marked word has a different
// root from every word matched to the entry, it is a different word, and the
// mark is reported so it can be held back for a person to decide.

const ayahIndexByKey = new Map(ayahs.map((y, i) => [`${y.surah}:${y.ayah}`, i]));
const exampleReview = [];
for (const example of pack.examples) {
  const ai = ayahIndexByKey.get(`${example.surah}:${example.ayah}`);
  const y = ayahs[ai];
  if (!y || !y.words) continue;
  const shown = y.tokens.slice(y.skip);
  // Three stored examples begin with a stray space; the wording must otherwise be identical.
  const lead = example.arabicText.length - example.arabicText.trimStart().length;
  if (shown.join(' ') !== example.arabicText.trim()) continue;
  const starts = [];
  let at = 0;
  for (const t of shown) {
    starts.push(at);
    at += t.length + 1;
  }
  example.segments.forEach((segment, segmentIndex) => {
    const start = example.arabicText.indexOf(segment.text) - lead;
    if (start < 0 || segment.occurrences !== 1) return;
    const end = start + segment.text.length;
    const tokens = shown.map((t, i) => i).filter((i) => starts[i] < end && starts[i] + shown[i].length > start).map((i) => i + y.skip);
    const wordIndexes = tokens.map((t) => y.wordTokens.indexOf(t)).filter((w) => w >= 0);
    const entryIndex = vocabIndex.get(segment.vocabularyId);
    const st = stats.get(segment.vocabularyId);
    if (entryIndex === undefined || !st || wordIndexes.length === 0) return;
    const linked = linksByAyah[ai].some((l) => tokens.includes(l[0]) && l[1] === entryIndex);
    const roots = [...new Set(wordIndexes.map((w) => y.words[w].root).filter(Boolean))];
    const entryRoots = Object.keys(st.roots);
    const entry = entries[entryIndex];
    const marked = wordIndexes.map((w) => y.words[w]);
    let verdict = 'same-word';
    if (!linked) {
      if (roots.length > 0 && entryRoots.length > 0) verdict = roots.some((r) => entryRoots.includes(r)) ? 'same-root' : 'different-word';
      // A verb entry marked on a word that is not a verb and has no root (a name, a particle) is a different word too.
      else if (entry.verb && entryRoots.length > 0 && marked.every((w) => w.tag !== 'V')) verdict = 'different-word';
      else verdict = 'cannot-tell';
    }
    exampleReview.push({ exampleId: example.id, segmentIndex, vocabularyId: segment.vocabularyId, verdict, wordRoots: roots, entryRoots });
  });
}

if (process.argv.includes('--hold-examples')) {
  // Take contradicted marks out of practice. Nothing is deleted or corrected:
  // the mark gets the status "needs review" and a note saying why, and shows up
  // in Owner tools for a person to decide.
  const byKey = new Map(exampleReview.filter((r) => r.verdict === 'different-word').map((r) => [`${r.exampleId}#${r.segmentIndex}`, r]));
  let held = 0;
  for (const example of pack.examples) {
    example.segments.forEach((segment, i) => {
      const r = byKey.get(`${example.id}#${i}`);
      if (!r || segment.linkStatus === 'needs-review' || segment.linkStatus === 'rejected') return;
      segment.linkStatus = 'needs-review';
      segment.linkNotes = [...(segment.linkNotes ?? []), `Held back by the Qur'an-wide check: the grammar file gives the marked word the root ${r.wordRoots.join(', ') || '(none)'}, and this entry's words have the root ${r.entryRoots.join(', ')}. It looks like a different word.`];
      held += 1;
    });
  }
  if (held > 0) {
    if (pack.version === '2026.10.09-1') pack.version = '2026.10.10-1';
    writeFileSync(join(ROOT, COURSE_FILES.pack), packText.startsWith('{\n') ? `${JSON.stringify(pack, null, 2)}\n` : JSON.stringify(pack));
  }
  console.log(`Example links held back for review: ${held} (course version ${pack.version}).`);
  process.exit(0);
}

// ---------------------------------------------------------------- output

// A phrase laid over words links no word of its own: the counts are of words, as before there were any.
const wordLinks = linksByAyah.map((l) => l.filter((x) => x[2] !== KIND.over));
const linkedWords = wordLinks.reduce((n, l) => n + new Set(l.map((x) => x[0])).size, 0);
const linkedEntries = [...stats.values()].filter((s) => s.words > 0).length;

// The same counts stated over the whole text as the app shows it, which is the
// one denominator the app's screens use (src/domain/quran.ts, corpusCoverage).
// Every ayah is in it, the ones left out above included: their words are in the
// total and can never be linked. A word is counted once however many entries it
// is linked to. "Whole" means the word itself is a form of an entry; a word
// with only a particle written onto it linked (kind 3) is in "any" alone.
const ATTACHED = 3;
const text = { words: 0, inSkipped: 0, whole: 0, any: 0, ayahsWhole: 0, ayahsEvery: 0 };
ayahs.forEach((y, i) => {
  const n = y.wordTokens.length;
  text.words += n;
  if (!y.words) text.inSkipped += n;
  const any = new Set(wordLinks[i].map((l) => l[0]));
  const whole = new Set(wordLinks[i].filter((l) => l[2] !== ATTACHED).map((l) => l[0]));
  text.any += any.size;
  text.whole += whole.size;
  if (whole.size > 0) text.ayahsWhole += 1;
  if (n > 0 && whole.size === n) text.ayahsEvery += 1;
});
const output = {
  format: 'qcm-ayah-links',
  version: 1,
  note: 'Made by scripts/link-ayahs.mjs from the files below. Machine-matched; not reviewed by a person. Do not edit by hand.',
  sources: {
    course: { id: pack.id, version: pack.version, sha256: sha(packText) },
    rules: { sha256: sha(read('course/link-rules.json')) },
    text: { name: 'Tanzil Quran Text (Uthmani, Version 1.1)', sha256: sha(quranText), credit: 'Tanzil Project, tanzil.net' },
    grammar: { name: 'Quranic Arabic Corpus morphology 0.4, as revised at github.com/mustafa0x/quran-morphology', sha256: sha(grammarText), credit: 'Quranic Arabic Corpus, corpus.quran.com' },
  },
  // What the third number of a link means.
  kinds: ['phrase', 'form', 'lemma', 'attached', 'shared', 'over'],
  counts: {
    ayahs: ayahs.length,
    ayahsLinked: wordLinks.filter((l) => l.length > 0).length,
    ayahsSkipped: skipped.length,
    wordsSkipped: mismatched.length,
    words: alignedWords,
    wordsLinked: linkedWords,
    entries: entries.length,
    entriesLinked: linkedEntries,
    wordsLeftAmbiguous: tiedWords,
    textWords: text.words,
    textWordsInSkippedAyahs: text.inSkipped,
    textWordsWholeLinked: text.whole,
    textWordsAnyLinked: text.any,
    ayahsWholeLinked: text.ayahsWhole,
    ayahsEveryWordLinked: text.ayahsEvery,
  },
  skipped,
  mismatched,
  vocab: pack.vocabulary.map((v) => v.id),
  // One item per ayah, in the order of the text file: the tokens to skip at
  // the start (a printed basmala), then [token index, vocab index, kind].
  ayahs: ayahs.map((y, i) => [y.skip, linksByAyah[i]]),
};
const outText = `${JSON.stringify(output)}\n`;
const outPath = join(ROOT, COURSE_FILES.links);

if (process.argv.includes('--check')) {
  const current = existsSync(outPath) ? readFileSync(outPath, 'utf8') : '';
  if (current !== outText) {
    console.error(`${COURSE_FILES.links} is out of date. Run: npm run link:ayahs`);
    process.exit(1);
  }
  console.log(`${COURSE_FILES.links} matches its sources.`);
} else {
  writeFileSync(outPath, outText);
  mkdirSync(join(ROOT, 'work'), { recursive: true });
  const report = [...stats.values()].map((s) => ({ ...s, ayahs: s.ayahs.size, dropped: entries.find((e) => e.v.id === s.id).dropped, verb: entries.find((e) => e.v.id === s.id).verb, verbIds: [...entries.find((e) => e.v.id === s.id).verbIds] }));
  writeFileSync(join(ROOT, 'work', 'ayah-links-report.json'), JSON.stringify({ counts: output.counts, skipped, entries: report }, null, 1));
  writeFileSync(join(ROOT, 'work', 'example-link-review.json'), JSON.stringify(exampleReview, null, 1));
}
const verdicts = {};
for (const r of exampleReview) verdicts[r.verdict] = (verdicts[r.verdict] ?? 0) + 1;
console.log(`The course's own example links, against the grammar file: ${JSON.stringify(verdicts)}.`);

const c = output.counts;
console.log(`Ayahs: ${c.ayahs}; with at least one linked word: ${c.ayahsLinked}; left out because the text and grammar file count words differently: ${c.ayahsSkipped}; single words left out for a spelling difference: ${c.wordsSkipped}.`);
console.log(`Words the linker could compare: ${c.words}; with any link: ${c.wordsLinked} (${((100 * c.wordsLinked) / c.words).toFixed(1)}%); left unlinked as ambiguous: ${c.wordsLeftAmbiguous}.`);
console.log(`Over the whole text as shown (${c.textWords} words, ${c.textWordsInSkippedAyahs} of them in the ayahs left out): the word itself a form of an entry: ${c.textWordsWholeLinked} (${((100 * c.textWordsWholeLinked) / c.textWords).toFixed(2)}%); any link, attached particles included: ${c.textWordsAnyLinked} (${((100 * c.textWordsAnyLinked) / c.textWords).toFixed(2)}%).`);
console.log(`Ayahs with a word that is itself a form of an entry: ${c.ayahsWholeLinked}; with every word one: ${c.ayahsEveryWordLinked}.`);
console.log(`Course entries: ${c.entries}; linked to at least one ayah: ${c.entriesLinked}.`);
console.log(`${COURSE_FILES.links}: ${(Buffer.byteLength(outText) / 1024).toFixed(0)} KB.`);
