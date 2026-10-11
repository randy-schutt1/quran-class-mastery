'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Button, Dialog, inputClass, Notice, Segmented, Toggle } from '@/components/ui';
import { useLive } from '@/lib/use-live';
import { formatDateShort, studyDateOf } from '@/lib/time';
import { downloadText, exportBackup, inspectBackup, listSnapshots, rebuildProjections, resetData, restoreBackup, restoreSnapshot, type BackupInspection, type RestoreMode } from '@/services/backup';
import { bootApp } from '@/services/bootstrap';
import { logError } from '@/services/logs';
import { forgetPrivateFiles } from '@/services/private-files';
import { syncStatus } from '@/services/sync';
import { describeStorageError, getDb } from '@/storage/db';

const CONTENT_ACTION: Record<string, string> = {
  'restored-from-backup': 'The course is inside this backup and will be restored with it.',
  'matches-installed': 'Progress only. It matches the course installed on this device.',
  'reimport-needed': 'Progress only. No course is installed here: import the course pack afterwards.',
  'different-pack': 'Progress only, made with a different course version than the one installed here.',
};

/** Backup, validated restore, snapshots and reset. */
export function DataPanel({ tz }: { tz: string }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [withCourse, setWithCourse] = useState(false);
  const [withLibrary, setWithLibrary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'good' | 'error' | 'info'; text: string } | null>(null);
  const [inspection, setInspection] = useState<BackupInspection | null>(null);
  const [inspectedName, setInspectedName] = useState('');
  const [mode, setMode] = useState<RestoreMode>('replace');
  const [resetOpen, setResetOpen] = useState(false);
  const [resetText, setResetText] = useState('');
  const [resetCourse, setResetCourse] = useState(false);
  const [resetLibrary, setResetLibrary] = useState(false);
  const profile = useLive(() => syncStatus(), []).data;
  const meta = useLive(async () => ({ last: (await getDb().meta.get('lastBackupAt'))?.value as string | undefined, events: await getDb().events.count(), snapshots: await listSnapshots() }), []).data;

  const guard = async (label: string, fn: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch (err) {
      void logError(label, err);
      setMessage({ tone: 'error', text: `${describeStorageError(err)} Your existing data was not changed.` });
    } finally {
      setBusy(false);
    }
  };

  const doExport = () =>
    guard('backup.export', async () => {
      const b = await exportBackup({ content: withCourse, library: withLibrary });
      downloadText(b.fileName, b.text);
      setMessage({ tone: 'good', text: `Backup created: ${b.fileName} (${b.envelope.data.events.length} attempts${withCourse ? ', course included' : ''}${withLibrary ? ', library included' : ''}). Keep it somewhere other than this device.` });
    });

  const pick = (file: File) =>
    guard('backup.inspect', async () => {
      setInspection(null);
      setInspectedName(file.name);
      setInspection(await inspectBackup(await file.text()));
      if (fileRef.current) fileRef.current.value = '';
    });

  const doRestore = () =>
    guard('backup.restore', async () => {
      if (!inspection) return;
      const r = await restoreBackup(inspection, mode);
      setInspection(null);
      setMessage({ tone: 'good', text: `Restored. ${r.events} attempts are now on this device. The data from before the restore was kept as a snapshot below.` });
    });

  const doReset = () =>
    guard('data.reset', async () => {
      await resetData({ progress: true, content: resetCourse, library: resetLibrary });
      await forgetPrivateFiles();
      setResetOpen(false);
      setResetText('');
      // Recreate the empty profile (and the built-in course, if it was removed) so the app returns to setup.
      await bootApp();
      router.replace('/welcome/');
    });

  return (
    <div>
      {profile?.on ? (
        <p className="text-sm text-ink-soft">
          Your answers, study plans, settings and notes are kept in your profile as well as in this browser, so nothing here needs backing up to be safe. A backup file is a copy you hold yourself. It also carries what the profile does not: answers as you typed them, corrections made in Owner tools and, if you choose, the PDFs in your library.{' '}
          {meta?.last ? `Last backup: ${formatDateShort(studyDateOf(meta.last, tz))}.` : ''}
        </p>
      ) : (
        <p className="text-sm text-ink-soft">
          Everything is stored in this browser only. Clearing site data, switching browser or losing the device would lose it, so keep a backup{profile?.available ? ', or open your profile above' : ''}.{' '}
          {meta ? (meta.last ? `Last backup: ${formatDateShort(studyDateOf(meta.last, tz))}.` : meta.events > 0 ? 'No backup has been made yet.' : '') : ''}
        </p>
      )}

      <h3 className="mt-4 font-semibold">Back up</h3>
      <div className="divide-y divide-line">
        <Toggle label="Include the course" hint="Makes the file enough to set up a new device on its own. The file then contains your private course text." checked={withCourse} onChange={setWithCourse} />
        <Toggle label="Include library PDFs" hint="Can make the file very large. Without this, add the PDFs again on the new device." checked={withLibrary} onChange={setWithLibrary} />
      </div>
      <Button className="mt-2" variant="primary" busy={busy} onClick={() => void doExport()}>
        Download backup
      </Button>
      <p className="mt-1 text-sm text-ink-soft">Always includes your plan, settings, every attempt, schedules, notes and milestones.</p>

      <h3 className="mt-6 font-semibold">Restore</h3>
      <p className="text-sm text-ink-soft">The file is checked first and nothing changes until you confirm. Your current data is snapshotted before any restore.</p>
      <input ref={fileRef} id="backup-file" type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(f); }} />
      <Button className="mt-2" busy={busy} onClick={() => fileRef.current?.click()}>
        Choose a backup file
      </Button>

      {inspection && !inspection.ok ? (
        <Notice tone="error" className="mt-3" title={`“${inspectedName}” cannot be restored`}>
          <ul className="list-disc pl-4">
            {inspection.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
          <p className="mt-1">Your current data was not changed.</p>
        </Notice>
      ) : null}

      {inspection?.ok && inspection.counts ? (
        <div className="mt-3 rounded-[var(--radius-control)] border border-line p-4" aria-live="polite">
          <h4 className="font-semibold">Checked: {inspectedName}</h4>
          <p className="text-sm text-ink-soft">Made {inspection.createdAt ? formatDateShort(studyDateOf(inspection.createdAt, tz)) : ''}. Checksum and structure are valid.</p>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
            {[
              ['Attempts', inspection.counts.events],
              ['Schedules', inspection.counts.schedules],
              ['Study days', inspection.counts.studyDays],
              ['Sessions', inspection.counts.sessions],
              ['Notes', inspection.counts.notes],
              ['Course words', inspection.counts.courseWords],
              ['Library files', inspection.counts.libraryFiles],
            ].map(([k, v]) => (
              <div key={k as string}>
                <dt className="text-ink-soft">{k}</dt>
                <dd className="font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          {inspection.contentAction ? <p className="mt-2 text-sm">{CONTENT_ACTION[inspection.contentAction]}</p> : null}
          {inspection.warnings.length > 0 ? (
            <ul className="mt-2 list-disc pl-5 text-sm">
              {inspection.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3">
            <Segmented
              legend="How to apply it"
              value={mode}
              onChange={setMode}
              columns={1}
              options={[
                { value: 'replace', label: 'Replace what is on this device', hint: `This device’s ${meta?.events ?? 0} attempts are replaced by the backup’s ${inspection.counts.events}.` },
                { value: 'merge', label: 'Merge with what is on this device', hint: 'Attempts from both are kept once each, then schedules and day totals are rebuilt from the combined history.' },
              ]}
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" busy={busy} onClick={() => void doRestore()}>
              {mode === 'replace' ? 'Replace and restore' : 'Merge'}
            </Button>
            <Button onClick={() => setInspection(null)}>Cancel</Button>
          </div>
        </div>
      ) : null}

      {message ? (
        <Notice tone={message.tone} className="mt-3">
          {message.text}
        </Notice>
      ) : null}

      <h3 className="mt-6 font-semibold">Snapshots on this device</h3>
      <p className="text-sm text-ink-soft">Taken automatically before a restore or reset. Up to three are kept. They live in this same browser, so they are not a substitute for a backup file.</p>
      {(meta?.snapshots ?? []).length === 0 ? (
        <p className="mt-1 text-sm">None yet.</p>
      ) : (
        <ul className="mt-1 divide-y divide-line text-sm">
          {meta?.snapshots.map((snap) => (
            <li key={snap.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                {formatDateShort(studyDateOf(snap.createdAt, tz))}: {snap.reason} ({snap.events} attempts)
              </span>
              <Button busy={busy} onClick={() => void guard('snapshot.restore', async () => { await restoreSnapshot(snap.id); setMessage({ tone: 'good', text: 'Snapshot restored. What was here a moment ago was snapshotted in turn.' }); })}>
                Restore this
              </Button>
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-6 font-semibold">Repair</h3>
      <p className="text-sm text-ink-soft">Schedules and day totals are derived from your attempts. If they ever look wrong, rebuild them from the attempt history. Attempts themselves are never changed.</p>
      <Button className="mt-2" busy={busy} onClick={() => void guard('projections.rebuild', async () => { const r = await rebuildProjections(); setMessage({ tone: 'good', text: `Rebuilt ${r.schedules} schedules and ${r.days} study days from your attempts. ${r.changedSchedules === 0 ? 'Nothing differed from what was stored.' : `${r.changedSchedules} schedules changed.`}` }); })}>
        Rebuild from attempt history
      </Button>

      <h3 className="mt-6 font-semibold text-danger">Reset</h3>
      <p className="text-sm text-ink-soft">Erases your progress, plan and settings on this device and returns to setup.</p>
      <Button className="mt-2" variant="danger" onClick={() => setResetOpen(true)}>
        Reset this device
      </Button>

      <Dialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Reset this device?"
        footer={
          <>
            <Button onClick={() => setResetOpen(false)}>Cancel</Button>
            <Button variant="danger" busy={busy} disabled={resetText.trim() !== 'RESET'} onClick={() => void doReset()}>
              Erase and reset
            </Button>
          </>
        }
      >
        <p>
          This erases {meta?.events ?? 0} attempts, every schedule, your notes, plan and settings. A snapshot of your progress is taken first and can be restored from Settings after you set up again, as long as this browser&rsquo;s data is not cleared.
        </p>
        <div className="mt-2 divide-y divide-line">
          <Toggle label="Also remove the course" hint="A built-in course is installed again straight away, without your corrections and review decisions. An imported one must be imported again." checked={resetCourse} onChange={setResetCourse} />
          <Toggle label="Also remove library PDFs" checked={resetLibrary} onChange={setResetLibrary} />
        </div>
        <label htmlFor="reset-confirm" className="mt-3 block text-sm font-semibold">
          Type RESET to confirm
        </label>
        <input id="reset-confirm" className={`${inputClass} mt-1`} value={resetText} onChange={(e) => setResetText(e.target.value)} autoComplete="off" autoCapitalize="characters" />
      </Dialog>
    </div>
  );
}
