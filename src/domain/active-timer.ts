// Active-time accounting for one task. Works from timestamps handed in by the
// caller rather than background ticks, so a hidden or sleeping tab cannot
// inflate study time. Time counts only while the page is visible and the
// learner has interacted within the idle window.

export class ActiveTimer {
  private total = 0;
  private segmentStart: number | null = null;
  private lastInteraction = 0;
  readonly startedAt: number;

  constructor(
    now: number,
    private readonly idleMs: number,
    visible = true,
  ) {
    this.startedAt = now;
    this.lastInteraction = now;
    if (visible) this.segmentStart = now;
  }

  private close(now: number): void {
    if (this.segmentStart === null) return;
    // Credit stops one idle window after the last interaction.
    const end = Math.min(now, this.lastInteraction + this.idleMs);
    if (end > this.segmentStart) this.total += end - this.segmentStart;
    this.segmentStart = null;
  }

  interaction(now: number): void {
    if (this.segmentStart !== null && now - this.lastInteraction > this.idleMs) {
      this.close(now);
      this.segmentStart = now;
    }
    this.lastInteraction = now;
  }

  hidden(now: number): void {
    this.close(now);
  }

  visible(now: number): void {
    if (this.segmentStart === null) {
      this.segmentStart = now;
      this.lastInteraction = now;
    }
  }

  /** True when the idle window has elapsed without interaction. */
  isIdle(now: number): boolean {
    return this.segmentStart !== null && now - this.lastInteraction > this.idleMs;
  }

  /** Total active milliseconds up to `now`. Safe to call repeatedly. */
  elapsed(now: number): number {
    if (this.segmentStart === null) return this.total;
    const end = Math.min(now, this.lastInteraction + this.idleMs);
    return this.total + Math.max(0, end - this.segmentStart);
  }
}
