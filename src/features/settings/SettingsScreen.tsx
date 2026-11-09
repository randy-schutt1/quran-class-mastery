'use client';

import { useMemo, useState } from 'react';
import { WordArabic } from '@/components/arabic';
import { Field, inputClass, LinkButton, Loading, Notice, PageTitle, Panel, Segmented, Toggle } from '@/components/ui';
import { isVocabEligible } from '@/domain/content';
import { ALGORITHM } from '@/domain/scheduler';
import type { ProfileRow, SettingsRow, Skill } from '@/domain/types';
import { APP_VERSION } from '@/services/backup';
import { logError } from '@/services/logs';
import { saveProfile, saveSettings } from '@/services/plans';
import { describeStorageError } from '@/storage/db';
import { useStudyData } from '../data';
import { timeZoneOptions } from '../welcome/WelcomeScreen';
import { QuranCredit } from '../ayahs/QuranAyahs';
import { DataPanel } from './DataPanel';
import { ProfilePanel } from './ProfilePanel';

export function SettingsScreen() {
  const { data } = useStudyData();
  const [error, setError] = useState<string | null>(null);
  const zones = useMemo(() => timeZoneOptions(data?.profile.timezone ?? 'UTC'), [data?.profile.timezone]);
  if (!data) return <Loading />;
  const st = data.settings;
  const sample = data.vocab.find(isVocabEligible);

  const set = (patch: Partial<SettingsRow>) => {
    setError(null);
    saveSettings(patch).catch((err) => {
      void logError('settings.save', err);
      setError(describeStorageError(err));
    });
  };
  const setProfile = (patch: Partial<Pick<ProfileRow, 'timezone' | 'readingComfort' | 'enabledSkills'>>) => {
    setError(null);
    saveProfile(patch).catch((err) => {
      void logError('profile.save', err);
      setError((err as Error).message);
    });
  };
  const toggleSkill = (skill: Skill, on: boolean) => setProfile({ enabledSkills: on ? [...data.profile.enabledSkills, skill] : data.profile.enabledSkills.filter((x) => x !== skill) });

  return (
    <div>
      <PageTitle title="Settings" lead="Changes are saved as you make them." />
      {error ? (
        <Notice tone="error" className="mb-4" title="That change was not saved">
          {error}
        </Notice>
      ) : null}

      <div className="space-y-4">
        <Panel aria-labelledby="s-display">
          <h2 id="s-display" className="mb-3 text-lg font-semibold">Display</h2>
          <Segmented legend="Theme" value={st.theme} onChange={(theme) => set({ theme })} options={[{ value: 'system', label: 'Match device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
          <div className="mt-4">
            <Field label={`Arabic size: ${Math.round(st.arabicScale * 100)}%`}>
              {({ id }) => <input id={id} type="range" min={0.8} max={1.8} step={0.05} value={st.arabicScale} onChange={(e) => set({ arabicScale: Number(e.target.value) })} className="h-11 w-full accent-[var(--emerald)]" />}
            </Field>
            {sample ? (
              <div className="mt-1 rounded-[var(--radius-control)] bg-surface-2 py-2 text-center" aria-label="Sample at the chosen size">
                <WordArabic text={sample.arabic} size="word" hideMarks={st.diacritics === 'hide-on-prompts'} />
              </div>
            ) : (
              <p className="text-sm text-ink-soft">A sample appears here once a course is installed.</p>
            )}
          </div>
          <div className="mt-4">
            <Segmented
              legend="Vowel marks on word prompts"
              value={st.diacritics}
              onChange={(diacritics) => set({ diacritics })}
              columns={1}
              options={[
                { value: 'full', label: 'Show all marks', hint: 'Words appear exactly as stored.' },
                { value: 'hide-on-prompts', label: 'Hide marks until the answer', hint: 'Harder practice. Applies to course words on prompts only; the full spelling returns with the answer.' },
              ]}
            />
            <p className="mt-1 text-sm text-ink-soft">Ayah text is never altered by this or any setting.</p>
          </div>
          <div className="mt-2 divide-y divide-line">
            <Toggle label="Show transliteration with answers" hint="The one you type on a word’s page, or else the one the Top 500 Words or Top 500 Phrases list prints. The workbook gives none and the app generates none." checked={st.showTransliteration} onChange={(showTransliteration) => set({ showTransliteration })} />
            <Toggle label="Celebrations and motion" hint="Milestone notices and small transitions. Off removes both. Your records are identical either way." checked={st.celebrations} onChange={(celebrations) => set({ celebrations })} />
            <Toggle label="Show points" hint="Points and levels reward effort, from study and the games, and never affect mastery or scheduling. Off, a game still shows its round score." checked={st.showXp} onChange={(showXp) => set({ showXp })} />
          </div>
        </Panel>

        <Panel aria-labelledby="s-study">
          <h2 id="s-study" className="mb-1 text-lg font-semibold">Study</h2>
          <div className="divide-y divide-line">
            <Toggle label="Recognise words inside ayahs" hint="Adds a scheduled context card for words you have recalled after a gap, where a link you have confirmed exists. Finding words in ayahs is part of every Path step either way." checked={data.profile.enabledSkills.includes('context')} onChange={(on) => toggleSkill('context', on)} />
            <Toggle label="Produce the Arabic from the meaning" hint="Adds a harder, self-graded card for words you have recalled after a gap." checked={data.profile.enabledSkills.includes('produce')} onChange={(on) => toggleSkill('produce', on)} />
            <Toggle label="Offer hints" hint="An answer given after a hint is saved as assisted and never as unaided recall. Exams never show hints." checked={st.hintsEnabled} onChange={(hintsEnabled) => set({ hintsEnabled })} />
          </div>
          <p className="py-2 text-sm text-ink-soft">Recalling the meaning of an Arabic word is always on.</p>
          <div className="mt-1 grid gap-4 border-t border-line pt-3 sm:grid-cols-2">
            <Segmented
              legend="How you give a meaning"
              value={st.recallInput}
              onChange={(recallInput) => set({ recallInput })}
              columns={1}
              options={[
                { value: 'typed', label: 'Type it', hint: 'The app checks your answer. You can still correct the check.' },
                { value: 'self', label: 'Turn the card and grade yourself', hint: 'No typing. Step checks are always typed.' },
              ]}
            />
            <Segmented
              legend="How you give the Arabic"
              value={st.arabicInput}
              onChange={(arabicInput) => set({ arabicInput })}
              columns={1}
              options={[
                { value: 'select', label: 'Choose it', hint: 'Pick the word from several.' },
                { value: 'tiles', label: 'Choose it, then build it from letters', hint: 'Adds a card that spells the word from letter tiles. No keyboard and no vowel marks needed.' },
                { value: 'keyboard', label: 'Choose it, then type it', hint: 'Adds a typed card. Needs an Arabic keyboard. Letters are checked; vowel marks are never required.' },
              ]}
            />
            <Segmented
              legend="Practice in each Path step"
              value={st.pathDepth}
              onChange={(pathDepth) => set({ pathDepth })}
              columns={1}
              options={[
                { value: 'thorough', label: 'Thorough', hint: 'Each word recalled twice before the check, and a longer mixed stage.' },
                { value: 'standard', label: 'Standard', hint: 'Each word recalled once, and a shorter mixed stage.' },
              ]}
            />
            <Field label="Words waiting for a later-day recall" hint="A new Path step waits while this many words have been introduced but not yet recalled on a later day.">
              {({ id, describedBy }) => (
                <select id={id} aria-describedby={describedBy} className={inputClass} value={st.maxUnconfirmed} onChange={(e) => set({ maxUnconfirmed: Number(e.target.value) })}>
                  {[10, 15, 20, 30, 50].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Pass mark for checks" hint="The share of a step check or a lesson check that must be right. A step check also needs every word of the step typed correctly, whatever this is set to.">
              {({ id, describedBy }) => (
                <select id={id} aria-describedby={describedBy} className={inputClass} value={st.checkPassPct} onChange={(e) => set({ checkPassPct: Number(e.target.value) })}>
                  {[70, 80, 90].map((n) => (
                    <option key={n} value={n}>{n}%</option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            <Segmented legend="Reading comfort" value={data.profile.readingComfort} onChange={(readingComfort) => setProfile({ readingComfort })} columns={1} options={[{ value: 'new', label: 'New to the script', hint: 'Adds a multiple-choice step before first recall.' }, { value: 'slow', label: 'Read slowly' }, { value: 'comfortable', label: 'Read comfortably' }]} />
            <div className="space-y-4">
              <Field label="New words per Path step" hint="How many words a Path step introduces: three, four or five. A step never holds more than five, and fewer when its words are easily confused. Six or seven changes only a lesson’s own review session, where new words are still read as a batch.">
                {({ id, describedBy }) => (
                  <select id={id} aria-describedby={describedBy} className={inputClass} value={st.batchSize} onChange={(e) => set({ batchSize: Number(e.target.value) })}>
                    {[3, 4, 5, 6, 7].map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Pause the clock after" hint="Study time stops counting after this long without a tap or key.">
                {({ id, describedBy }) => (
                  <select id={id} aria-describedby={describedBy} className={inputClass} value={st.idleSeconds} onChange={(e) => set({ idleSeconds: Number(e.target.value) })}>
                    {[30, 60, 90, 120, 300].map((n) => (
                      <option key={n} value={n}>{n < 120 ? `${n} seconds` : `${n / 60} minutes`}</option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
          </div>
        </Panel>

        <Panel aria-labelledby="s-schedule">
          <h2 id="s-schedule" className="mb-1 text-lg font-semibold">Scheduling</h2>
          <p className="text-sm text-ink-soft">Reviews are scheduled by {ALGORITHM} with its standard starting parameters. It has not been fitted to your history; that needs far more data than a new learner has.</p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <Field label="Target recall at review time" hint="Higher means more frequent reviews. 90% is a common starting point, not a promise of results.">
              {({ id, describedBy }) => (
                <select id={id} aria-describedby={describedBy} className={inputClass} value={st.retentionTarget} onChange={(e) => set({ retentionTarget: Number(e.target.value) })}>
                  {[0.8, 0.85, 0.9, 0.92, 0.95].map((n) => (
                    <option key={n} value={n}>{Math.round(n * 100)}%</option>
                  ))}
                </select>
              )}
            </Field>
            <div />
            <Field label="Retention milestone: separate days" hint="Unaided recalls needed on different study days.">
              {({ id, describedBy }) => (
                <select id={id} aria-describedby={describedBy} className={inputClass} value={st.masteryMinDays} onChange={(e) => set({ masteryMinDays: Number(e.target.value) })}>
                  {[2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>{n} days</option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Retention milestone: latest gap" hint="Days between the latest unaided recall and the attempt before it.">
              {({ id, describedBy }) => (
                <select id={id} aria-describedby={describedBy} className={inputClass} value={st.masteryMinGapDays} onChange={(e) => set({ masteryMinGapDays: Number(e.target.value) })}>
                  {[3, 7, 14, 21, 30].map((n) => (
                    <option key={n} value={n}>{n} days</option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <p className="mt-2 text-sm text-ink-soft">The milestone rule is this app&rsquo;s policy, not a law of memory. A new retention target applies to reviews from now on. Milestone changes apply from each word&rsquo;s next attempt; use &ldquo;Rebuild from attempt history&rdquo; below to apply them to past attempts.</p>
        </Panel>

        <Panel aria-labelledby="s-time">
          <h2 id="s-time" className="mb-3 text-lg font-semibold">Time and reminders</h2>
          <Field label="Timezone" hint="Decides which study day an answer belongs to. Past answers keep the day they were recorded on.">
            {({ id, describedBy }) => (
              <select id={id} aria-describedby={describedBy} className={inputClass} value={data.profile.timezone} onChange={(e) => setProfile({ timezone: e.target.value })}>
                {zones.map((z) => (
                  <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>
                ))}
              </select>
            )}
          </Field>
          <p className="mt-3 text-sm">
            Daily minutes, study days, preferred time and the calendar reminder file are in the study plan{data.plan.preferredTime ? ` (preferred time ${data.plan.preferredTime})` : ''}.
          </p>
          <LinkButton href="/plan/" className="mt-2">Open study plan</LinkButton>
        </Panel>

        <Panel aria-labelledby="s-audio">
          <h2 id="s-audio" className="mb-1 text-lg font-semibold">Audio</h2>
          <Toggle label="Play word audio" hint="Unavailable: the imported course contains no audio, and the app does not synthesise recitation. This will become usable when a course pack with licensed audio is imported." checked={false} disabled onChange={() => undefined} />
        </Panel>

        <Panel aria-labelledby="s-install">
          <h2 id="s-install" className="mb-1 text-lg font-semibold">Install, updates and connection</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>The app is loaded from the server each time it is opened, so it is always the published version. It needs a connection to open, and nothing of the app is kept on the device.</li>
            <li>If it has been left open, it checks for a newer version when you come back to it and loads it by itself, once. It never does this while a session is on screen.</li>
            <li>If the connection drops while the app is open, study carries on and saves on this device. Some screens you have not opened yet may not load until it is back.</li>
            <li>On this Mac the app runs at a localhost address.</li>
            <li>An iPhone cannot reach this Mac&rsquo;s localhost. To install on a phone the app must first be served from a secure (https) address you approve; then open it in Safari, tap Share, then Add to Home Screen.</li>
            <li>Each browser and device has its own separate storage, and on an iPhone the Home Screen copy and Safari are two of them. Open your profile in each (below) and they show the same progress.</li>
            <li>Installing has not been tested on a physical iPhone from this build.</li>
          </ul>
        </Panel>

        <Panel aria-labelledby="s-profile" id="profile">
          <h2 id="s-profile" className="mb-1 text-lg font-semibold">Your profile</h2>
          <ProfilePanel />
        </Panel>

        <Panel aria-labelledby="data-heading" id="data">
          <h2 id="data-heading" className="mb-1 text-lg font-semibold">Your data</h2>
          <DataPanel tz={data.profile.timezone} />
        </Panel>

        <Panel aria-labelledby="s-about">
          <h2 id="s-about" className="mb-1 text-lg font-semibold">About</h2>
          <p className="text-sm">
            Quran Class Mastery {APP_VERSION}. No account and no analytics. What you study stays on this device unless you open your profile above; then your answers, study plans, settings and notes are kept in your own database, and nowhere else. Access is whoever can use this browser on this device.
          </p>
          {data.quran ? <QuranCredit className="mt-2" /> : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <LinkButton href="/admin/">Owner tools</LinkButton>
            <LinkButton href="/health/">Health page</LinkButton>
          </div>
        </Panel>
      </div>
    </div>
  );
}
