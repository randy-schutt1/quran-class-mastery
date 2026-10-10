'use client';

import { useId, useState } from 'react';
import { inputClass } from '@/components/ui';
import { DAILY_MINUTE_CHOICES } from '@/domain/types';

/** Daily time budget: 5 / 10 / 15 / 20 / 30 or any custom value from 1 to 120. */
export function MinutesChooser({ value, onChange }: { value: number; onChange: (minutes: number) => void }) {
  const name = useId();
  const customId = useId();
  const isPreset = (DAILY_MINUTE_CHOICES as readonly number[]).includes(value);
  const [custom, setCustom] = useState(!isPreset);
  const [text, setText] = useState(isPreset ? '' : String(value));
  const invalid = custom && (text.trim() === '' || !/^\d+$/.test(text.trim()) || Number(text) < 1 || Number(text) > 120);
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-semibold">Minutes per study day</legend>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {DAILY_MINUTE_CHOICES.map((m) => {
          const checked = !custom && value === m;
          return (
            <label key={m} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--focus)] ${checked ? 'border-emerald bg-emerald-wash font-semibold' : 'border-line bg-surface hover:border-ink-soft'}`}>
              <input type="radio" name={name} className="sr-only" checked={checked} onChange={() => { setCustom(false); onChange(m); }} />
              {m} min
            </label>
          );
        })}
        <label className={`flex min-h-11 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--focus)] ${custom ? 'border-emerald bg-emerald-wash font-semibold' : 'border-line bg-surface hover:border-ink-soft'}`}>
          <input type="radio" name={name} className="sr-only" checked={custom} onChange={() => { setCustom(true); if (!text) setText(String(value)); }} />
          Custom
        </label>
      </div>
      {custom ? (
        <div className="mt-2">
          <label htmlFor={customId} className="block text-sm font-medium">
            Custom minutes (1 to 120)
          </label>
          <input
            id={customId}
            inputMode="numeric"
            pattern="[0-9]*"
            className={`${inputClass} mt-1 max-w-32`}
            value={text}
            aria-invalid={invalid}
            onChange={(e) => {
              const t = e.target.value;
              setText(t);
              const n = Number(t);
              if (/^\d+$/.test(t.trim()) && n >= 1 && n <= 120) onChange(n);
            }}
          />
          {invalid ? (
            <p role="alert" className="mt-1 text-sm font-medium text-danger">
              Enter a whole number from 1 to 120.
            </p>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}
