import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { conceptProblems, mayShow, reservedLeaks, stillUnseen, withoutReserved, type ConceptCard, type ConceptContext, type ConceptReview, type ReservedSet } from '@/domain/concepts';

// The gate for reviewed teaching content, tested with invented data. The app
// holds no concept card and no reserved passage: this checks the rule alone.

const ctx: ConceptContext = { lessonVocabulary: new Set(['w1', 'w2', 'w3']), exampleIds: new Set(['ex-1', 'quran:2:2']) };

const approved = (over: Partial<ConceptReview> = {}): ConceptReview => ({ reviewer: 'An invented teacher', role: 'teacher', qualification: 'Invented for this test.', reviewedAt: '2026-11-02T10:00:00.000Z', scope: ['explanation', 'examples', 'contextual-sense'], decision: 'approved', ...over });

const card = (over: Partial<ConceptCard> = {}): ConceptCard => ({
  id: 'concept-test-1',
  lessonId: 'lesson-1',
  updatedAt: '2026-11-01T10:00:00.000Z',
  title: 'An invented point of grammar',
  explanation: 'Invented prose with no Arabic in it. The first word points at something near; the second at something far.',
  vocabularyIds: ['w1', 'w2'],
  contrasts: [{ vocabularyIds: ['w1', 'w2'], point: 'Near against far.' }],
  examples: [{ exampleId: 'ex-1', segmentIndex: 0, note: 'The marked word is the near one.' }],
  sources: [{ title: 'An invented source', locator: 'page 1' }],
  reviews: [approved()],
  rights: { basis: 'reviewer-authored', holder: 'An invented teacher', scope: 'owner-devices', evidence: 'Invented: a note from the reviewer dated 2 November.', decidedAt: '2026-11-02T10:00:00.000Z' },
  ...over,
});

describe('a concept card as a record', () => {
  it('a well-formed card has nothing wrong with it', () => {
    expect(conceptProblems(card(), ctx)).toEqual([]);
  });

  it('carries no Arabic of its own: Arabic comes only from the course or the text, by id', () => {
    // Built from code points, as every Arabic test string in this project is.
    const arabic = String.fromCodePoint(0x0628, 0x062a, 0x062b);
    for (const over of [{ explanation: `Prose with ${arabic} in it.` }, { title: arabic }, { contrasts: [{ vocabularyIds: ['w1', 'w2'], point: arabic }] }, { examples: [{ exampleId: 'ex-1', segmentIndex: 0, note: arabic }] }] as Partial<ConceptCard>[]) {
      expect(conceptProblems(card(over), ctx).some((p) => /contains Arabic script/.test(p))).toBe(true);
    }
  });

  it('is tied to usable words of its own lesson, to ayahs the app holds, and to a source', () => {
    expect(conceptProblems(card({ vocabularyIds: [] , contrasts: [] }), ctx)).toContain('The card is not tied to any word.');
    expect(conceptProblems(card({ vocabularyIds: ['w1', 'held-back-word'], contrasts: [] }), ctx)).toContain('"held-back-word" is not a usable word of the card\'s lesson.');
    expect(conceptProblems(card({ contrasts: [{ vocabularyIds: ['w1', 'w3'], point: 'x' }] }), ctx)).toContain('A contrast names "w3", which is not one of the card\'s words.');
    expect(conceptProblems(card({ contrasts: [{ vocabularyIds: ['w1'], point: 'x' }] }), ctx)).toContain('A contrast needs at least two words.');
    expect(conceptProblems(card({ examples: [{ exampleId: 'made-up-ayah', segmentIndex: 0, note: 'x' }] }), ctx)).toContain('"made-up-ayah" is not an ayah the app holds.');
    expect(conceptProblems(card({ sources: [] }), ctx)).toContain('The card names no source.');
  });
});

