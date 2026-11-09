'use client';

import { useState, useSyncExternalStore } from 'react';
import { Button, Dialog, Field, inputClass, Notice } from '@/components/ui';
import { PassphraseField } from '@/features/shared/PassphraseField';
import { explainProfileError as explain, isExpectedProfileError, PASSPHRASES_NOT_THERE_YET as NOT_UPDATED, PROFILE_PROBLEM as PROBLEM } from '@/features/shared/profileMessages';
import { passphraseProblem } from '@/lib/passphrase';
import { useLive } from '@/lib/use-live';
import { CloudError } from '@/services/cloud';
import { logError } from '@/services/logs';
import { filesNow, subscribeFiles, type FilesState } from '@/services/private-files';
import { currentSyncCode, linkDevice, looksLikeSyncCode, openProfile, setPassphrase, startProfile, SyncCodeRefusedError, syncNow, syncStatus, turnOffSync, type SyncResult } from '@/services/sync';

type Message = { tone: 'good' | 'error' | 'info' | 'warn'; text: string };

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function summary(r: SyncResult): string {
  const waiting = r.pullDeferred ? ' What your other devices did will be fetched when you are not in the middle of a session or a game.' : '';
  const links = r.decisionsPushed + r.decisionsPulled > 0 ? ` Decisions about translation links: ${r.decisionsPushed} sent, ${r.decisionsPulled} received.` : '';
  const docs = r.docsPushed + r.docsPulled > 0 ? ` Settings and notes: ${r.docsPushed} sent, ${r.docsPulled} changed here.` : '';
  return `Synced: ${count(r.pushed, 'answer', 'answers')} sent, ${r.pulled} received.${docs}${links}${waiting}`;
}

