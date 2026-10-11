// The owner's passphrase, and the key a device makes from it.
//
// The passphrase never leaves the device. A slow one-way function turns it
// into a key shaped like a sync code; the database is given only a SHA-256 of
// that key, and a device opens the profile by presenting the key. So the same
// passphrase typed on any device gives the same key, and nothing that is
// stored anywhere can be turned back into the passphrase short of guessing.
//
// The passphrase is the whole lock: the database does not count failed tries.
// That is why a short one is refused here.

const SALT = 'quran-class-mastery/profile/v1';
/** PBKDF2 rounds. A guess costs this much work before it can be tried. Changing it changes every key. */
const ROUNDS = 600_000;

export const PASSPHRASE_MIN_WORDS = 4;
export const PASSPHRASE_MIN_LENGTH = 16;
/** A passphrase written without spaces, as a password manager makes one, must be at least this long. */
export const PASSPHRASE_MIN_UNBROKEN = 20;

/**
 * The passphrase as it counts: capitals, the kind of quote mark and the amount
 * of space do not matter. A phone capitalises the first letter and turns two
 * spaces into a full stop and a space; the first is undone here, and the field
 * switches the second off.
 */
export function tidyPassphrase(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Why this cannot be a new passphrase, or null when it can. */
export function passphraseProblem(text: string): string | null {
  const tidy = tidyPassphrase(text);
  if (tidy.length === 0) return 'Type a passphrase.';
  const words = tidy.split(' ');
  if (words.length === 1) {
    if (tidy.length >= PASSPHRASE_MIN_UNBROKEN && new Set(tidy).size >= 10) return null;
    return `Use at least ${numberWord(PASSPHRASE_MIN_WORDS)} words, or ${PASSPHRASE_MIN_UNBROKEN} characters with no spaces.`;
  }
  if (words.length < PASSPHRASE_MIN_WORDS) return `Use at least ${numberWord(PASSPHRASE_MIN_WORDS)} words.`;
  if (new Set(words).size < PASSPHRASE_MIN_WORDS - 1) return 'Use different words, not the same one repeated.';
  if (tidy.length < PASSPHRASE_MIN_LENGTH) return `Make it at least ${PASSPHRASE_MIN_LENGTH} characters long.`;
  return null;
}

function numberWord(n: number): string {
  return ['zero', 'one', 'two', 'three', 'four', 'five', 'six'][n] ?? String(n);
}

export class NoSecureContextError extends Error {
  constructor() {
    super('This browser will not make the key at this address. Open the app at its https address, or at localhost.');
    this.name = 'NoSecureContextError';
  }
}

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new NoSecureContextError();
  return s;
}

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The key this passphrase opens the profile with: 32 bytes as 43 URL-safe characters, the shape of a sync code. */
export async function keyFromPassphrase(text: string): Promise<string> {
  const encode = new TextEncoder();
  const material = await subtle().importKey('raw', encode.encode(tidyPassphrase(text)), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encode.encode(SALT), iterations: ROUNDS }, material, 256);
  return base64url(new Uint8Array(bits));
}

/** What the database stores for a key: its SHA-256, in hex. */
export async function hashOfKey(key: string): Promise<string> {
  const digest = await subtle().digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
