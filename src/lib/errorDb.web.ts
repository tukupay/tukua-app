/** Web build: no SQLite error store (the web logs its own errors, web/src/lib/errorLogger.ts). */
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
export function insertErrorRow(_row: Omit<ErrorRow, 'id' | 'synced_at'>): void {}
export function unsyncedErrorRows(_limit: number): ErrorRow[] {
  return [];
}
export function markErrorRowsSynced(_ids: number[]): void {}
export function pruneErrorRows(): void {}
