/**
 * "Remember password" on the sign-in page (owner, 5 Dec 2026): "In mobile we don't need auto login, but remember
 * password can display there, even the password; when I come back it's just login. But if I log out myself, then
 * I need to type it or use fingerprint."
 *
 * Kept in secure storage (Keychain / Keystore) on this device only, never in AsyncStorage and never logged:
 * - the sign-in name (email, phone or username) and the password;
 * - a "locked" flag: set when the person signs out themselves. While locked the password is NOT filled in; it is
 *   only handed back after a fingerprint/face check ("Use fingerprint"). Without fingerprint/face on the phone,
 *   signing out deletes the password instead (they type it next time).
 * Turning "Remember password" off deletes the password. Keys are separate from lib/biometricStorage's old keys
 * (which that file deletes on purpose).
 */
import { Platform } from 'react-native';
import * as SecureStore from './secureStore';

const KEYS = {
  identifier: 'tukua_saved_login_id',
  password: 'tukua_saved_login_pw',
  locked: 'tukua_saved_login_locked',
} as const;

export type SavedLogin = {
  identifier: string | null;
  /** Filled in only when not locked. */
  password: string | null;
  /** A password is kept but needs fingerprint/face (the person signed out). */
  locked: boolean;
};

async function get(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function del(key: string) {
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    /* ignore */
  }
}

/** What the sign-in page pre-fills. Never on the web. */
export async function getSavedLogin(): Promise<SavedLogin> {
  if (Platform.OS === 'web') return { identifier: null, password: null, locked: false };
  const [identifier, password, locked] = await Promise.all([get(KEYS.identifier), get(KEYS.password), get(KEYS.locked)]);
  const isLocked = locked === '1' && !!password;
  return { identifier: identifier || null, password: password && !isLocked ? password : null, locked: isLocked };
}

/** After a successful sign-in with "Remember password" on. Unlocks it for the next app open. */
export async function saveLogin(identifier: string, password: string): Promise<void> {
  if (Platform.OS === 'web' || !identifier.trim() || !password) return;
  try {
    await SecureStore.setItemAsync(KEYS.identifier, identifier.trim());
    await SecureStore.setItemAsync(KEYS.password, password);
    await del(KEYS.locked);
  } catch {
    /* not remembered this time */
  }
}

/** "Remember password" off: forget the password (the sign-in name stays for convenience). */
export async function forgetSavedPassword(): Promise<void> {
  await del(KEYS.password);
  await del(KEYS.locked);
}

/** "Not you? Use another account" / account deleted: forget everything. */
export async function forgetSavedLogin(): Promise<void> {
  await forgetSavedPassword();
  await del(KEYS.identifier);
}

/**
 * The person signed out themselves: no pre-filled password next time. With fingerprint/face on the phone the
 * password is kept behind it (locked); otherwise it is deleted.
 */
export async function lockSavedPasswordOnSignOut(biometricsAvailable: boolean): Promise<void> {
  if (!(await get(KEYS.password))) return;
  if (!biometricsAvailable) {
    await forgetSavedPassword();
    return;
  }
  try {
    await SecureStore.setItemAsync(KEYS.locked, '1');
  } catch {
    await forgetSavedPassword();
  }
}

/** The locked password, for "Use fingerprint". Call ONLY after a successful biometric check. */
export async function readLockedPasswordAfterBiometric(): Promise<{ identifier: string; password: string } | null> {
  const [identifier, password] = await Promise.all([get(KEYS.identifier), get(KEYS.password)]);
  if (!identifier || !password) return null;
  return { identifier, password };
}
