'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button, Dialog, EmptyState, Field, inputClass, Loading, Notice, PageTitle, Panel } from '@/components/ui';
import type { LibraryFileRow } from '@/domain/types';
import { useLive } from '@/lib/use-live';
import { formatDateShort, studyDateOf } from '@/lib/time';
import { probeLocalSeed, type LocalSeedStatus } from '@/services/content-admin';
import { addLibraryFile, fetchLocalMaterial, LARGE_FILE_BYTES, openLibraryBlob, removeLibraryFile, setLibrarySource } from '@/services/library';
import { logError } from '@/services/logs';
import { fetchPdfOnRequest, filesNow, refreshPrivateFiles, subscribeFiles, type PrivatePdf } from '@/services/private-files';
import { describeStorageError, getDb } from '@/storage/db';
import { useStudyData } from '../data';

const mb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

function Viewer({ file, page, onClose }: { file: LibraryFileRow; page: number | null; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [goto, setGoto] = useState(page ?? 1);
  useEffect(() => {
    let made: string | null = null;
    let cancelled = false;
    openLibraryBlob(file.id)
      .then((blob) => {
        if (cancelled) return;
        if (!blob) return setMissing(true);
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch((err) => {
        void logError('library.open', err);
        setMissing(true);
      });
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [file.id]);
  const src = url ? `${url}#page=${goto}` : null;
  return (
    <Panel aria-label={`Viewing ${file.name}`}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate font-semibold">{file.name}</h2>
          <p className="text-sm text-ink-soft">PDF page {goto}. Page numbers here are PDF pages; the printed number on the page can differ.</p>
        </div>
        <Button onClick={onClose}>Close</Button>
      </div>
      <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const n = Number(new FormData(e.currentTarget).get('page')); if (n >= 1) setGoto(Math.round(n)); }}>
        <div>
          <label htmlFor="lib-page" className="block text-sm font-medium">Go to PDF page</label>
          <input id="lib-page" name="page" type="number" min={1} inputMode="numeric" defaultValue={goto} key={goto} className={`${inputClass} w-28`} />
        </div>
        <Button type="submit">Go</Button>
        {src ? (
          <>
            <a href={src} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center rounded-[var(--radius-control)] border border-line bg-surface px-4 text-[0.95rem] font-semibold">Open in a new tab</a>
            <a href={url as string} download={file.name} className="inline-flex min-h-11 items-center rounded-[var(--radius-control)] border border-line bg-surface px-4 text-[0.95rem] font-semibold">Save a copy</a>
          </>
        ) : null}
      </form>
      {missing ? (
        <Notice tone="error" className="mt-3" title="The file could not be read from this browser">
          Its entry exists but the stored file is gone or unreadable. Remove it below and add the PDF again.
        </Notice>
      ) : src ? (
        <>
          <iframe key={src} src={src} title={`${file.name}, PDF page ${goto}`} className="mt-3 h-[70dvh] w-full rounded-[var(--radius-control)] border border-line bg-white" />
          <p className="mt-2 text-sm text-ink-soft">If the page above stays blank or shows only the first page (common on phones), use &ldquo;Open in a new tab&rdquo; and go to page {goto} there.</p>
        </>
      ) : (
        <Loading label="Opening the file" />
      )}
    </Panel>
  );
}

function Library() {
  const params = useSearchParams();
  const { data } = useStudyData();
  const files = useLive(() => getDb().libraryFiles.toArray(), []).data;
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [messages, setMessages] = useState<{ tone: 'good' | 'error' | 'info'; text: string }[]>([]);
  const [seed, setSeed] = useState<LocalSeedStatus | null>(null);
  // undefined = follow the link in the address; otherwise the learner's own choice.
  const [choice, setChoice] = useState<{ id: string | null; page: number | null } | undefined>(undefined);
  const [removing, setRemoving] = useState<LibraryFileRow | null>(null);
  const sourceParam = params.get('source');
  const fileParam = params.get('file');
  const pageParam = Number(params.get('page')) || null;

  // The owner's course PDFs in private storage: what is there, and what is arriving now.
  const storage = useSyncExternalStore(subscribeFiles, filesNow, filesNow);

  useEffect(() => {
    void probeLocalSeed().then(setSeed);
  }, []);

  if (!data || !files) return <Loading />;
  const linked = fileParam ? files.find((f) => f.id === fileParam) : sourceParam ? files.find((f) => f.sourceId === sourceParam) : undefined;
  const openId = choice === undefined ? (linked?.id ?? null) : choice.id;
  const openPage = choice === undefined ? pageParam : choice.page;
  const setOpenId = (id: string | null) => setChoice({ id, page: null });
  const sources = data.pack?.sources.filter((s) => s.fileName) ?? [];
  const wanted = sourceParam ? sources.find((s) => s.id === sourceParam) : undefined;
  const wantedMissing = !!wanted && !files.some((f) => f.sourceId === wanted.id);
  const open = files.find((f) => f.id === openId);

  const add = async (items: { name: string; get: () => Promise<Blob> }[]) => {
    const out: typeof messages = [];
    for (const item of items) {
      setBusy(item.name);
      try {
        const blob = await item.get();
        if (blob.size > LARGE_FILE_BYTES) out.push({ tone: 'info', text: `“${item.name}” is ${mb(blob.size)}. Large files take a while to store and count against this browser’s storage.` });
        const r = await addLibraryFile(blob, item.name, sources);
        out.push({ tone: r.ok ? 'good' : 'error', text: r.message });
      } catch (err) {
        void logError('library.add', err);
        out.push({ tone: 'error', text: `“${item.name}” was not added: ${describeStorageError(err)} The rest of your library is unchanged.` });
      }
      setMessages([...out]);
    }
    setBusy(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const offered = storage.manifest?.pdfs ?? [];
  const arriving = storage.doing;
  const fetchOne = async (pdf: PrivatePdf) => {
    setBusy(pdf.name);
    const r = await fetchPdfOnRequest(pdf.sha256, sources);
    setMessages([{ tone: r.ok ? 'good' : 'error', text: r.message }]);
    setBusy(null);
  };
  const wantedOffered = !!wanted && offered.some((p) => p.sha256 === wanted.sha256 || p.name === wanted.fileName);

  return (
    <div>
      <PageTitle title="Library" lead="Your reference PDFs, kept in this browser. Your course PDFs arrive from your private storage once your profile is open on this device. A file you add here yourself stays on this device and is never uploaded. Source links on words and lessons open here at the right page." />

      {wantedMissing ? (
        <Notice tone="warn" className="mb-4" title={`“${wanted?.title}” is not in your library yet`}>
          The link points to {pageParam ? `PDF page ${pageParam} of ` : ''}the file <strong>{wanted?.fileName}</strong>.{' '}
          {wantedOffered
            ? arriving
              ? 'It is arriving from your storage now, and the link will open it at the page when it is here.'
              : 'It is in your storage: use Download below and the link will open it at the page.'
            : storage.phase === 'off'
              ? 'Open your profile in Settings and it arrives by itself, or add that PDF below. The link will then open it at the page.'
              : 'Add that PDF below and the link will open it at the page.'}
        </Notice>
      ) : null}

      {open ? <div className="mb-4"><Viewer key={`${open.id}:${openPage}`} file={open} page={openPage} onClose={() => setOpenId(null)} /></div> : null}

      {storage.phase !== 'unavailable' && storage.phase !== 'idle' ? (
        <Panel className="mb-4">
          <h2 className="font-semibold">Your course PDFs</h2>
          {storage.phase === 'off' && offered.length === 0 ? (
            <p className="mt-1 text-sm text-ink-soft">
              Your course PDFs are kept in your private storage and arrive here by themselves once your profile is open on this device. Nothing else can fetch them.{' '}
              <Link className="underline underline-offset-2" href="/settings/#profile">
                Open your profile in Settings
              </Link>
              .
            </p>
          ) : storage.phase === 'refused' ? (
            <Notice tone="error" className="mt-2">
              Your file storage no longer opens for this device, so nothing can be fetched here. Open your profile again in Settings. Files already in your library are unchanged.
            </Notice>
          ) : storage.phase === 'empty' ? (
            <p className="mt-1 text-sm text-ink-soft">
              Your private storage holds no files yet. On the Mac that has them, run <code>npm run files:upload</code>; they then arrive here by themselves.
            </p>
          ) : (
            <>
              <p className="mt-1 text-sm text-ink-soft">
                From your private storage, which hands them only to a device that has your profile open.{storage.phase === 'off' ? ' Your profile is not open on this device, so nothing more can be fetched until it is.' : ''}
              </p>
              <ul className="mt-1 divide-y divide-line">
                {offered.map((p) => {
                  const have = files.some((f) => f.sha256 === p.sha256);
                  const now = arriving?.name === p.name ? arriving : null;
                  return (
                    <li key={p.sha256} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span className="min-w-0 break-all">
                        {p.name} <span className="text-ink-soft">({mb(p.bytes)})</span>
                        {p.onRequest && !have ? <span className="block text-ink-soft">Fetched only when you ask. It is large: it takes a while, and a phone may refuse to store it.</span> : null}
                      </span>
                      {have ? (
                        <span className="text-ink-soft">In library</span>
                      ) : now ? (
                        <span role="status">Arriving: {Math.min(100, Math.round((now.received / Math.max(1, now.total)) * 100))}%</span>
                      ) : storage.phase === 'working' && !p.onRequest ? (
                        <span className="text-ink-soft">Waiting its turn</span>
                      ) : (
                        <Button busy={busy === p.name} disabled={(busy !== null && busy !== p.name) || storage.phase === 'working' || storage.phase === 'off'} onClick={() => void fetchOne(p)}>
                          Download
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {storage.problems.length > 0 ? (
                <Notice tone={storage.phase === 'offline' ? 'warn' : 'error'} className="mt-2">
                  {storage.problems.map((text) => (
                    <p key={text}>{text}</p>
                  ))}
                  <Button className="mt-2" onClick={() => void refreshPrivateFiles(sources)}>
                    Try again
                  </Button>
                </Notice>
              ) : null}
            </>
          )}
        </Panel>
      ) : null}

      <Panel>
        <h2 className="font-semibold">Add PDFs</h2>
        <input ref={inputRef} id="lib-files" type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => { const list = [...(e.target.files ?? [])]; if (list.length) void add(list.map((f) => ({ name: f.name, get: async () => f }))); }} />
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="primary" busy={busy !== null} onClick={() => inputRef.current?.click()}>
            Choose PDF files
          </Button>
        </div>
        {seed && seed.materials.length > 0 ? (
          <div className="mt-4">
            <h3 className="text-sm font-semibold">Found on this Mac</h3>
            <p className="text-sm text-ink-soft">Offered by the local launcher only. A deployed copy of the app cannot see these files.</p>
            <ul className="mt-1 divide-y divide-line">
              {seed.materials.map((m) => {
                const have = files.some((f) => f.name === m.name || sources.some((s) => s.fileName === m.name && f.sourceId === s.id));
                return (
                  <li key={m.name} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span className="min-w-0 break-all">{m.name} <span className="text-ink-soft">({mb(m.bytes)})</span></span>
                    {have ? <span className="text-ink-soft">In library</span> : <Button busy={busy === m.name} disabled={busy !== null && busy !== m.name} onClick={() => void add([{ name: m.name, get: () => fetchLocalMaterial(m.name) }])}>Add</Button>}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
        {busy ? <p className="mt-2 text-sm" role="status">Storing {busy}…</p> : null}
        <div className="mt-2 space-y-2" aria-live="polite">
          {messages.map((m, i) => (
            <Notice key={i} tone={m.tone}>{m.text}</Notice>
          ))}
        </div>
      </Panel>

      <h2 className="mb-2 mt-5 font-semibold">In your library ({files.length})</h2>
      {files.length === 0 ? (
        <EmptyState title="No PDFs here yet">With your profile open, your course PDFs arrive here by themselves. You can also choose PDFs from this device; those stay on it. Until the workbook is here, source-page links can only tell you the page number to look up.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {[...files].sort((a, b) => a.name.localeCompare(b.name)).map((f) => {
            const src = sources.find((s) => s.id === f.sourceId);
            const exact = !!src?.sha256 && src.sha256 === f.sha256;
            return (
              <Panel as="li" key={f.id}>
                <p className="break-all font-semibold">{f.name}</p>
                <p className="text-sm text-ink-soft">
                  {mb(f.size)}, added {formatDateShort(studyDateOf(f.addedAt, data.profile.timezone))}.{' '}
                  {src ? (exact ? `Identical to the course source “${src.title}” (file hash matches).` : `Linked to “${src.title}” by name; contents not confirmed identical to the copy the course was built from.`) : 'Not linked to a course source.'}
                </p>
                {src ? <p className="text-sm text-ink-soft">{src.role}.</p> : null}
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <Button variant="primary" onClick={() => { setOpenId(f.id); window.scrollTo({ top: 0 }); }}>Open</Button>
                  {sources.length > 0 ? (
                    <Field label="Course source">
                      {({ id }) => (
                        <select id={id} className={`${inputClass} w-auto max-w-56`} value={f.sourceId ?? ''} onChange={(e) => void setLibrarySource(f.id, e.target.value || null)}>
                          <option value="">None</option>
                          {sources.map((s) => (
                            <option key={s.id} value={s.id}>{s.title}</option>
                          ))}
                        </select>
                      )}
                    </Field>
                  ) : null}
                  <Button variant="danger" onClick={() => setRemoving(f)}>Remove</Button>
                </div>
              </Panel>
            );
          })}
        </ul>
      )}
      <p className="mt-4 text-sm text-ink-soft">
        These files are for your personal study only. They are not part of the app&rsquo;s code and are not included in a backup unless you choose that in <Link className="underline underline-offset-2" href="/settings/#data">Settings</Link>.
      </p>

      <Dialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Remove this file?"
        footer={
          <>
            <Button onClick={() => setRemoving(null)}>Keep it</Button>
            <Button variant="danger" onClick={() => { if (removing) { if (openId === removing.id) setOpenId(null); void removeLibraryFile(removing.id); } setRemoving(null); }}>Remove</Button>
          </>
        }
      >
        <p className="break-all">&ldquo;{removing?.name}&rdquo; will be removed from this browser. Your original file elsewhere is not touched, and you can add it again.</p>
      </Dialog>
    </div>
  );
}

export function LibraryScreen() {
  return (
    <Suspense fallback={<Loading />}>
      <Library />
    </Suspense>
  );
}
