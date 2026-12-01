/**
 * "Welcome back" after signing out (owner, 2026-12-01): on a phone that remembers the account, signing out parks
 * the session's tokens here instead of throwing them away. Tapping "Welcome back" then asks the phone to confirm
 * its owner (fingerprint, face, or the screen-lock PIN/pattern; lib/biometrics authenticateDevice) and signs
 * straight in with them. No password is ever kept.
 *
 * Kept, and only this: the platform access and refresh tokens and when they were parked, in secure storage on
 * this device. Never on the web (no device check there). "Not you? Use another account", or a sign-in as someone
 * else, deletes it. A parked session older than PARK_MAX_MS is dropped.
 */
import { Platform } from 'react-native';
import * as SecureStore from './secureStore';

const KEY = 'tukua_parked_session';
/** Same as the stay-signed-in window: after 30 days a password sign-in is needed. */
const PARK_MAX_MS = 30 * 24 * 3600 * 1000;

export type ParkedSession = { access: string; refresh: string; at: number };

export async function parkSession(tokens: { accessToken: string | null; refreshToken: string | null } | null): Promise<boolean> {
  if (Platform.OS === 'web' || !tokens?.refreshToken || !tokens.accessToken) return false;
  try {
    const value: ParkedSession = { access: tokens.accessToken, refresh: tokens.refreshToken, at: Date.now() };
    await SecureStore.setItemAsync(KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

async function read(): Promise<ParkedSession | null> {
  if (Platform.OS === 'web') return null;
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<ParkedSession>;
    if (typeof v.access !== 'string' || typeof v.refresh !== 'string' || typeof v.at !== 'number') return null;
    if (Date.now() - v.at > PARK_MAX_MS) {
      await forgetParkedSession();
      return null;
    }
    return { access: v.access, refresh: v.refresh, at: v.at };
  } catch {
    return null;
  }
}

export async function hasParkedSession(): Promise<boolean> {
  return (await read()) != null;
}

/** The parked tokens, removed from storage (one use). */
export async function takeParkedSession(): Promise<ParkedSession | null> {
  const v = await read();
  if (v) await forgetParkedSession();
  return v;
}

export async function forgetParkedSession(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(KEY);
  } catch {
    /* ignore */
  }
}
