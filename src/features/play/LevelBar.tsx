'use client';

import { Bar } from '@/components/ui';
import { levelOf } from '@/domain/xp';

/** The learner's level from one total of points, with the way to the next. Points reward effort, never mastery. */
export function LevelBar({ total, className = '', compact = false }: { total: number; className?: string; compact?: boolean }) {
  const l = levelOf(total);
  return (
    <div className={className}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className={compact ? 'font-semibold' : 'text-lg font-bold'}>Level {l.level}</p>
        <p className="text-sm tabular-nums text-ink-soft">
          {total.toLocaleString()} points; {l.toNext.toLocaleString()} to level {l.level + 1}
        </p>
      </div>
      <div className="mt-1.5">
        <Bar value={l.into} max={l.to - l.from} label={`Level ${l.level}: ${l.into} of ${l.to - l.from} points toward level ${l.level + 1}`} tone="gold" />
      </div>
    </div>
  );
}
