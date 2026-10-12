import { NoSecureContextError } from '@/lib/passphrase';
import { CloudError } from '@/services/cloud';
import { PassphraseRefusedError, SyncCodeRefusedError, WeakPassphraseError } from '@/services/sync';
import { describeStorageError } from '@/storage/db';

// What the owner is told when opening the profile, or keeping it in step, does not go through.

export const PROFILE_PROBLEM: Record<string, string> = {
  offline: 'The database could not be reached. What you do is saved on this device and will be sent when there is a connection.',
  timeout: 'The database did not answer in time. Nothing from that attempt is counted as saved to your profile. What you do is saved on this device and will be sent again; sending twice stores nothing twice.',
  'not-registered': 'Your profile no longer opens for this device. Everything is still saved on this device.',
  unavailable: 'The database is busy or not responding. What you do is saved on this device; it will try again.',
  rejected: 'The database refused the request. What you do is saved on this device.',
};

export const PASSPHRASES_NOT_THERE_YET = 'Your database has not been updated for passphrases yet.';

/** Failures that are an answer to the owner and not a fault to log. */
export function isExpectedProfileError(err: unknown): boolean {
  return err instanceof CloudError || err instanceof SyncCodeRefusedError || err instanceof PassphraseRefusedError || err instanceof WeakPassphraseError || err instanceof NoSecureContextError;
}

export function explainProfileError(err: unknown): string {
  if (err instanceof PassphraseRefusedError) return 'No profile opens with that passphrase. Check each word, or look at it with Show.';
  if (err instanceof WeakPassphraseError || err instanceof NoSecureContextError) return err.message;
  if (err instanceof CloudError) return err.code === 'PGRST202' ? PASSPHRASES_NOT_THERE_YET : PROFILE_PROBLEM[err.problem];
  const text = (err as Error)?.message ?? '';
  return /sync code|not set up/i.test(text) ? text : describeStorageError(err);
}
