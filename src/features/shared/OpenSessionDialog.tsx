'use client';

import { Button, Dialog, Notice } from '@/components/ui';
import type { useStart } from './useStart';

export function StartFeedback({ s }: { s: ReturnType<typeof useStart> }) {
  return (
    <>
      {s.error ? (
        <Notice tone="error" className="mb-4" title="The session could not be started">
          {s.error}
        </Notice>
      ) : null}
      <Dialog
        open={s.conflict}
        onClose={s.dismiss}
        title="A session is already open"
        footer={
          <>
            <Button onClick={s.dismiss}>Cancel</Button>
            <Button onClick={s.replaceOpen}>End it and start this one</Button>
            <Button variant="primary" onClick={s.resumeOpen}>
              Resume the open session
            </Button>
          </>
        }
      >
        <p>Only one session can be open at a time. Answers in the open session are saved either way: an exam&rsquo;s or a check&rsquo;s are checked and saved when it is ended, and a check ended before every question is answered does not count toward passing.</p>
        <p className="mt-2 text-sm text-ink-soft">If its current card has already shown its answer or a hint, ending it saves that card as it stands: a checked answer as checked, anything else as not recalled.</p>
      </Dialog>
    </>
  );
}
