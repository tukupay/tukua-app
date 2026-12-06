/**
 * The person's connected AI assistants in a few words for the "AI assistants" quick-access tile (owner, 6 Dec 2026:
 * "connected MCPs appear in quick access"): "Claude · ChatGPT", "3 connected", or null (none, or it could not be read:
 * the tile then shows plain).
 *
 * Cheap: one GET /mcp/sessions/mine when the dashboard comes into focus, at most once a minute, shared by every
 * caller; failures are silent.
 */
import { useEffect, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { listMyAssistants, type ConnectedAssistant } from './aiAssistantsApi';

const TTL_MS = 60_000;
let last: { at: number; key: string; p: Promise<string | null> } | null = null;

export function assistantsLabel(items: ConnectedAssistant[]): string | null {
  const names: string[] = [];
  for (const a of items) {
    if (a.status !== 'active') continue;
    const n = String(a.assistant?.label || a.client_name || '').trim();
    if (n && !names.includes(n)) names.push(n);
  }
  if (names.length === 0) return null;
  if (names.length <= 2) return names.join(' · ');
  return `${names.length} connected`;
}

function load(key: string): Promise<string | null> {
  if (last && last.key === key && Date.now() - last.at < TTL_MS) return last.p;
  const p = listMyAssistants()
    .then((d) => assistantsLabel(d.items))
    .catch(() => null);
  last = { at: Date.now(), key, p };
  return p;
}

/** `enabled` false (signed out / no token) keeps it null. `key` separates people (e.g. the user id). */
export function useConnectedAssistantsLabel(enabled: boolean, key: string): string | null {
  const focused = useIsFocused();
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) {
      setLabel(null);
      return;
    }
    if (!focused) return;
    let gone = false;
    void load(key).then((l) => {
      if (!gone) setLabel(l);
    });
    return () => {
      gone = true;
    };
  }, [enabled, focused, key]);
  return label;
}
