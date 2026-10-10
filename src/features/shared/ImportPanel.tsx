'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, Notice } from '@/components/ui';
import { activatePack, fetchLocalPack, previewImport, probeLocalSeed, type ImportPreview, type LocalSeedStatus } from '@/services/content-admin';
import { logError } from '@/services/logs';
import { describeStorageError } from '@/storage/db';

/**
 * Staged course import: pick a file, see exactly what it contains and what it
 * would change, then activate it in one step. A file that fails validation
 * changes nothing.
 */
export function ImportPanel({ installed, onActivated }: { installed: boolean; onActivated?: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'good' | 'error'; text: string } | null>(null);
  const [seed, setSeed] = useState<LocalSeedStatus | null>(null);

  useEffect(() => {
    void probeLocalSeed().then(setSeed);
  }, []);

  const stage = async (name: string, read: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    setPreview(null);
    setFileName(name);
    try {
      setPreview(await previewImport(await read()));
    } catch (err) {
      void logError('import.preview', err);
      setMessage({ tone: 'error', text: `The file could not be read: ${(err as Error).message} Nothing was changed.` });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const activate = async () => {
    if (!preview?.ok) return;
    setBusy(true);
    try {
      const pack = await activatePack(preview);
      setMessage({ tone: 'good', text: `Course installed: ${pack.counts.vocabulary} words in ${pack.counts.lessons} lessons. Your study history was not changed.` });
      setPreview(null);
      onActivated?.();
    } catch (err) {
      void logError('import.activate', err);
      setMessage({ tone: 'error', text: `${describeStorageError(err)} The course on this device is unchanged.` });
    } finally {
      setBusy(false);
    }
  };

  const s = preview?.summary;
  const errors = preview?.issues.filter((i) => i.level === 'error') ?? [];
  const notes = preview?.issues.filter((i) => i.level !== 'error') ?? [];

  return (
    <div>
      <input ref={fileRef} id="pack-file" type="file" accept="application/json,.json" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void stage(f.name, () => f.text()); }} />
      <div className="flex flex-wrap gap-2">
        <Button variant={installed ? 'secondary' : 'primary'} busy={busy} onClick={() => fileRef.current?.click()}>
          Choose a course pack file
        </Button>
        {seed?.pack ? (
          <Button busy={busy} onClick={() => void stage(seed.pack!.name, fetchLocalPack)}>
            Use the pack found on this Mac
          </Button>
        ) : null}
      </div>
      <p className="mt-2 text-sm text-ink-soft">
        The pack is a JSON file kept outside this app&rsquo;s code. It is read on this device only and stored in this browser.
        {seed?.pack ? ' This Mac’s local launcher also offers the audited pack directly; that shortcut does not exist in a deployed copy of the app.' : ''}
      </p>

      {message ? (
        <Notice tone={message.tone} className="mt-3">
          {message.text}
        </Notice>
      ) : null}

      {preview && !preview.ok ? (
        <Notice tone="error" className="mt-3" title={`“${fileName}” was not imported`}>
          <ul className="list-disc pl-4">
            {errors.slice(0, 8).map((e, i) => (
              <li key={i}>{e.message}</li>
            ))}
          </ul>
          {errors.length > 8 ? <p className="mt-1">…and {errors.length - 8} more.</p> : null}
          <p className="mt-1">The course on this device is unchanged.</p>
        </Notice>
      ) : null}

      {preview?.ok && s && preview.parsed ? (
        <div className="mt-4 rounded-[var(--radius-control)] border border-line p-4" aria-live="polite">
          <h3 className="font-semibold">Preview: {preview.parsed.pack.title}</h3>
          <p className="text-sm text-ink-soft">
            Version {preview.parsed.pack.version}
            {preview.sameAsInstalled ? '. This is the same file that is already installed.' : preview.replacesPack ? `. Replaces ${preview.replacesPack.version}.` : ''}
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-ink-soft">Lessons</dt>
              <dd className="font-semibold">{s.lessons}{s.slotsNotInPack.length ? ` of ${s.outlineSlots} course slots` : ''}</dd>
            </div>
            <div>
              <dt className="text-ink-soft">Words usable</dt>
              <dd className="font-semibold">{s.vocabulary.eligible} of {s.vocabulary.total}</dd>
            </div>
            <div>
              <dt className="text-ink-soft">Words held back</dt>
              <dd className="font-semibold">{s.vocabulary.quarantined}</dd>
            </div>
            <div>
              <dt className="text-ink-soft">Ayah examples usable</dt>
              <dd className="font-semibold">{s.examples.eligible} of {s.examples.total}</dd>
            </div>
            <div>
              <dt className="text-ink-soft">Words with context practice</dt>
              <dd className="font-semibold">{s.wordsWithContext}</dd>
            </div>
            <div>
              <dt className="text-ink-soft">Checked by you</dt>
              <dd className="font-semibold">{s.vocabulary.ownerVerified}</dd>
            </div>
          </dl>
          {preview.diff ? (
            <p className="mt-3 text-sm">
              Compared with the installed course: {preview.diff.vocabulary.added.length} words added, {preview.diff.vocabulary.changed.length} changed, {preview.diff.vocabulary.removed.length} removed, {preview.diff.vocabulary.unchanged} unchanged. Changed words keep their study history; the old text is kept in the content history. Removed words are retired, not deleted.
            </p>
          ) : null}
          {notes.length ? (
            <ul className="mt-3 list-disc space-y-1 pl-4 text-sm text-ink-soft">
              {notes.slice(0, 6).map((n, i) => (
                <li key={i}>{n.message}</li>
              ))}
              {notes.length > 6 ? <li>…and {notes.length - 6} more notes, listed in Owner tools after import.</li> : null}
            </ul>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" busy={busy} onClick={() => void activate()}>
              {installed ? 'Replace the course with this pack' : 'Install this course'}
            </Button>
            <Button onClick={() => setPreview(null)}>Cancel</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
