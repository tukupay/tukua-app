/**
 * Bulk SMS on the phone: the same Nest routes as Desk's Bulk SMS page (comms module).
 *   POST /comms/sms/preview   who gets it, SMS parts, token estimate (sends nothing, charges nothing)
 *   POST /comms/sms/send      sends; the sender's own tokens pay (API decides)
 *   POST /comms/sms/ai-draft  AI draft (costs a few tokens)
 *   GET  /comms/tokens/balance, GET /comms/dispatches/:id
 * Roles (API COMMS_ROLES): school_admin, owner, principal, bulk_sms, finance_officer, staff, super_admin.
 */
import { deskFetch } from './deskApi';
import { fetchAdminParents, fetchAdminTeachers } from './adminPortalApi';
import type { PersonHit } from '../components/ui/PersonPicker';

export const COMMS_ROLES = ['school_admin', 'owner', 'principal', 'bulk_sms', 'finance_officer', 'staff', 'super_admin'];

export type SmsRecipientMode = 'all-parents' | 'parents-by-class' | 'all-teachers' | 'all-staff' | 'manual';

export type SmsRequest = {
  recipient_mode: SmsRecipientMode;
  class_id?: string;
  manual_phones?: string;
  message: string;
};

export type SmsPreview = {
  recipient_count: number;
  token_estimate: number;
  segments: number;
  phone_errors: string[];
  demo_recipients: number;
  sample_merged_message: string;
  sample: Array<{ name: string; address: string; class_name?: string }>;
};

export type SmsSendResult = { dispatch_id: string | null; total: number; tokens_used: number; status: string; phone_errors: string[] };

export type SmsDispatchProgress = { total: number; delivered: number; pending: number; status: string };

function data(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && 'data' in (raw as Record<string, unknown>)) {
    const d = (raw as Record<string, unknown>).data;
    if (d && typeof d === 'object') return d as Record<string, unknown>;
  }
  return (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
}

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const strs = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);

export async function previewSms(req: SmsRequest): Promise<SmsPreview> {
  const d = data(await deskFetch<unknown>('/comms/sms/preview', { method: 'POST', body: req, timeoutMs: 45_000 }));
  const list = Array.isArray(d.recipients) ? (d.recipients as Array<Record<string, unknown>>) : [];
  return {
    recipient_count: num(d.recipient_count),
    token_estimate: num(d.token_estimate),
    segments: num(d.segments) || 1,
    phone_errors: strs(d.phone_errors),
    demo_recipients: num(d.demo_recipients),
    sample_merged_message: String(d.sample_merged_message ?? req.message),
    sample: list.slice(0, 50).map((r) => ({
      name: String(r.name ?? ''),
      address: String(r.address ?? ''),
      class_name: r.class_name ? String(r.class_name) : undefined,
    })),
  };
}

export async function sendSms(req: SmsRequest): Promise<SmsSendResult> {
  const d = data(await deskFetch<unknown>('/comms/sms/send', { method: 'POST', body: req, timeoutMs: 60_000 }));
  return {
    dispatch_id: d.dispatch_id ? String(d.dispatch_id) : null,
    total: num(d.total),
    tokens_used: num(d.tokens_used),
    status: String(d.status ?? 'sending'),
    phone_errors: strs(d.phone_errors),
  };
}

export async function draftSmsWithAi(intent: string, classId?: string): Promise<{ message: string; tokens_used: number }> {
  const d = data(
    await deskFetch<unknown>('/comms/sms/ai-draft', {
      method: 'POST',
      body: { intent, ...(classId ? { class_id: classId } : {}) },
      timeoutMs: 60_000,
    }),
  );
  return { message: String(d.message ?? ''), tokens_used: num(d.tokens_used) };
}

export async function fetchSmsTokenBalance(): Promise<number | null> {
  try {
    const d = data(await deskFetch<unknown>('/comms/tokens/balance', { timeoutMs: 15_000 }));
    return d.balance == null ? null : num(d.balance);
  } catch {
    return null;
  }
}

export async function fetchSmsDispatch(id: string): Promise<SmsDispatchProgress | null> {
  const d = data(await deskFetch<unknown>(`/comms/dispatches/${encodeURIComponent(id)}`, { timeoutMs: 20_000 }));
  const p = (d.progress ?? null) as Record<string, unknown> | null;
  if (!p) return null;
  return { total: num(p.total), delivered: num(p.delivered), pending: num(p.pending), status: String(p.status ?? '') };
}

/** Parents and staff with a phone, for "Picked people". `data.phone` carries the number. */
export async function searchSmsPeople(q: string): Promise<PersonHit[]> {
  const [parents, staff] = await Promise.all([
    fetchAdminParents(q, 1, 10).then((r) => r.parents).catch(() => []),
    fetchAdminTeachers(q, 1, 10).then((r) => r.teachers).catch(() => []),
  ]);
  const name = (r: { full_name?: string; first_name?: string; last_name?: string }) =>
    (r.full_name || [r.first_name, r.last_name].filter(Boolean).join(' ') || 'No name').trim();
  const hits: PersonHit[] = [];
  for (const p of parents) {
    if (!p.phone_number) continue;
    const kids = (p.students ?? []).map((s) => s.full_name).filter(Boolean).slice(0, 2).join(', ');
    hits.push({ id: `p:${p.id}`, name: name(p), subtitle: ['Parent', kids || null, p.phone_number].filter(Boolean).join(' · '), data: { phone: p.phone_number } });
  }
  for (const t of staff) {
    if (!t.phone_number) continue;
    hits.push({ id: `t:${t.id}`, name: name(t), subtitle: ['Staff', t.phone_number].join(' · '), data: { phone: t.phone_number } });
  }
  return hits;
}

/** GSM-7 text: 160 a part (153 when split); anything else (emoji, curly quotes…): 70 (67). */
const GSM = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà^{}\\[~\]|€]*$/;
export function smsParts(text: string): { chars: number; parts: number; perPart: number; unicode: boolean } {
  const unicode = !GSM.test(text);
  const chars = unicode ? Array.from(text).length : text.length + (text.match(/[\^{}\\[~\]|€]/g)?.length ?? 0);
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  const parts = chars === 0 ? 0 : chars <= single ? 1 : Math.ceil(chars / multi);
  return { chars, parts, perPart: parts > 1 ? multi : single, unicode };
}
