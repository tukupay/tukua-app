/**
 * The account this phone remembers after signing out (as TukuPay's remembered_account): Sign in shows the last
 * account (photo, first name, masked phone) with "Not you?" to forget it.
 *
 * Kept, and only this (2026-11-29): the display name, the photo address and the phone ALREADY MASKED
 * ("0712•••678"). Never a full phone, an email, a username, a password, a PIN or a token. In secure storage, on
 * this device only.
 */
import * as SecureStore from './secureStore';

const KEY = 'tukua_remembered_account';

export type RememberedAccount = {
  name: string | null;
  avatarUrl: string | null;
  /** Masked phone ("0712•••678"), or null. */
  maskedPhone: string | null;
};

function clean(v: unknown): RememberedAccount | null {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const s = (x: unknown, max: number) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : null);
  const name = s(o.name, 60);
  const avatarUrl = s(o.avatarUrl, 600);
  // Only a masked value is accepted (an older entry with a full number is masked on read).
  const rawPhone = s(o.maskedPhone, 20);
  const maskedPhone = rawPhone ? (rawPhone.includes('•') ? rawPhone : maskPhone(rawPhone)) : null;
  if (!name && !maskedPhone) return null;
  return { name, avatarUrl, maskedPhone };
}

export async function getRememberedAccount(): Promise<RememberedAccount | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    return raw ? clean(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Remember the account just signed in. `phone` is masked here, before anything is stored. */
export async function rememberAccount(input: { name: string | null; avatarUrl: string | null; phone: string | null }): Promise<void> {
  const c = clean({ name: input.name, avatarUrl: input.avatarUrl, maskedPhone: input.phone ? maskPhone(input.phone) : null });
  if (!c) return;
  try {
    await SecureStore.setItemAsync(KEY, JSON.stringify(c));
  } catch {
    /* not remembered this time */
  }
}

export async function forgetRememberedAccount(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(KEY);
  } catch {
    /* ignore */
  }
}

/** "0712•••678"; null when it does not look like a phone number. */
export function maskPhone(value: string | null | undefined): string | null {
  const d = String(value ?? '').replace(/\D/g, '');
  if (d.length < 9) return null;
  const local = d.startsWith('254') && d.length === 12 ? `0${d.slice(3)}` : d.length === 9 ? `0${d}` : d;
  return `${local.slice(0, 4)}•••${local.slice(-3)}`;
}
