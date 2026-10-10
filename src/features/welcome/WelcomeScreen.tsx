'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Button, Field, inputClass, Notice, Panel, Segmented, Toggle } from '@/components/ui';
import type { ReadingComfort, Skill } from '@/domain/types';
import { useStudyData } from '@/features/data';
import { ImportPanel } from '@/features/shared/ImportPanel';
import { MinutesChooser } from '@/features/shared/MinutesChooser';
import { deviceTimeZone } from '@/lib/time';
import { completeOnboarding, DEFAULT_DAILY_MINUTES } from '@/services/bootstrap';
import { logError } from '@/services/logs';
import { describeStorageError } from '@/storage/db';

export function timeZoneOptions(current: string): string[] {
  let zones: string[] = [];
  try {
    zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    zones = [];
  }
  return [...new Set([current, deviceTimeZone(), 'America/New_York', 'UTC', ...zones])];
}

export function WelcomeScreen() {
  const router = useRouter();
  const { data } = useStudyData();
  const [comfort, setComfort] = useState<ReadingComfort>('slow');
  const [context, setContext] = useState(true);
  const [produce, setProduce] = useState(false);
  const [minutes, setMinutes] = useState(DEFAULT_DAILY_MINUTES);
  const [timezone, setTimezone] = useState(() => deviceTimeZone());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const zones = useMemo(() => timeZoneOptions(timezone), [timezone]);

  const finish = async (useChoices: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const skills: Skill[] = [...(context ? (['context'] as Skill[]) : []), ...(produce ? (['produce'] as Skill[]) : [])];
      await completeOnboarding(useChoices ? { readingComfort: comfort, skills, dailyMinutes: minutes, timezone } : null);
      router.replace('/');
    } catch (err) {
      void logError('onboarding', err);
      setError(describeStorageError(err));
      setBusy(false);
    }
  };

  return (
    <div>
      <h1 className="text-[1.9rem] font-bold">Set up your study</h1>
      <p className="mt-2 text-ink-soft">{data?.pack ? 'Four choices, then you can start.' : 'Four choices and your course file.'} Everything here can be changed later in Plan and Settings, and nothing leaves this device unless you later turn on sync.</p>

      <div className="mt-6 space-y-5">
        <Panel>
          <Segmented
            legend="How comfortable are you reading Arabic script?"
            value={comfort}
            onChange={setComfort}
            columns={1}
            options={[
              { value: 'new', label: 'New to it', hint: 'Larger Arabic, three new words at a time, and a recognition step before recall.' },
              { value: 'slow', label: 'I can read slowly', hint: 'Slightly larger Arabic, five new words at a time.' },
              { value: 'comfortable', label: 'I read comfortably', hint: 'Standard size, up to seven new words at a time.' },
            ]}
          />
        </Panel>

        <Panel>
          <h2 className="text-sm font-semibold">What to practise</h2>
          <p className="mt-1 text-sm text-ink-soft">Recalling the meaning of an Arabic word is always on. It is the core of every session.</p>
          <div className="mt-2 divide-y divide-line">
            <Toggle label="Recognise words inside ayahs" hint="After you can recall a word on its own, meet it in an ayah whose text has been checked." checked={context} onChange={setContext} />
            <Toggle label="Produce the Arabic from the meaning" hint="Optional and harder. You say or write the Arabic, then grade yourself." checked={produce} onChange={setProduce} />
          </div>
        </Panel>

        <Panel>
          <MinutesChooser value={minutes} onChange={setMinutes} />
          <p className="mt-2 text-sm text-ink-soft">Sessions are sized to this. Reviews come first; new words fill what is left.</p>
        </Panel>

        <Panel>
          <Field label="Your timezone" hint="Decides when a study day starts and ends.">
            {({ id, describedBy }) => (
              <select id={id} aria-describedby={describedBy} className={inputClass} value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                {zones.map((z) => (
                  <option key={z} value={z}>
                    {z.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </Panel>

        <Panel>
          <h2 className="text-sm font-semibold">Your course</h2>
          {data?.pack ? (
            <Notice tone="good" className="mt-2">
              Ready: {data.pack.title}. {data.vocab.length} words in {data.lessons.length} lessons. There is nothing to import.
            </Notice>
          ) : (
            <p className="mb-3 mt-1 text-sm text-ink-soft">Import the course pack now, or do it later from Today. The app has no built-in words: it studies only what you import.</p>
          )}
          {!data?.pack ? <ImportPanel installed={false} /> : null}
        </Panel>
      </div>

      {error ? (
        <Notice tone="error" className="mt-4" title="Your choices were not saved">
          {error}
        </Notice>
      ) : null}

      <div className="mt-6 flex flex-wrap gap-2">
        <Button variant="primary" busy={busy} onClick={() => void finish(true)}>
          Save and continue
        </Button>
        <Button variant="quiet" busy={busy} onClick={() => void finish(false)}>
          Skip and use the defaults
        </Button>
      </div>
      <p className="mt-2 text-sm text-ink-soft">Defaults: meaning recall plus context, {DEFAULT_DAILY_MINUTES} minutes every day, this device&rsquo;s timezone.</p>
    </div>
  );
}