describe('when a card may be shown', () => {
  it('reviewed by a teacher after its last change, with rights that reach the place: yes', () => {
    expect(mayShow(card(), ctx, 'owner-devices')).toEqual({ ok: true, why: [] });
    expect(mayShow(card(), ctx, 'this-mac').ok).toBe(true);
  });

  it('with no review, or only the owner’s or an agent’s: no', () => {
    expect(mayShow(card({ reviews: [] }), ctx, 'this-mac')).toMatchObject({ ok: false });
    for (const role of ['owner', 'agent'] as const) {
      const got = mayShow(card({ reviews: [approved({ role })] }), ctx, 'this-mac');
      expect(got.ok).toBe(false);
      expect(got.why).toContain('No teacher or scholar has reviewed its explanation since it was last changed.');
    }
  });

  it('a review from before its wording changed does not cover it', () => {
    const got = mayShow(card({ updatedAt: '2026-11-03T09:00:00.000Z' }), ctx, 'this-mac');
    expect(got.ok).toBe(false);
    expect(got.why).toHaveLength(3);
  });

  it('the latest qualified word on each part stands: a later "changes requested" closes it again', () => {
    const later = approved({ reviewer: 'A second invented teacher', reviewedAt: '2026-11-05T10:00:00.000Z', scope: ['contextual-sense'], decision: 'changes-requested' });
    const got = mayShow(card({ reviews: [approved(), later] }), ctx, 'this-mac');
    expect(got).toEqual({ ok: false, why: ['Its contextual sense was last marked "changes-requested" by A second invented teacher.'] });
    // An approval of the explanation alone is not an approval of its examples.
    expect(mayShow(card({ reviews: [approved({ scope: ['explanation'] })] }), ctx, 'this-mac').why).toEqual(['No teacher or scholar has reviewed its examples since it was last changed.', 'No teacher or scholar has reviewed its contextual sense since it was last changed.']);
    // A card with no examples needs only its explanation approved.
    expect(mayShow(card({ examples: [], reviews: [approved({ scope: ['explanation'] })] }), ctx, 'this-mac').ok).toBe(true);
  });

  it('rights must be recorded, with evidence, and reach as far as the copy of the app does', () => {
    expect(mayShow(card({ rights: { ...card().rights, basis: 'unknown' } }), ctx, 'this-mac').why).toEqual(['The rights to show it are not recorded.']);
    expect(mayShow(card({ rights: { ...card().rights, evidence: ' ' } }), ctx, 'this-mac').why).toEqual(['The rights to show it have no evidence recorded.']);
    // The hosted app can be fetched by anyone with its address: rights for the owner's devices do not reach it.
    expect(mayShow(card(), ctx, 'hosted-app')).toEqual({ ok: false, why: ['It may be shown no more widely than "owner-devices", and this copy is "hosted-app".'] });
  });

  it('test data is never shown, and a badly formed card is never shown', () => {
    expect(mayShow(card({ synthetic: true }), ctx, 'this-mac')).toEqual({ ok: false, why: ['This card is test data.'] });
    expect(mayShow(card({ sources: [] }), ctx, 'this-mac').ok).toBe(false);
  });
});

describe('passages held back for assessment', () => {
  const set: ReservedSet = { id: 'baseline', fixedAt: '2026-11-01T00:00:00.000Z', exampleIds: ['quran:2:2', 'quran:3:3', 'quran:4:4'] };
  const seen = (exampleId: string | null, happenedAt: string) => ({ exampleId, happenedAt });

  it('an ayah that has appeared on any saved card is no longer unseen', () => {
    const events = [seen('quran:3:3', '2026-10-20T10:00:00.000Z'), seen('quran:3:3', '2026-10-12T10:00:00.000Z'), seen('quran:9:9', '2026-10-12T10:00:00.000Z'), seen(null, '2026-10-12T10:00:00.000Z')];
    expect([...reservedLeaks(set, events)]).toEqual([['quran:3:3', '2026-10-12T10:00:00.000Z']]);
    expect(stillUnseen(set, events)).toEqual(['quran:2:2', 'quran:4:4']);
    expect(stillUnseen(set, [])).toEqual(set.exampleIds);
  });

  it('reserved ayahs are taken out of what practice may draw on', () => {
    const choices = [{ exampleId: 'quran:2:2', words: 3 }, { exampleId: 'quran:9:9', words: 4 }];
    expect(withoutReserved(choices, [set])).toEqual([{ exampleId: 'quran:9:9', words: 4 }]);
    expect(withoutReserved(choices, [])).toEqual(choices);
  });
});

describe('the gate has nothing behind it', () => {
  it('no screen, service or other rule of the app reads the concept module, and the app ships no concept data', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx|mjs)$/.test(name)) files.push(full);
      }
    };
    walk('src');
    walk('scripts');
    const users = files.filter((f) => !f.endsWith(join('domain', 'concepts.ts')) && /domain\/concepts|from '\.\/concepts'/.test(readFileSync(f, 'utf8')));
    expect(users).toEqual([]);
    expect(readdirSync('course').filter((f) => /concept|reserved/i.test(f))).toEqual([]);
  });
});
