/**
 * Fingerprint / face sign-in, without keeping a password (2026-11-29: the app stores only tokens). Fingerprint now
 * unlocks the session already stored on the phone ("Continue as", AuthContext.unlockSession); after a sign-out the
 * password is needed once. What is kept: the account's email and that the person turned it on. A password that an
 * older version stored is deleted the first time any of these run.
 */
import * as SecureStore from './secureStore';

export const BIOMETRIC_KEYS = {
  email: 'biometric_email',
  pass: 'biometric_pass',
  enabled: 'biometric_enabled',
  legacyEnabled: 'tukua_biometric_enabled',
  cachedPass: 'tukua_cached_password',
} as const;

export function normalizeBiometricEmail(email: string) {
  return email.trim().toLowerCase();
}

/** Remove any password an older app version kept. */
async function purgeStoredPasswords() {
  try {
    await SecureStore.deleteItemAsync(BIOMETRIC_KEYS.pass);
    await SecureStore.deleteItemAsync(BIOMETRIC_KEYS.cachedPass);
  } catch {
    /* ignore */
  }
}

/** `pass` is always null now (kept in the shape so callers compile). */
export async function getBiometricCredentials(): Promise<{ email: string | null; pass: null; enabled: boolean }> {
  await purgeStoredPasswords();
  const email = await SecureStore.getItemAsync(BIOMETRIC_KEYS.email);
  let enabled = (await SecureStore.getItemAsync(BIOMETRIC_KEYS.enabled)) === 'true';
  if (!enabled && email && (await SecureStore.getItemAsync(BIOMETRIC_KEYS.legacyEnabled)) === '1') {
    enabled = true;
    await SecureStore.setItemAsync(BIOMETRIC_KEYS.enabled, 'true');
  }
  return { email, pass: null, enabled };
}

/** Turn fingerprint unlock on for this account. The password argument is ignored and never stored. */
export async function saveBiometricCredentials(email: string, _password?: string) {
  await purgeStoredPasswords();
  await SecureStore.setItemAsync(BIOMETRIC_KEYS.email, normalizeBiometricEmail(email));
  await SecureStore.setItemAsync(BIOMETRIC_KEYS.enabled, 'true');
  await SecureStore.setItemAsync(BIOMETRIC_KEYS.legacyEnabled, '1');
}

export async function clearBiometricCredentials() {
  await purgeStoredPasswords();
  await SecureStore.deleteItemAsync(BIOMETRIC_KEYS.email);
  await SecureStore.deleteItemAsync(BIOMETRIC_KEYS.enabled);
  await SecureStore.deleteItemAsync(BIOMETRIC_KEYS.legacyEnabled);
}

/** No-op apart from deleting an old cached password: passwords are not kept. */
export async function cachePasswordForBiometrics(_password: string) {
  await purgeStoredPasswords();
}

/** Always null: passwords are not kept. */
export async function getCachedPassword(): Promise<string | null> {
  await purgeStoredPasswords();
  return null;
}

/** Keeps the enabled flag on for the same account after a password sign-in (no password stored). */
export async function refreshBiometricCredentialsIfEnabled(email: string, _password: string) {
  const creds = await getBiometricCredentials();
  const normalized = normalizeBiometricEmail(email);
  if (!creds.enabled || creds.email?.toLowerCase() !== normalized) return false;
  await saveBiometricCredentials(normalized);
  return true;
}
