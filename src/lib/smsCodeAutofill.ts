/**
 * Fill an SMS code field from the message itself (Android, Google's SMS User Consent API).
 *
 * While a code screen is open, Android watches for the next SMS with a code (5 minutes). When it comes,
 * Android asks "Allow Tukua to read this message?"; on Allow the code is taken from that one message.
 * No SMS permission, no change to the SMS Tukua sends. The local native module is modules/sms-user-consent.
 * iOS (and Android keyboards) offer the code on their own through textContentType="oneTimeCode" /
 * autoComplete="sms-otp" on the input.
 */
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { log } from './logger';

type SmsUserConsentModule = {
  start(): Promise<boolean>;
  stop(): void;
  addListener(event: 'onSmsMessage', cb: (e: { message?: string }) => void): { remove: () => void };
};

function nativeModule(): SmsUserConsentModule | null {
  if (Platform.OS !== 'android') return null;
  return requireOptionalNativeModule<SmsUserConsentModule>('SmsUserConsent');
}

/** The first run of exactly `length` digits in the message ("Tukua code: 123456. Valid 5 min."). */
export function codeFromSms(message: string, length = 6): string | null {
  const m = new RegExp(`(?:^|\\D)(\\d{${length}})(?!\\d)`).exec(message || '');
  return m ? m[1] : null;
}

/**
 * Listen for the code while `enabled` (e.g. the code modal is open and a code was sent).
 * Change `restartKey` (e.g. on "Send a new code") to watch for the next SMS again.
 */
export function useSmsCodeAutofill(opts: {
  enabled: boolean;
  length?: number;
  restartKey?: unknown;
  onCode: (code: string) => void;
}): void {
  const { enabled, length = 6, restartKey } = opts;
  const onCodeRef = useRef(opts.onCode);
  onCodeRef.current = opts.onCode;

  useEffect(() => {
    if (!enabled) return;
    const mod = nativeModule();
    if (!mod) return;
    const sub = mod.addListener('onSmsMessage', (e) => {
      const code = codeFromSms(String(e?.message || ''), length);
      if (code) onCodeRef.current(code);
    });
    mod.start().catch((e: unknown) => log.warn('SmsCode', 'consent start failed', e instanceof Error ? e.message : String(e)));
    return () => {
      sub.remove();
      try {
        mod.stop();
      } catch {
        /* ignore */
      }
    };
  }, [enabled, length, restartKey]);
}
