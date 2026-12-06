/**
 * Every warning, error and crash on the phone goes into the local SQLite store (lib/errorDb) and on to Tukua's
 * error logs (lib/errorSync → POST /app-errors → ai_error_logs, Superadmin → Registration monitor → Error logs).
 *
 * Privacy: nothing secret or personal is kept. Messages and stacks are scrubbed (tokens, passwords, PINs, OTPs,
 * emails, phone-like numbers); only a few context fields are kept (screen, path without its query, method, status,
 * school id, role). Never a request body.
 *
 * This file must not import anything that imports lib/logger (logger imports this file).
 */
import { Platform } from 'react-native';
import { insertErrorRow } from './errorDb';

export type ErrorLevel = 'error' | 'warn' | 'crash';

export type ErrorInput = {
  level: ErrorLevel;
  source: string;
  message: string;
  stack?: string | null;
  context?: { path?: string | null; status?: number | null; method?: string | null; screen?: string | null; fatal?: boolean };
};

/** Same rules as the API's scrub (desktop/packages/api/src/modules/app-errors/app-errors.rules.ts). */
export function scrubText(text: string): string {
  return String(text)
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [hidden]')
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, '[jwt]')
    .replace(
      /((?:password|passwd|pwd|pin|otp|token|access_token|refresh_token|secret|api[_-]?key|authorization)["']?\s*[:=]\s*["']?)[^"'&\s,}]+/gi,
      '$1[hidden]',
    )
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\+?\d[\d\s-]{6,}\d/g, (m) => (m.replace(/\D/g, '').length >= 7 ? '[number]' : m));
}

/** Keys never copied out of a log's extra object. */
const SECRET_KEY = /pass|pin\b|otp|token|secret|auth|cookie|email|phone|msisdn|body|payload|id_number|national/i;

function plainExtra(extra: unknown, depth = 0): unknown {
  if (extra == null) return extra;
  if (extra instanceof Error) return extra.message;
  if (typeof extra !== 'object') return extra;
  if (depth > 2) return '[…]';
  if (Array.isArray(extra)) return extra.slice(0, 5).map((v) => plainExtra(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(extra as Record<string, unknown>).slice(0, 20)) {
    if (SECRET_KEY.test(k)) continue;
    out[k] = plainExtra(v, depth + 1);
  }
  return out;
}

/** Where the person is (set by the navigator and the school context). */
const ambient: { screen: string | null; schoolId: string | null; role: string | null } = {
  screen: null,
  schoolId: null,
  role: null,
};
export function setErrorContext(next: Partial<typeof ambient>) {
  Object.assign(ambient, next);
}

/** The same message within a minute is kept once; at most 60 rows a minute (a loop cannot fill the phone). */
const recent = new Map<string, number>();
let windowStart = 0;
let windowCount = 0;
let writing = false;

export function recordError(input: ErrorInput): void {
  if (writing) return; // never recurse (the store itself must not log into itself)
  writing = true;
  try {
    const now = Date.now();
    const message = scrubText(String(input.message || '')).trim().slice(0, 1000);
    if (!message) return;
    const source = String(input.source || 'app').replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 60) || 'app';
    if (input.level !== 'crash') {
      const key = `${input.level}|${source}|${message.slice(0, 200)}`;
      const last = recent.get(key);
      if (last && now - last < 60_000) return;
      recent.set(key, now);
      if (recent.size > 300) recent.clear();
      if (now - windowStart > 60_000) {
        windowStart = now;
        windowCount = 0;
      }
      if (++windowCount > 60) return;
    }
    const ctx = input.context ?? {};
    const context = {
      screen: ctx.screen ?? ambient.screen,
      path: ctx.path ? String(ctx.path).split('?')[0].slice(0, 120) : undefined,
      method: ctx.method ?? undefined,
      status: typeof ctx.status === 'number' ? ctx.status : undefined,
      school_id: ambient.schoolId ?? undefined,
      role: ambient.role ?? undefined,
      fatal: ctx.fatal || undefined,
      os_version: String(Platform.Version ?? ''),
      runtime: (globalThis as { HermesInternal?: unknown }).HermesInternal ? 'hermes' : 'jsc',
    };
    insertErrorRow({
      at: new Date(now).toISOString(),
      level: input.level,
      source,
      message,
      stack: input.stack ? scrubText(String(input.stack)).slice(0, 6000) : null,
      context: JSON.stringify(context),
    });
  } catch {
    /* never throw from here */
  } finally {
    writing = false;
  }
}

/** From lib/logger: warn / error lines, with their extra object (path, status, error text) folded in. */
export function recordLogLine(level: 'warn' | 'error', scope: string, message: string, extra?: unknown): void {
  // The banner echo of an error already stored by MobileErrorBoundary.
  if (scope === 'AppError') return;
  let text = message;
  let stack: string | null = null;
  let context: ErrorInput['context'];
  if (extra !== undefined) {
    if (extra instanceof Error) stack = extra.stack ?? null;
    const plain = plainExtra(extra);
    if (plain && typeof plain === 'object' && !Array.isArray(plain)) {
      const o = plain as Record<string, unknown>;
      context = {
        path: typeof o.path === 'string' ? o.path : typeof o.url === 'string' ? o.url : null,
        status: typeof o.status === 'number' ? o.status : null,
        method: typeof o.method === 'string' ? o.method : null,
      };
    }
    try {
      text = `${message} ${typeof plain === 'string' ? plain : JSON.stringify(plain)}`;
    } catch {
      /* keep the message alone */
    }
  }
  recordError({ level, source: scope, message: text.slice(0, 1000), stack, context });
}

/**
 * The JS crash handler, installed as early as possible (index.js / App.tsx), chained to the one before it. A fatal
 * error is written synchronously before React Native's own handler ends the app; it is sent on the next start.
 */
const recorded = new WeakSet<object>();
let installed = false;

export function noteErrorRecorded(error: unknown) {
  if (error && typeof error === 'object') recorded.add(error);
}

export function installCrashHandler() {
  if (installed || Platform.OS === 'web') return;
  installed = true;
  const eu = (globalThis as {
    ErrorUtils?: {
      getGlobalHandler?: () => ((error: Error, isFatal?: boolean) => void) | undefined;
      setGlobalHandler?: (handler: (error: Error, isFatal?: boolean) => void) => void;
    };
  }).ErrorUtils;
  const prev = eu?.getGlobalHandler?.();
  eu?.setGlobalHandler?.((error, isFatal) => {
    try {
      if (!(error && typeof error === 'object' && recorded.has(error))) {
        recordError({
          level: isFatal ? 'crash' : 'error',
          source: 'GlobalError',
          message: error?.message ?? String(error),
          stack: error?.stack ?? null,
          context: { fatal: !!isFatal },
        });
        noteErrorRecorded(error);
      }
    } catch {
      /* ignore */
    }
    prev?.(error, isFatal);
  });
}
