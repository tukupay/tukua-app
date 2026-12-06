/**
 * Connected AI assistants (Profile → Security → Connected AI assistants), Tukua's copy of TukuPay's "Apps with access".
 *   GET    /mcp/sessions/mine             { items, mcp_url }: my assistants (last 30 days) with their permissions in words
 *   PATCH  /mcp/sessions/mine/:id         { scopes }: keep only some permissions (never adds one)
 *   DELETE /mcp/sessions/mine/:id         remove one;  DELETE /mcp/sessions/mine  remove all
 *   GET    /mcp/school?school_id=         school admin: the school's AI assistants switch
 *   PUT    /mcp/school?school_id=         { enabled, accept_terms }: turn it on (terms) or off (ends every session)
 */
import { nestMeFetch } from './leaveSchoolApi';

export type AssistantPermission = { scope: string; group: 'read' | 'change' | 'send' | 'money' | string; title: string; words: string };

export type ConnectedAssistant = {
  id: string;
  assistant: { label: string; icon: string };
  client_name: string;
  school_id: string;
  school_name?: string | null;
  role: string;
  scopes: string[];
  permissions: AssistantPermission[];
  created_at: string;
  last_used_at: string | null;
  uses: number;
  renews_until: string | null;
  status: 'active' | 'expired' | 'ended';
  ended_reason: string | null;
};

export async function listMyAssistants(): Promise<{ items: ConnectedAssistant[]; mcp_url: string | null }> {
  const d = await nestMeFetch<{ items?: ConnectedAssistant[]; mcp_url?: string }>('/mcp/sessions/mine');
  return { items: Array.isArray(d?.items) ? d.items : [], mcp_url: d?.mcp_url ?? null };
}

export function limitAssistant(id: string, scopes: string[]) {
  return nestMeFetch<ConnectedAssistant>(`/mcp/sessions/mine/${encodeURIComponent(id)}`, { method: 'PATCH', body: { scopes } });
}

export function removeAssistant(id: string) {
  return nestMeFetch<{ ended: number }>(`/mcp/sessions/mine/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function removeAllAssistants() {
  return nestMeFetch<{ ended: number }>('/mcp/sessions/mine', { method: 'DELETE' });
}

export type SchoolAssistantsSwitch = {
  school: { id: string; name: string };
  mcp: { enabled: boolean };
  terms: string;
  terms_version: string | number;
  active_sessions: number;
};

/** School admin only (the API answers 403 for anyone else). */
export function getSchoolAssistantsSwitch(schoolId: string) {
  return nestMeFetch<SchoolAssistantsSwitch>(`/mcp/school?school_id=${encodeURIComponent(schoolId)}`);
}

export function setSchoolAssistantsSwitch(schoolId: string, enabled: boolean) {
  return nestMeFetch<{ mcp: { enabled: boolean }; sessions_ended: number }>(`/mcp/school?school_id=${encodeURIComponent(schoolId)}`, {
    method: 'PUT',
    body: enabled ? { enabled: true, accept_terms: true } : { enabled: false },
  });
}
