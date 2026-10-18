// What this page is showing that background work must not change under: a
// study session or a game round. Kept in memory for this page only; another
// tab's session is known by its heartbeat instead.

export type OnScreen = 'session' | 'game';

const showing = new Set<OnScreen>();

export function markOnScreen(what: OnScreen, on: boolean): void {
  if (on) showing.add(what);
  else showing.delete(what);
}

export function somethingOnScreen(): boolean {
  return showing.size > 0;
}
