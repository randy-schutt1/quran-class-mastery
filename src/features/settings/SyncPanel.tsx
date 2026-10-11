'use client';

import { useState, useSyncExternalStore } from 'react';
import { Button, Dialog, Field, inputClass, Notice } from '@/components/ui';
import { useLive } from '@/lib/use-live';
import { CloudError } from '@/services/cloud';
import { logError } from '@/services/logs';
import { filesNow, subscribeFiles, type FilesState } from '@/services/private-files';
import { currentSyncCode, linkDevice, looksLikeSyncCode, SyncCodeRefusedError, syncNow, syncStatus, turnOffSync, turnOnSync, type SyncResult } from '@/services/sync';
import { describeStorageError } from '@/storage/db';

type Message = { tone: 'good' | 'error' | 'info' | 'warn'; text: string };

const PROBLEM: Record<string, string> = {
  offline: 'The database could not be reached. Your answers are saved on this device and will be sent when there is a connection.',
  'not-registered': 'The database no longer accepts this device’s sync code. Your answers are still saved on this device.',
  unavailable: 'The database is busy or not responding. Your answers are saved on this device; sync will try again.',
  rejected: 'The database refused the request. Your answers are saved on this device.',
};

function explain(err: unknown): string {
  if (err instanceof SyncCodeRefusedError) return 'Sync is already set up with a code from another device. Paste that code below instead.';
  if (err instanceof CloudError) return PROBLEM[err.problem];
  const text = (err as Error)?.message ?? '';
  return /sync code|not set up/i.test(text) ? text : describeStorageError(err);
}

function summary(r: SyncResult): string {
  const sent = r.pushed === 1 ? '1 answer sent' : `${r.pushed} answers sent`;
  const got = r.pulled === 1 ? '1 received' : `${r.pulled} received`;
  const waiting = r.pullDeferred ? ' Answers from your other devices will be fetched when the open study session is finished.' : '';
  const links = r.decisionsPushed + r.decisionsPulled > 0 ? ` Decisions about translation links: ${r.decisionsPushed} sent, ${r.decisionsPulled} received.` : '';
  return `Synced: ${sent}, ${got}.${links}${waiting}`;
}

