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
        <p>Only one session can be open at a time. Answers in the open session are already saved either way.</p>
      </Dialog>
    </>
  );
}
