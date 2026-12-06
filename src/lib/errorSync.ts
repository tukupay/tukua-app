/**
 * Sends the phone's stored errors (lib/errorDb) to POST /app-errors in batches of 50: at start, every 5 minutes,
 * and when the app comes back to the front. On failure it waits longer each time (1, 2, 4 … 30 minutes). Signed in
 * or not (the user is attached when there is a session). Never throws.
 */
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import { markErrorRowsSynced, pruneErrorRows, unsyncedErrorRows, type ErrorRow } from './errorDb';
import { getNestApiBaseUrl } from './localHost';
import { getStoredSession } from './auth';
import { fetchWithTimeout } from './apiHttp';

const BATCH = 50;
const EVERY_MS = 5 * 60_000;
const MAX_BACKOFF_MS = 30 * 60_000;
/** The same anonymous device id the usage events use (lib/appUsage). */
const DEVICE_KEY = 'tukua_usage_device_v1';

let started = false;
let sending = false;
let failures = 0;
let nextAllowedAt = 0;

const CONTEXT_KEYS = ['screen', 'path', 'method', 'status', 'school_id', 'role', 'fatal', 'os_version', 'runtime'];

function toPayload(row: ErrorRow) {
  let ctx: Record<string, unknown> = {};
  try {
    const parsed = row.context ? JSON.parse(row.context) : {};
    for (const k of CONTEXT_KEYS) if (parsed?.[k] !== undefined && parsed?.[k] !== null && parsed?.[k] !== '') ctx[k] = parsed[k];
  } catch {
    ctx = {};
  }
  return { level: row.level, source: row.source, message: row.message, stack: row.stack ?? undefined, context: ctx, at: row.at };
}

export async function flushErrors(force = false): Promise<void> {
  if (sending || Platform.OS === 'web') return;
  if (!force && Date.now() < nextAllowedAt) return;
  sending = true;
  try {
    pruneErrorRows();
    const rows = unsyncedErrorRows(BATCH);
    if (!rows.length) return;
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
    try {
      const s = await getStoredSession();
      if (s?.access_token) headers.Authorization = `Bearer ${s.access_token}`;
    } catch {
      /* signed out: sent without a user */
    }
    let device: string | null = null;
    try {
      device = await AsyncStorage.getItem(DEVICE_KEY);
    } catch {
      device = null;
    }
    const version = Application.nativeApplicationVersion;
    const body = {
      ...(device && /^[A-Za-z0-9_-]{8,64}$/.test(device) ? { device_id: device } : {}),
      platform: Platform.OS,
      ...(version && /^[0-9][0-9A-Za-z.+-]{0,23}$/.test(version) ? { app_version: version } : {}),
      errors: rows.map(toPayload),
    };
    const url = `${getNestApiBaseUrl().replace(/\/$/, '')}/app-errors`;
    const res = await fetchWithTimeout(url, { method: 'POST', headers, body: JSON.stringify(body) }, 15_000);
    // Stored, or refused for good (a bad batch: 400/413/422 will not get better): mark sent so it is not retried
    // forever. 404 (the API without this route yet), 401/403, 429 and 5xx keep the rows for a later try.
    if (res.ok || res.status === 400 || res.status === 413 || res.status === 422) {
      markErrorRowsSynced(rows.map((r) => r.id));
      failures = 0;
      nextAllowedAt = 0;
      // More waiting: the next batch shortly.
      if (rows.length === BATCH) setTimeout(() => void flushErrors(), 5_000);
    } else {
      throw new Error(`status ${res.status}`);
    }
  } catch {
    failures += 1;
    nextAllowedAt = Date.now() + Math.min(MAX_BACKOFF_MS, 60_000 * 2 ** (failures - 1));
  } finally {
    sending = false;
  }
}

/** Once, at app start: send what is waiting (e.g. last run's crash), then every 5 minutes and on return. */
export function startErrorSync() {
  if (started || Platform.OS === 'web') return;
  started = true;
  setTimeout(() => void flushErrors(true), 8_000);
  setInterval(() => void flushErrors(), EVERY_MS);
  AppState.addEventListener('change', (st) => {
    if (st === 'active') void flushErrors();
  });
}
