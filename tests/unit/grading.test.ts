import { describe, expect, it } from 'vitest';
import { acceptedAnswers, gradeTyped, isScoringTask, isUnaided, meaningsOverlap, resolveRating, sameListedMeaning } from '@/domain/grading';
import { toCsv } from '@/lib/csv';
import { ActiveTimer } from '@/domain/active-timer';

// Glosses below are invented to exercise each formatting pattern; none is course text.
describe('typed answers', () => {
  it('accepts each slash alternative and the whole gloss', () => {
    const m = ['Quick/ fast/ rapid'];
    for (const a of ['quick', 'Fast', ' rapid ', 'quick fast rapid']) expect(gradeTyped(a, m).matched).toBe(true);
    expect(gradeTyped('slow', m).matched).toBe(false);
  });

  it('treats parenthesised parts as optional', () => {
    expect([...acceptedAnswers(['(It is) late'])]).toEqual(expect.arrayContaining(['late', 'it is late']));
    expect(gradeTyped('trees', ['Tree(s)']).matched).toBe(true);
    expect(gradeTyped('tree', ['Tree(s)']).matched).toBe(true);
    expect(gradeTyped('north side', ['North (side)']).matched).toBe(true);
    expect(gradeTyped('outdoors', ['Out(doors)/ outside']).matched).toBe(true);
    expect(gradeTyped('awake', ['(A)wake']).matched).toBe(true);
  });

  it('makes the infinitive "to" and articles optional and ignores case, accents and punctuation', () => {
    expect(gradeTyped('walk', ['to Walk']).matched).toBe(true);
    expect(gradeTyped('To walk.', ['to Walk']).matched).toBe(true);
    expect(gradeTyped('run', ['to Walk, to Run']).matched).toBe(true);
    expect(gradeTyped("the caf'e", ['The Caf\u2019\u0113']).matched).toBe(true);
    expect(gradeTyped('cafe', ['The Caf\u2019\u0113']).matched).toBe(false);
  });

  it('does not split an ordinary comma phrase into loose single words', () => {
    expect(gradeTyped('no', ['No, never']).matched).toBe(false);
    expect(gradeTyped('no never', ['No, never']).matched).toBe(true);
  });

  it('accepts the learner\u2019s own saved alternatives', () => {
    expect(gradeTyped('swift', ['Quick/ fast']).matched).toBe(false);
    expect(gradeTyped('swift', ['Quick/ fast'], ['swift']).matched).toBe(true);
  });

  it('rejects an empty answer', () => {
    expect(gradeTyped('   ', ['Tree']).matched).toBe(false);
  });

  it('detects glosses that would make a choice ambiguous', () => {
    expect(meaningsOverlap(['Tree'], ['Tree'])).toBe(true);
    expect(meaningsOverlap(['Clan/ Tribe of'], ['Clan/ tribe of'])).toBe(true);
    expect(meaningsOverlap(['Gift/ Present'], ['Gift/ Reward'])).toBe(true);
    expect(meaningsOverlap(['Soon (in a while)'], ['Soon (right away)'])).toBe(true);
    expect(meaningsOverlap(['Tree'], ['Tree(s)'])).toBe(true);
    expect(meaningsOverlap(['Tree'], ['River'])).toBe(false);
  });

  // Invented glosses, one for each way the course writes a meaning.
  const same: [string[], string[]][] = [
    [['Zorb'], ['zorb']],
    [['Blick/ Wub of'], ['Blick/ wub of']],
    [['Zorb'], ['Zorb(s)']],
    [['Florn ...'], ['Florn']],
    [['Quib ?'], ['Quib?']],
    [['to Plim down'], ['to Plim Down']],
  ];
  const apart: [string[], string[]][] = [
    // A slash that joins a phrase is not a choice between meanings.
    [['Zorb'], ['Zorb/ no Wugs']],
    // A qualifier written apart names another sense.
    [['Zorb'], ['Zorb (paw)']],
    [['Zorb'], ['Zorb (+nouns)']],
    [['Zorb (+nouns)'], ['Zorb (+verbs)']],
    // One of several listed meanings is not the meaning.
    [['Zorb'], ['Plim/ Zorb']],
    [['Zorb'], ['to Zorb']],
    [['Zorb'], ['Zorb, indeed']],
    [['Glooper'], ['Gleep → Glooper → Gloopest']],
    // A question word is not the same word asking nothing.
    [['Quib ...?'], ['Quib']],
  ];

  it('calls two entries both right only when the course lists the same whole meaning', () => {
    for (const [a, b] of same) {
      expect(sameListedMeaning(a, b)).toBe(true);
      expect(sameListedMeaning(b, a)).toBe(true);
    }
    for (const [a, b] of apart) {
      expect(sameListedMeaning(a, b)).toBe(false);
      expect(sameListedMeaning(b, a)).toBe(false);
    }
  });

  it('keeps out of the wrong choices anything that could be taken for the meaning, including every step of an arrow and the head of a comma phrase', () => {
    for (const [a, b] of [...same, ...apart]) expect(meaningsOverlap(a, b)).toBe(true);
    expect(meaningsOverlap(['Glooper'], ['Gleep → Glooper → Gloopest'])).toBe(true);
    expect(meaningsOverlap(['Gloopest'], ['Gleep → Glooper → Gloopest'])).toBe(true);
    expect(meaningsOverlap(['Zorb'], ['Zorb, indeed'])).toBe(true);
    expect(meaningsOverlap(['Zorb'], ['Plim'])).toBe(false);
    expect(meaningsOverlap(['Gleep → Glooper'], ['Plim, Zorb'])).toBe(false);
  });

  it('typed answers are checked exactly as before: the arrow and comma steps only keep choices apart', () => {
    expect(gradeTyped('glooper', ['Gleep → Glooper → Gloopest']).matched).toBe(false);
    expect(gradeTyped('gleep', ['Gleep → Glooper → Gloopest']).matched).toBe(true);
    expect(gradeTyped('zorb', ['Zorb, indeed']).matched).toBe(false);
    expect(gradeTyped('zorb', ['Zorb/ no Wugs']).matched).toBe(true);
  });
});

