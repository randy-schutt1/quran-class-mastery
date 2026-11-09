import { isVocabEligible } from './content';
import { itemShape } from './formats';
import { VERB_FORM_NAMES, type SessionItem, type VerbFormName, type VocabRow } from './types';
import { hashString, shuffled } from '@/lib/random';

// A verb's forms, as the Top 500 Words list gives them: the past tense, the imperfect tense, the imperative, the
// active participle and the verbal noun. A form is kept only where it was found as written in the Qur'an
// (scripts/extract-yaqeen.mjs), so some verbs have fewer than five. The names are the list's own; nothing here
// explains them.
//
// The card shows one form and asks which it is. It is chosen from options, so it never moves a schedule.

export const VERB_FORM_LABEL: Record<VerbFormName, string> = {
  past: 'Past tense',
  present: 'Imperfect tense',
  imperative: 'Imperative',
  activeParticiple: 'Active participle',
  verbalNoun: 'Verbal noun',
};

/** The forms of an entry that can be asked: found in the Qur'an, and no two written alike. */
export function verbFormsOf(v: VocabRow): { name: VerbFormName; arabic: string; place: string | null }[] {
  const out: { name: VerbFormName; arabic: string; place: string | null }[] = [];
  for (const name of VERB_FORM_NAMES) {
    const f = v.forms?.[name];
    if (!f) continue;
    // Two forms written the same way could not be told apart by their shape alone: neither is asked.
    const twin = out.findIndex((o) => o.arabic.normalize('NFC') === f.arabic.normalize('NFC'));
    if (twin >= 0) {
      out.splice(twin, 1);
      continue;
    }
    out.push({ name, arabic: f.arabic, place: f.place });
  }
  return out;
}

/** At least three forms to choose among, or the card is not worth asking. */
export const hasVerbForms = (v: VocabRow): boolean => isVocabEligible(v) && verbFormsOf(v).length >= 3;

/** One card: a form of the verb, and the names of the forms it has to choose from. */
export function verbFormItem(v: VocabRow, seed: string, reason: SessionItem['reason'] = 'quiz'): SessionItem | null {
  const forms = verbFormsOf(v);
  if (forms.length < 3) return null;
  const asked = forms[hashString(`${seed}:vf:${v.id}`) % forms.length];
  return {
    key: '',
    ...itemShape(v.id, 'verb-form'),
    reason,
    state: 'pending',
    verbForm: asked.name,
    options: shuffled(
      forms.map((f) => f.name),
      `${seed}:vfo:${v.id}`,
    ),
  };
}