/** Where the owner's own files stand on this device, in a line. */
function filesLine(f: FilesState): string {
  const pdfs = f.manifest?.pdfs.filter((p) => !p.onRequest).length ?? 0;
  const what = [f.manifest?.translation ? 'the verse translation' : null, pdfs > 0 ? `${pdfs} course ${pdfs === 1 ? 'PDF' : 'PDFs'}` : null].filter(Boolean).join(' and ');
  if (f.phase === 'working') return f.doing ? `Arriving: ${f.doing.name}, ${Math.min(100, Math.round((f.doing.received / Math.max(1, f.doing.total)) * 100))}%.` : 'Asking your private storage what it holds.';
  if (f.phase === 'ready') return what ? `On this device: ${what}.` : 'Your private storage holds nothing yet.';
  if (f.phase === 'empty') return 'Your private storage holds nothing yet. On the Mac that has the files: npm run files:upload.';
  if (f.phase === 'refused') return 'Your file storage does not accept this device’s sync code.';
  if (f.phase === 'offline' || f.phase === 'failed') return f.problems[0] ?? 'They could not be fetched. The app tries again the next time it is opened.';
  return 'Not asked yet.';
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Sync between the owner's devices with a one-time code. No account. */
export function SyncPanel() {
  const status = useLive(() => syncStatus(), []).data;
  const files = useSyncExternalStore(subscribeFiles, filesNow, filesNow);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [entered, setEntered] = useState('');
  const [shown, setShown] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [offOpen, setOffOpen] = useState(false);

  const guard = async (label: string, fn: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch (err) {
      if (!(err instanceof CloudError) && !(err instanceof SyncCodeRefusedError)) void logError(label, err);
      setMessage({ tone: err instanceof CloudError && err.problem === 'offline' ? 'warn' : 'error', text: explain(err) });
    } finally {
      setBusy(false);
    }
  };

  const turnOn = () =>
    guard('sync.on', async () => {
      const code = await turnOnSync();
      setShown(code);
      setMessage({ tone: 'good', text: 'Sync is on. Copy the code below and paste it into the app on your other device.' });
    });

  const connect = () =>
    guard('sync.link', async () => {
      const result = await linkDevice(entered);
      setEntered('');
      setMessage({ tone: 'good', text: `This device is linked. ${summary(result)}` });
    });

  const runNow = () =>
    guard('sync.now', async () => {
      setMessage({ tone: 'good', text: summary(await syncNow()) });
    });

  const reveal = () =>
    guard('sync.show', async () => {
      setCopied(false);
      setShown(shown ? null : await currentSyncCode());
    });

  const copy = () =>
    guard('sync.copy', async () => {
      if (!shown) return;
      await navigator.clipboard.writeText(shown);
      setCopied(true);
    });

  const turnOff = () =>
    guard('sync.off', async () => {
      await turnOffSync();
      setOffOpen(false);
      setShown(null);
      setMessage({ tone: 'info', text: 'Sync is off on this device. Nothing was deleted, here or in the cloud copy.' });
    });

  if (!status) return <p className="text-sm text-ink-soft">Checking sync…</p>;

  if (!status.available) {
    return (
      <p className="text-sm text-ink-soft">
        This copy of the app is not connected to a database, so progress stays on this device. Use a backup file to move it.
      </p>
    );
  }

  const failedSince = status.lastError && (!status.lastOkAt || status.lastError.at >= status.lastOkAt) ? status.lastError : null;

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">
        Keeps your answers, study plans and decisions about translation links the same on every device you link, and brings your verse translation and course PDFs from your private storage.
        There is no account: one device makes a sync code and you paste it into the others, once.
        Notes, favourites, settings, typed answers and PDFs you add to the library yourself stay on each device.
      </p>

      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      {status.on ? (
        <>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="font-semibold">Last confirmed by the database</dt>
              <dd className="text-ink-soft">{status.lastOkAt ? when(status.lastOkAt) : 'Not yet'}</dd>
            </div>
            <div>
              <dt className="font-semibold">Waiting to be sent</dt>
              <dd className="text-ink-soft">
                {status.pending === 0 ? (status.lastOkAt ? 'Nothing. Every answer on this device is in the cloud copy.' : 'Nothing yet') : `${status.pending} ${status.pending === 1 ? 'answer' : 'answers'}, saved on this device`}
                {status.pendingDecisions > 0 ? ` ${status.pendingDecisions} ${status.pendingDecisions === 1 ? 'decision' : 'decisions'} about translation links.` : ''}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="font-semibold">Your translation and course PDFs</dt>
              <dd className="text-ink-soft">
                <span role="status">{filesLine(files)}</span>
              </dd>
            </div>
          </dl>

          {failedSince && !message ? <Notice tone={failedSince.problem === 'offline' ? 'warn' : 'error'} title={`Last try, ${when(failedSince.at)}, did not finish`}>{PROBLEM[failedSince.problem]}</Notice> : null}

          <div className="flex flex-wrap gap-2">
            <Button variant="primary" busy={busy} onClick={() => void runNow()}>
              Sync now
            </Button>
            <Button disabled={busy} onClick={() => void reveal()} aria-expanded={!!shown}>
              {shown ? 'Hide sync code' : 'Show sync code'}
            </Button>
            <Button disabled={busy} onClick={() => setOffOpen(true)}>
              Turn off sync on this device
            </Button>
          </div>

          {shown ? (
            <div className="space-y-2">
              <Field label="Your sync code" hint="Paste this into Settings → Sync on your other device. Keep it private: anyone who has it can read and add to your study history and download your course files.">
                {({ id, describedBy }) => (
                  <input id={id} aria-describedby={describedBy} className={`${inputClass} font-mono text-sm`} readOnly value={shown} onFocus={(e) => e.currentTarget.select()} />
                )}
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <Button disabled={busy} onClick={() => void copy()}>
                  Copy code
                </Button>
                <span role="status" className="text-sm text-ink-soft">
                  {copied ? 'Copied.' : ''}
                </span>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div>
            <Button variant="primary" busy={busy} onClick={() => void turnOn()}>
              Turn on sync on this device
            </Button>
            <p className="mt-1.5 text-sm text-ink-soft">Use this on the first device. It makes your sync code.</p>
          </div>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void connect();
            }}
          >
            <Field label="Already have a sync code?" hint="On the device where sync is on: Settings → Sync → Show sync code.">
              {({ id, describedBy }) => (
                <input
                  id={id}
                  aria-describedby={describedBy}
                  className={`${inputClass} font-mono text-sm`}
                  value={entered}
                  onChange={(e) => setEntered(e.target.value)}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Paste the code here"
                />
              )}
            </Field>
            <Button type="submit" busy={busy} disabled={!looksLikeSyncCode(entered)}>
              Link this device
            </Button>
          </form>
        </>
      )}

      <Dialog
        open={offOpen}
        onClose={() => setOffOpen(false)}
        title="Turn off sync on this device?"
        footer={
          <>
            <Button onClick={() => setOffOpen(false)}>Keep sync on</Button>
            <Button variant="primary" busy={busy} onClick={() => void turnOff()}>
              Turn off sync
            </Button>
          </>
        }
      >
        <p className="text-sm">
          Your progress stays on this device and in the cloud copy; nothing is deleted. The verse translation and course PDFs already on this device stay too; nothing more is fetched. This device forgets the sync code, so copy it first if no other device has it. Without the code, sync cannot be turned on again here.
        </p>
        {status.pending > 0 ? <p className="mt-2 text-sm font-semibold">{status.pending} answers on this device have not been sent yet.</p> : null}
      </Dialog>
    </div>
  );
}
