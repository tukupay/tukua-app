import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import { getNestApiBaseUrl } from './localHost';
import { getStoredSession } from './auth';
import { fetchWithTimeout } from './apiHttp';

/**
 * Parent app usage (owner, 1 Dec 2026): which screens and tiles people open, so Tukua sees what parents care about.
 * Privacy: an event is ONLY { event, screen, target, role, version, at } - names the code gives to screens and tiles.
 * Never text, names, phones, amounts or learner data. Batched (every 30 s and when the app goes to the background),
 * offline queue capped at 500, signed-out events allowed (random device id kept on the phone). Never throws.
 */
export type UsageEvent = {
  event: 'screen_view' | 'tab_tap' | 'tile_tap' | 'button_tap';
  screen: string;
  target?: string;
  role?: string;
  version?: string;
  at: string;
};

const QUEUE_KEY = 'tukua_usage_queue_v1';
const DEVICE_KEY = 'tukua_usage_device_v1';
const MAX_QUEUE = 500;
const BATCH = 100;
const FLUSH_MS = 30_000;

let queue: UsageEvent[] = [];
let loaded = false;
let deviceId: string | null = null;
let role = 'guest';
let lastScreen = '';
let started = false;
let flushing = false;
let timer: ReturnType<typeof setInterval> | null = null;

/** Lowercase letters, digits and . _ - only: a name the code gave, never typed text. */
const clean = (s: unknown, max = 64) => String(s ?? '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, max);

async function load() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    const saved = raw ? (JSON.parse(raw) as UsageEvent[]) : [];
    if (Array.isArray(saved)) queue = [...saved, ...queue].slice(-MAX_QUEUE);
    let id = await AsyncStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = 'd' + Array.from({ length: 24 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
      await AsyncStorage.setItem(DEVICE_KEY, id);
    }
    deviceId = id;
  } catch {
    /* storage unavailable: keep in memory */
  }
}

function persist() {
  AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue)).catch(() => undefined);
}

export function setUsageRole(next: string | null | undefined) {
  role = clean(next, 32) || 'guest';
}

export function trackEvent(event: UsageEvent['event'], screen: string, target?: string) {
  if (Platform.OS === 'web') return;
  try {
    const s = clean(screen);
    if (!s) return;
    queue.push({
      event,
      screen: s,
      ...(target ? { target: clean(target) } : {}),
      role,
      version: Application.nativeApplicationVersion ?? undefined,
      at: new Date().toISOString(),
    });
    if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
    persist();
    start();
  } catch {
    /* never break the app for analytics */
  }
}

/** A screen came into view (called from the navigation container; the same screen twice in a row counts once). */
export function trackScreen(name: string | undefined | null) {
  const s = clean(name);
  if (!s || s === lastScreen) return;
  lastScreen = s;
  trackEvent('screen_view', s);
}
export const currentUsageScreen = () => lastScreen || 'unknown';
export const trackTab = (tab: string) => trackEvent('tab_tap', lastScreen || 'unknown', tab);
export const trackTile = (tile: string) => trackEvent('tile_tap', lastScreen || 'unknown', tile);
export const trackButton = (id: string) => trackEvent('button_tap', lastScreen || 'unknown', id);

export async function flushUsage() {
  if (flushing) return;
  flushing = true;
  try {
    await load();
    if (!queue.length) return;
    const batch = queue.slice(0, BATCH);
    const base = getNestApiBaseUrl().replace(/\/$/, '');
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
    try {
      const s = await getStoredSession();
      if (s?.access_token) headers.Authorization = `Bearer ${s.access_token}`;
    } catch {
      /* signed out */
    }
    const url = `${base}/app-events`;
    const res = await fetchWithTimeout(url, { method: 'POST', headers, body: JSON.stringify({ device_id: deviceId, platform: Platform.OS, events: batch }) }, 10_000);
    // Sent (or refused for good: a 4xx will not get better): drop. A network error or 5xx keeps them for the next try.
    if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) {
      queue = queue.slice(batch.length);
      persist();
    }
  } catch {
    /* offline: keep the queue */
  } finally {
    flushing = false;
  }
}

function start() {
  if (started) return;
  started = true;
  load().catch(() => undefined);
  timer = setInterval(() => void flushUsage(), FLUSH_MS);
  AppState.addEventListener('change', (st) => {
    if (st === 'background' || st === 'inactive') void flushUsage();
  });
  void timer;
}