describe('rating policy', () => {
  const base = { taskType: 'flashcard' as const, outcome: 'correct' as const, hintCount: 0, revealed: false };

  it('never records a wrong answer as Hard, Good or Easy', () => {
    for (const selfRating of ['hard', 'good', 'easy'] as const) {
      expect(resolveRating({ ...base, outcome: 'incorrect', selfRating })).toBe('again');
      expect(resolveRating({ ...base, outcome: 'revealed', revealed: true, selfRating })).toBe('again');
    }
  });

  it('treats a hinted correct answer as assisted: rated Again, not unaided', () => {
    const hinted = { ...base, hintCount: 1, selfRating: 'easy' as const };
    expect(isUnaided(hinted)).toBe(false);
    expect(resolveRating(hinted)).toBe('again');
  });

  it('keeps the self-rating for an unaided correct answer and defaults to Good', () => {
    expect(resolveRating({ ...base, selfRating: 'hard' })).toBe('hard');
    expect(resolveRating({ ...base, selfRating: 'easy' })).toBe('easy');
    expect(resolveRating({ ...base })).toBe('good');
    expect(resolveRating({ ...base, selfRating: 'again' })).toBe('good');
  });

  it('gives recognition and teaching no scheduler rating at all', () => {
    expect(isScoringTask('recognition')).toBe(false);
    expect(isScoringTask('teach')).toBe(false);
    expect(resolveRating({ ...base, taskType: 'recognition' })).toBeNull();
    expect(resolveRating({ ...base, taskType: 'teach', outcome: 'viewed' })).toBeNull();
    for (const t of ['flashcard', 'typed', 'production', 'context'] as const) expect(isScoringTask(t)).toBe(true);
  });
});

describe('CSV export', () => {
  it('neutralises cells a spreadsheet would run as formulas and quotes separators', () => {
    const csv = toCsv(['a', 'b'], [['=SUM(A1)', '+1'], ['-2', '@x'], ['plain, text', 'say "hi"'], ['\tTab', 5]]);
    const lines = csv.trim().split('\r\n');
    expect(lines[1]).toBe("'=SUM(A1),'+1");
    expect(lines[2]).toBe("'-2,'@x");
    expect(lines[3]).toBe('"plain, text","say ""hi"""');
    expect(lines[4].startsWith("'\tTab")).toBe(true);
  });
});

describe('active timer', () => {
  it('counts visible, recently interacted time only', () => {
    const t = new ActiveTimer(0, 60_000);
    expect(t.elapsed(10_000)).toBe(10_000);
    t.hidden(10_000);
    expect(t.elapsed(500_000)).toBe(10_000);
    t.visible(500_000);
    expect(t.elapsed(505_000)).toBe(15_000);
  });

  it('stops crediting time one idle window after the last interaction', () => {
    const t = new ActiveTimer(0, 60_000);
    t.interaction(5_000);
    expect(t.isIdle(70_000)).toBe(true);
    expect(t.elapsed(1_000_000)).toBe(65_000);
    t.interaction(1_000_000);
    expect(t.elapsed(1_010_000)).toBe(75_000);
  });

  it('counts nothing while the page starts hidden', () => {
    const t = new ActiveTimer(0, 60_000, false);
    expect(t.elapsed(30_000)).toBe(0);
  });
});
