import { getDb } from '@/storage/db';
import type { AuditRow } from '@/domain/types';

const MAX_ROWS = 300;

// Bounded local logs. They record what happened, never course text, learner
// answers or anything that would be private if a diagnostic file were shared.

export async function audit(action: string, entity: string, result: AuditRow['result'], detail = ''): Promise<void> {
  try {
    const db = getDb();
    await db.audit.add({ at: new Date().toISOString(), action, entity, result, detail: detail.slice(0, 300) });
    const count = await db.audit.count();
    if (count > MAX_ROWS) await db.audit.orderBy('id').limit(count - MAX_ROWS).delete();
  } catch {
    // Logging must never break the action it describes.
  }
}

export function redact(text: string): string {
  return text
    .replace(/[؀-ۿݐ-ݿࢠ-ࣿ]+/g, '[arabic]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .slice(0, 600);
}

export async function logError(where: string, err: unknown): Promise<void> {
  try {
    const db = getDb();
    const e = err as Error;
    await db.errors.add({ at: new Date().toISOString(), where, message: redact(String(e?.message ?? err)), stack: redact(String(e?.stack ?? '').split('\n').slice(0, 6).join('\n')) });
    const count = await db.errors.count();
    if (count > MAX_ROWS) await db.errors.orderBy('id').limit(count - MAX_ROWS).delete();
  } catch {
    // Storage itself may be the failure; there is nowhere else to write.
  }
}
