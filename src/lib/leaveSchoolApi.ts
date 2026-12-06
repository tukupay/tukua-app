/**
 * Leaving a school (owner, 6 Dec 2026): not instant. A request with a reason that takes effect 3 days later unless
 * the school stops it; the person may cancel it while pending.
 *   POST /parents/me/memberships/leave                       { school_id, reason } → the pending request
 *   GET  /parents/me/memberships/leave-requests              { items }
 *   POST /parents/me/memberships/leave-requests/:id/cancel   the cancelled request
 */
import { getNestApiBaseUrl } from './localHost';
import { resolveNestAccessTokenForWebView } from './platformNestAuth';
import { apiError, fetchWithTimeout, messageForStatus, readJsonSafe, unwrapEnvelope } from './apiHttp';

/** Signed-in call to the hosted Nest API (the person's own token). */
export async function nestMeFetch<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = await resolveNestAccessTokenForWebView();
  if (!token) throw new Error('Sign in required');
  const base = getNestApiBaseUrl().replace(/\/$/, '');
  const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${token}` };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetchWithTimeout(`${base}${path.startsWith('/') ? path : `/${path}`}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const json = await readJsonSafe(res);
  if (!res.ok) throw apiError(messageForStatus(res.status, json), { statusCode: res.status });
  return (unwrapEnvelope<T>(json) ?? ({} as T)) as T;
}

export type LeaveRequest = {
  id: string;
  school_id: string;
  school_name?: string | null;
  reason: string;
  status: 'pending' | 'completed' | 'rejected' | 'cancelled';
  effective_at: string;
  days_left?: number;
  decision_note?: string | null;
  created_at: string;
  /** Plain words from the server after asking (e.g. "Request sent. You leave the school on …"). */
  message?: string;
};

/** Ask to leave (reason required). Nothing is removed now. */
export function requestLeaveSchool(schoolId: string, reason: string) {
  return nestMeFetch<LeaveRequest>('/parents/me/memberships/leave', { method: 'POST', body: { school_id: schoolId, reason } });
}

export async function listMyLeaveRequests(): Promise<LeaveRequest[]> {
  const d = await nestMeFetch<{ items?: LeaveRequest[] }>('/parents/me/memberships/leave-requests');
  return Array.isArray(d?.items) ? d.items : [];
}

export function cancelLeaveRequest(id: string) {
  return nestMeFetch<LeaveRequest>(`/parents/me/memberships/leave-requests/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    body: {},
  });
}
