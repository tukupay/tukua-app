/**
 * The phone's own error store (owner, 5 Dec 2026): a small SQLite table that keeps every warning, error and crash
 * until it has been sent to Tukua's error logs (lib/errorSync). Synchronous on purpose: a fatal crash is written
 * before the app dies. Web build: errorDb.web.ts (no SQLite there).
 */
import * as SQLite from 'expo-sqlite';

export type ErrorRow = {
  id: number;
  at: string;
  level: 'error' | 'warn' | 'crash';
  source: string;
  message: string;
  stack: string | null;
  context: string | null;
  synced_at: string | null;
};

/** Rows kept at most; synced rows go after this many days. */
const KEEP_ROWS = 2000;
const KEEP_SYNCED_DAYS = 7;

let db: SQLite.SQLiteDatabase | null = null;
let broken = false;

function open(): SQLite.SQLiteDatabase | null {
  if (db || broken) return db;
  try {
    db = SQLite.openDatabaseSync('tukua-errors.db');
    db.execSync(`
      CREATE TABLE IF NOT EXISTS app_errors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        level TEXT NOT NULL,
        source TEXT NOT NULL,
        message TEXT NOT NULL,
        stack TEXT,
        context TEXT,
        synced_at TEXT
      );
      CREATE INDEX IF NOT EXISTS app_errors_unsynced ON app_errors (synced_at, id);
    `);
  } catch {
    // No SQLite (an old client): errors are simply not kept on the phone.
    broken = true;
    db = null;
  }
  return db;
}

export function insertErrorRow(row: Omit<ErrorRow, 'id' | 'synced_at'>): void {
  const d = open();
  if (!d) return;
  try {
    d.runSync(
      'INSERT INTO app_errors (at, level, source, message, stack, context) VALUES (?, ?, ?, ?, ?, ?)',
      [row.at, row.level, row.source, row.message, row.stack, row.context],
    );
  } catch {
    /* never let the error store raise an error */
  }
}

export function unsyncedErrorRows(limit: number): ErrorRow[] {
  const d = open();
  if (!d) return [];
  try {
    return d.getAllSync<ErrorRow>('SELECT * FROM app_errors WHERE synced_at IS NULL ORDER BY id LIMIT ?', [limit]);
  } catch {
    return [];
  }
}

export function markErrorRowsSynced(ids: number[]): void {
  const d = open();
  if (!d || !ids.length) return;
  try {
    d.runSync(`UPDATE app_errors SET synced_at = ? WHERE id IN (${ids.map(() => '?').join(',')})`, [
      new Date().toISOString(),
      ...ids,
    ]);
  } catch {
    /* sent again next time */
  }
}

/** Keep the last 2000 rows, and drop synced rows older than 7 days. */
export function pruneErrorRows(): void {
  const d = open();
  if (!d) return;
  try {
    const cutoff = new Date(Date.now() - KEEP_SYNCED_DAYS * 86400_000).toISOString();
    d.runSync('DELETE FROM app_errors WHERE synced_at IS NOT NULL AND synced_at < ?', [cutoff]);
    d.runSync('DELETE FROM app_errors WHERE id <= (SELECT MAX(id) FROM app_errors) - ?', [KEEP_ROWS]);
  } catch {
    /* ignore */
  }
}
