'use client';

import { useEffect, useMemo, useState } from 'react';
import { AyahSource, AyahText } from '@/components/arabic';
import { Button, Panel, Stat } from '@/components/ui';
import { exampleFromAyah, quranExampleId } from '@/domain/quran';
import { repeatedAyahs, repeatedSummary, type RepeatedFile } from '@/domain/repeated';
import type { EventRow } from '@/domain/types';
import { loadRepeated } from '@/services/quran';
import { knowsOf } from '../ayahs/QuranAyahs';
import type { StudyData } from '../data';
import { startTranslate } from '../session-start';
import type { useStart } from '../shared/useStart';

const PAGE = 10;

/**
 * The ayahs the Qur'an repeats word for word, ranked as the Top 50 Verses list ranks them. Each is read from the
 * Qur'an text at the first place it stands, and counted once however often it is repeated.
 */
export function RepeatedAyahs({ data, events, s, count }: { data: StudyData; events: EventRow[]; s: ReturnType<typeof useStart>; count: number }) {
  const [file, setFile] = useState<RepeatedFile | null | undefined>(undefined);
  const [shown, setShown] = useState(PAGE);
  useEffect(() => {
    let live = true;
    void loadRepeated().then((f) => live && setFile(f));
    return () => {
      live = false;
    };
  }, []);
  const list = useMemo(() => (file && data.quran ? repeatedAyahs(file, data.quran, knowsOf(data)) : []), [file, data]);
  if (!data.quran || !file || list.length === 0) return null;
  const sum = repeatedSummary(list);
  const ids = new Set(list.map((r) => quranExampleId(r.ayah)));
  const started = list.filter((r) => r.linked > 0).length;
  return (
    <Panel className="mt-4">
      <h2 className="text-lg font-semibold">Ayahs the Qur&rsquo;an repeats</h2>
      <p className="mt-1 text-sm text-ink-soft">The {list.length} ayahs of the Top 50 Verses list (Yaqeen Books, Quran Memorization Guide), ranked by how often the list counts them. Each is shown once, at the first place it stands word for word. Learn one and you can read it wherever it stands.</p>
      <div className="mt-3 grid grid-cols-3 gap-3">
        <Stat value={`${sum.everyWord} of ${sum.total}`} label="where every word is a form of one you have met" />
        <Stat value={`${sum.placesEveryWord} of ${sum.places}`} label="places those stand in" />
        <Stat value={started.toLocaleString()} label="with at least one word of yours" />
      </div>
      <Button className="mt-4 w-full sm:w-auto" variant="primary" busy={s.busy} disabled={started === 0} onClick={() => s.start((replace) => startTranslate(data, events, 'ar', count, replace, { ids, title: 'Translate repeated ayahs' }))}>
        Translate repeated ayahs
      </Button>
      <ol className="mt-4 space-y-3">
        {list.slice(0, shown).map((r) => {
          const example = exampleFromAyah(r.ayah);
          return (
            <li key={r.rank} className="rounded-[var(--radius-control)] border border-line px-3 py-3">
              <p className="text-sm font-semibold">
                {r.rank}. Word for word in {r.places.length} {r.places.length === 1 ? 'place' : 'places'}
                {r.inside.length ? `, and inside ${r.inside.length} longer ${r.inside.length === 1 ? 'ayah' : 'ayahs'}` : ''}
                {r.places.length + r.inside.length !== r.bookCount ? ` (the list counts ${r.bookCount})` : ''}
                <span className="font-normal text-ink-soft"> · {r.linked} of {r.words} words yours</span>
              </p>
              <AyahText example={example} segmentIndex={null} className="mt-2" />
              {data.settings.showTransliteration && r.transliteration ? <p className="mt-1 text-center text-sm italic text-ink-soft">As the list writes it: {r.transliteration}</p> : null}
              <AyahSource example={example} />
              {r.places.length > 1 ? (
              <p className="mt-1 text-center text-xs text-ink-soft">
                Also at{' '}
                {r.places.slice(1).map((ref, i) => (
                  <span key={ref}>
                    {i > 0 ? ', ' : ''}
                    <a className="inline-flex min-h-11 min-w-11 items-center justify-center underline underline-offset-2" href={`https://tanzil.net/#${ref}`} target="_blank" rel="noreferrer">
                      {ref}
                    </a>
                  </span>
                ))}
              </p>
              ) : null}
            </li>
          );
        })}
      </ol>
      {list.length > shown ? (
        <Button className="mt-3 w-full" onClick={() => setShown((n) => n + PAGE)}>
          Show {Math.min(PAGE, list.length - shown)} more
        </Button>
      ) : null}
    </Panel>
  );
}
