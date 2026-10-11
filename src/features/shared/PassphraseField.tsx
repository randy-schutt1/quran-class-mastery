'use client';

import { useState } from 'react';
import { Button, Field, inputClass } from '@/components/ui';

/**
 * A field for the profile's passphrase. Hidden as it is typed, with a button
 * to look at it: a phrase of several words is easy to mistype blind on a
 * phone. The browser may offer to keep it in its passwords, which is the
 * easiest way to have it on every device.
 */
export function PassphraseField({ label, hint, error, value, onChange, fresh = false }: { label: string; hint?: string; error?: string | null; value: string; onChange: (value: string) => void; fresh?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <Field label={label} hint={hint} error={error}>
      {({ id, describedBy }) => (
        <div className="flex gap-2">
          <input
            id={id}
            aria-describedby={describedBy}
            className={inputClass}
            type={shown ? 'text' : 'password'}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            autoComplete={fresh ? 'new-password' : 'current-password'}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <Button aria-pressed={shown} aria-label={`${shown ? 'Hide' : 'Show'}: ${label}`} onClick={() => setShown((s) => !s)}>
            {shown ? 'Hide' : 'Show'}
          </Button>
        </div>
      )}
    </Field>
  );
}
