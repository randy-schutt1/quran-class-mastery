import type { EventRow } from './types';

// The order answers were given in, shared by the reports, the points and the
// games. Time alone is not enough: the words of one card carry one time, and so
// does every answer in a test run against a fixed clock.

/**
 * The card an answer was given on, read from its command id, which the session
 * screen makes from the session and the card: `session:i12` for the session's
 * thirteenth card, `session:i12r1` for that card coming back, with `#word`
 * added for the other words answered on the same card. Answers saved any other
 * way have no card to read, and are told apart by time alone.
 */
export function cardOf(e: Pick<EventRow, 'commandId'>): { index: number; returned: boolean } | null {
  const own = e.commandId.split('#')[0];
  const m = /^[a-z](\d+)(r\d+)?$/.exec(own.slice(own.lastIndexOf(':') + 1));
  return m ? { index: Number(m[1]), returned: !!m[2] } : null;
}

/** A card that came back in its session: recorded on the answer, or read from its card for answers saved before that was. */
export const isReturn = (e: EventRow): boolean => !!e.returned || !!cardOf(e)?.returned;

/**
 * Answers in the order they were given. Two answers can carry the same time
 * (the words of one card always do), so the card's place in its session breaks
 * the tie, and the id only after that.
 */
export function inOrder(events: EventRow[]): EventRow[] {
  const place = (e: EventRow) => cardOf(e)?.index ?? Number.MAX_SAFE_INTEGER;
  return [...events].sort((a, b) => a.happenedAt.localeCompare(b.happenedAt) || Number(isReturn(a)) - Number(isReturn(b)) || place(a) - place(b) || a.id.localeCompare(b.id));
}