/** Where the owner's own files stand on this device, in a line. */
function filesLine(f: FilesState): string {
  const pdfs = f.manifest?.pdfs.filter((p) => !p.onRequest).length ?? 0;
  const what = [f.manifest?.translation ? 'the verse translation' : null, pdfs > 0 ? `${pdfs} course ${pdfs === 1 ? 'PDF' : 'PDFs'}` : null].filter(Boolean).join(' and ');
  if (f.phase === 'working') return f.doing ? `Arriving: ${f.doing.name}, ${Math.min(100, Math.round((f.doing.received / Math.max(1, f.doing.total)) * 100))}%.` : 'Asking your private storage what it holds.';
  if (f.phase === 'ready') return what ? `On this device: ${what}.` : 'Your private storage holds nothing yet.';
  if (f.phase === 'empty') return 'Your private storage holds nothing yet. On the Mac that has the files: npm run files:upload.';
  if (f.phase === 'refused') return 'Your file storage no longer opens for this device.';
  if (f.phase === 'offline' || f.phase === 'failed') return f.problems[0] ?? 'They could not be fetched. The app tries again the next time it is opened.';
  return 'Not asked yet.';
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Two fields for a passphrase that is being chosen, and why it is not accepted yet. */
function NewPassphrase({ value, again, onValue, onAgain }: { value: string; again: string; onValue: (v: string) => void; onAgain: (v: string) => void }) {
  const problem = value ? passphraseProblem(value) : null;
  return (
    <>
      <PassphraseField fresh label="New passphrase" hint="At least four words. Capitals and spacing do not matter." error={problem} value={value} onChange={onValue} />
      <PassphraseField fresh label="The same again" error={again && again !== value ? 'The two are not the same.' : null} value={again} onChange={onAgain} />
    </>
  );
}

const WARNING = 'The passphrase is the only lock on your profile. Anyone who has it can read your study history and download your course files, so do not share it. If you forget it, a device that still has your profile open can set a new one.';

/** The owner's profile: opened with a passphrase, kept in the owner's own database. No account. */
export function ProfilePanel() {
  const status = useLive(() => syncStatus(), []).data;
  const files = useSyncExternalStore(subscribeFiles, filesNow, filesNow);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [phrase, setPhrase] = useState('');
  const [fresh, setFresh] = useState('');
  const [again, setAgain] = useState('');
  const [entered, setEntered] = useState('');
  const [shown, setShown] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [offOpen, setOffOpen] = useState(false);

  const guard = async (label: string, fn: () => Promise<void>, refused?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch (err) {
      if (!isExpectedProfileError(err)) void logError(label, err);
      setMessage({ tone: err instanceof CloudError && err.problem === 'offline' ? 'warn' : 'error', text: err instanceof SyncCodeRefusedError && refused ? refused : explain(err) });
    } finally {
      setBusy(false);
    }
  };

  const clearFields = () => {
    setPhrase('');
    setFresh('');
    setAgain('');
    setEntered('');
  };

  const open = () =>
    guard('profile.open', async () => {
      const result = await openProfile(phrase);
      clearFields();
      setMessage({ tone: 'good', text: `Your profile is open on this device. ${summary(result)}` });
    });

  const start = () =>
    guard(
      'profile.start',
      async () => {
        const result = await startProfile(fresh);
        clearFields();
        setMessage({ tone: 'good', text: `Your profile is started, and open on this device. ${summary(result)}` });
      },
      'You already have a profile. Open it with its passphrase, above.',
    );

  const savePhrase = () =>
    guard('profile.passphrase', async () => {
      await setPassphrase(fresh);
      clearFields();
      setMessage({ tone: 'good', text: 'Passphrase saved. It opens your profile on any device from now on, and the one before it no longer does.' });
    });

  const connect = () =>
    guard(
      'sync.link',
      async () => {
        const result = await linkDevice(entered);
        clearFields();
        setMessage({ tone: 'good', text: `Your profile is open on this device. ${summary(result)}` });
      },
      'That is not the sync code your profile was made with. Copy it again from the other device, or use your passphrase.',
    );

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

  const leave = () =>
    guard('sync.off', async () => {
      await turnOffSync();
      setOffOpen(false);
      setShown(null);
      setMessage({ tone: 'info', text: 'Your profile is closed on this device. Nothing was deleted, here or in your profile.' });
    });

  if (!status) return <p className="text-sm text-ink-soft">Checking your profile…</p>;

  if (!status.available) {
    return (
      <p className="text-sm text-ink-soft">
        This copy of the app is not connected to a database, so there is no profile to open and progress stays on this device. Use a backup file to move it.
      </p>
    );
  }

  const failedSince = status.lastError && (!status.lastOkAt || status.lastError.at >= status.lastOkAt) ? status.lastError : null;
  const shutOut = status.on && failedSince?.problem === 'not-registered';
  const freshReady = !!fresh && !passphraseProblem(fresh) && again === fresh;

  const openForm = (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void open();
      }}
    >
      <PassphraseField label="Your passphrase" hint="What you have studied on this device is added to your profile, not replaced by it." value={phrase} onChange={setPhrase} />
      <Button type="submit" variant="primary" busy={busy} disabled={!phrase.trim()}>
        Open my profile
      </Button>
    </form>
  );

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">
        Your profile is your study history and your choices, kept in your own database: answers, study plans, settings, notes and favourites, milestones, and decisions about translation links. Open it on a device and they are there, with your verse translation and course PDFs.
        There is no account and no email: a passphrase opens it.
        Answers as you typed them, a session in progress, corrections made in Owner tools and PDFs you add to the library yourself stay on each device.
      </p>

      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      {status.on && !shutOut ? (
        <>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="font-semibold">Saved on this device</dt>
              <dd className="text-ink-soft">{count(status.local, 'answer', 'answers')}. Each is saved here the moment it is given, with or without a connection.</dd>
            </div>
            <div>
              <dt className="font-semibold">Confirmed in your profile</dt>
              <dd className="text-ink-soft">
                {count(status.local - status.pending, 'answer', 'answers')}, counted only once your database has answered for them. {status.lastOkAt ? `Last confirmed ${when(status.lastOkAt)}.` : 'Nothing has been confirmed yet.'}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Waiting to be sent</dt>
              <dd className="text-ink-soft">
                {status.pending + status.pendingDecisions + status.pendingDocs === 0
                  ? status.lastOkAt
                    ? 'Nothing. Everything on this device is in your profile.'
                    : 'Nothing yet'
                  : [status.pending > 0 ? count(status.pending, 'answer', 'answers') : null, status.pendingDocs > 0 ? count(status.pendingDocs, 'setting or note', 'settings or notes') : null, status.pendingDecisions > 0 ? `${count(status.pendingDecisions, 'decision', 'decisions')} about translation links` : null].filter(Boolean).join(', ') + ', saved on this device'}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Passphrase</dt>
              <dd className="text-ink-soft">{status.passphrase === true ? 'Set. It opens your profile on any device.' : status.passphrase === false ? 'Not set yet.' : status.lastOkAt ? NOT_UPDATED : 'Not checked yet.'}</dd>
            </div>
            <div>
              <dt className="font-semibold">Your translation and course PDFs</dt>
              <dd className="text-ink-soft">
                <span role="status">{filesLine(files)}</span>
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Only ever on this device</dt>
              <dd className="text-ink-soft">The words you typed in an answer, a session that is still open, corrections made in Owner tools, and PDFs you added to the library yourself. A backup file from Your data below can carry them; your profile does not.</dd>
            </div>
          </dl>

          {failedSince && !message ? <Notice tone={failedSince.problem === 'offline' || failedSince.problem === 'timeout' ? 'warn' : 'error'} title={`Last try, ${when(failedSince.at)}, did not finish`}>{PROBLEM[failedSince.problem]}</Notice> : null}

          {status.passphrase === false ? (
            <form
              className="space-y-2 rounded-[var(--radius-control)] border border-line p-3"
              onSubmit={(e) => {
                e.preventDefault();
                void savePhrase();
              }}
            >
              <h3 className="font-semibold">Choose a passphrase</h3>
              <p className="text-sm text-ink-soft">This device opened your profile with a sync code. With a passphrase, any device opens it with nothing to copy across. {WARNING}</p>
              <NewPassphrase value={fresh} again={again} onValue={setFresh} onAgain={setAgain} />
              <Button type="submit" variant="primary" busy={busy} disabled={!freshReady}>
                Save passphrase
              </Button>
            </form>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button variant={status.passphrase === false ? 'secondary' : 'primary'} busy={busy} onClick={() => void runNow()}>
              Sync now
            </Button>
            <Button disabled={busy} onClick={() => setOffOpen(true)}>
              Close the profile on this device
            </Button>
          </div>

          {status.passphrase === true ? (
            <details className="text-sm">
              <summary className="inline-flex min-h-11 cursor-pointer items-center underline underline-offset-2">Change the passphrase</summary>
              <form
                className="mt-1 space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void savePhrase();
                }}
              >
                <p className="text-ink-soft">The one you have now stops opening your profile at once. A device that opened it with that one will ask for the new one. {WARNING}</p>
                <NewPassphrase value={fresh} again={again} onValue={setFresh} onAgain={setAgain} />
                <Button type="submit" busy={busy} disabled={!freshReady}>
                  Save the new passphrase
                </Button>
              </form>
            </details>
          ) : null}

          {status.via === 'code' ? (
            <details className="text-sm">
              <summary className="inline-flex min-h-11 cursor-pointer items-center underline underline-offset-2">Sync code</summary>
              <div className="mt-1 space-y-2">
                <p className="text-ink-soft">This device opened your profile with the long code from before passphrases. The code still opens the profile on a device it is pasted into. Keep it as private as the passphrase.</p>
                <Button disabled={busy} onClick={() => void reveal()} aria-expanded={!!shown}>
                  {shown ? 'Hide sync code' : 'Show sync code'}
                </Button>
                {shown ? (
                  <>
                    <Field label="Your sync code">
                      {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} className={`${inputClass} font-mono text-sm`} readOnly value={shown} onFocus={(e) => e.currentTarget.select()} />}
                    </Field>
                    <div className="flex flex-wrap items-center gap-3">
                      <Button disabled={busy} onClick={() => void copy()}>
                        Copy code
                      </Button>
                      <span role="status" className="text-ink-soft">
                        {copied ? 'Copied.' : ''}
                      </span>
                    </div>
                  </>
                ) : null}
              </div>
            </details>
          ) : null}
        </>
      ) : (
        <>
          {shutOut ? (
            <Notice tone="warn" title="Your profile has a new passphrase">
              It was changed on another device, so this one has to open your profile again. Everything you did here is still on this device and is added when you do.
            </Notice>
          ) : null}

          {openForm}

          <details className="text-sm">
                <summary className="inline-flex min-h-11 cursor-pointer items-center underline underline-offset-2">No profile yet? Start one</summary>
                <form
                  className="mt-1 space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void start();
                  }}
                >
                  <p className="text-ink-soft">Do this once, on one device. What you have studied on this device goes into the profile. {WARNING}</p>
                  <NewPassphrase value={fresh} again={again} onValue={setFresh} onAgain={setAgain} />
                  <Button type="submit" busy={busy} disabled={!freshReady}>
                    Start my profile
                  </Button>
                </form>
              </details>

              <details className="text-sm">
                <summary className="inline-flex min-h-11 cursor-pointer items-center underline underline-offset-2">Have a sync code instead?</summary>
                <form
                  className="mt-1 space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void connect();
                  }}
                >
                  <Field label="Sync code" hint="The long code from before passphrases. On a device that holds it: Settings → Your profile → Sync code.">
                    {({ id, describedBy }) => (
                      <input id={id} aria-describedby={describedBy} className={`${inputClass} font-mono text-sm`} value={entered} onChange={(e) => setEntered(e.target.value)} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="Paste the code here" />
                    )}
                  </Field>
                  <Button type="submit" busy={busy} disabled={!looksLikeSyncCode(entered)}>
                    Link this device
                  </Button>
                </form>
              </details>
        </>
      )}

      <Dialog
        open={offOpen}
        onClose={() => setOffOpen(false)}
        title="Close your profile on this device?"
        footer={
          <>
            <Button onClick={() => setOffOpen(false)}>Keep it open</Button>
            <Button variant="primary" busy={busy} onClick={() => void leave()}>
              Close the profile
            </Button>
          </>
        }
      >
        <p className="text-sm">
          Your progress stays on this device and in your profile; nothing is deleted. The verse translation and course PDFs already on this device stay too; nothing more is fetched. What you do here afterwards stays here until you open your profile again
          {status.passphrase === true ? ', with your passphrase.' : '. No passphrase is set, so copy the sync code first if no other device has it: without it your profile cannot be opened again.'}
        </p>
        {status.pending + status.pendingDocs > 0 ? <p className="mt-2 text-sm font-semibold">{count(status.pending + status.pendingDocs, 'thing', 'things')} on this device have not been sent yet.</p> : null}
      </Dialog>
    </div>
  );
}
