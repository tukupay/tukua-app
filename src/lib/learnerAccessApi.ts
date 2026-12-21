/**
 * Per-learner access (owner, 2026-11-29: "the parents' side is where the money is"). Each learner has a
 * subscription (termly or yearly) and tokens; while it is not active, that learner's school modules show
 * locked with "Subscribe for {name}". Either a parent or the learner can pay.
 *
 * Contract (Nest API, built by the API side):
 *   GET /parent-app/learners/:learnerId/access
 *       → { active, plan: 'termly'|'yearly'|null, expires_at, tokens_balance, tokens_expire_at, can_pay }
 *   GET /parent-app/visibility?learnerId=
 *       → { parent: { fees, exams, attendance, discipline, timetable, … : boolean }, student: { … } }
 *
 * Graceful fallback: an API without these routes (404), a network error or a 5xx never locks anything:
 * access reads as active and every module stays visible, exactly as before.
 *
 * Paying uses the same TukuPay route as tokens (POST /tokens/buy, Tukua's token paypoint on TukuPay), with
 * `for: 'learner'`: an M-Pesa prompt (mode prompt) or TukuPay's hosted checkout page (mode hosted, checkout_url).
 * No new payment path, and no token ever goes into a URL.
 */
import { deskFetch } from './deskApi';
import { resolveNestAccessTokenForWebView, recoverPlatformTokenAfter401 } from './platformNestAuth';
import { tokenPurchaseStatus } from './platformAuthApi';
import { getNestApiBaseUrl } from './localHost';
import { fetchWithTimeout, readJsonSafe } from './apiHttp';
import { mpesaMsisdn } from './phoneUtils';
import { checkoutProblem, isCheckoutDone, isWalletStopped } from './checkoutStatus';

export type LearnerPlan = 'termly' | 'yearly';

export type LearnerAccess = {
  active: boolean;
  plan: LearnerPlan | null;
  expires_at: string | null;
  tokens_balance: number | null;
  tokens_expire_at: string | null;
  can_pay: boolean;
  /** The school pays for the app on its fee invoices (15 Dec 2026): "Paid by your school", no checkout. */
  paid_by_school: boolean;
  /**
   * "Subscribed" (15 Dec 2026; not the same as active): the caller's plan for this learner ("Subscribed until 30 Apr" /
   * "Not subscribed"), the school's paid package, and whether the 8-4-4 / CBC courses are free (both subscribed).
   * Null labels when the API does not say yet.
   */
  plan_label: string | null;
  plan_subscribed: boolean | null;
  school_label: string | null;
  school_subscribed: boolean | null;
  curriculum_free: boolean;
  /** False when the API has no access route yet (or could not be reached): nothing is locked. */
  known: boolean;
};

/** Module switches per audience. A missing key means "on". */
export type LearnerVisibility = {
  parent: Record<string, boolean>;
  student: Record<string, boolean>;
  known: boolean;
};

export const OPEN_ACCESS: LearnerAccess = {
  active: true,
  plan: null,
  expires_at: null,
  tokens_balance: null,
  tokens_expire_at: null,
  can_pay: false,
  paid_by_school: false,
  plan_label: null,
  plan_subscribed: null,
  school_label: null,
  school_subscribed: null,
  curriculum_free: false,
  known: false,
};

export const ALL_VISIBLE: LearnerVisibility = { parent: {}, student: {}, known: false };

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function numOrNull(v: unknown): number | null {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) ? n : null;
}

function flags(v: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === 'boolean') out[k.toLowerCase()] = val;
  }
  return out;
}

/** Parse the access answer; anything unreadable reads as open (never lock on a bad answer). */
export function parseLearnerAccess(raw: unknown): LearnerAccess {
  if (!raw || typeof raw !== 'object') return OPEN_ACCESS;
  const r = raw as Record<string, unknown>;
  if (typeof r.active !== 'boolean') return OPEN_ACCESS;
  const plan = r.plan === 'termly' || r.plan === 'yearly' ? r.plan : null;
  const sub = r.subscription && typeof r.subscription === 'object' ? (r.subscription as Record<string, unknown>) : null;
  const part = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null);
  const planSub = part(sub?.plan);
  const schoolSub = part(sub?.school);
  return {
    active: r.active,
    plan,
    expires_at: str(r.expires_at),
    tokens_balance: numOrNull(r.tokens_balance),
    tokens_expire_at: str(r.tokens_expire_at),
    can_pay: r.can_pay !== false && r.paid_by_school !== true,
    paid_by_school: r.paid_by_school === true,
    plan_label: str(planSub?.label),
    plan_subscribed: typeof planSub?.subscribed === 'boolean' ? planSub.subscribed : null,
    school_label: str(schoolSub?.label),
    school_subscribed: typeof schoolSub?.subscribed === 'boolean' ? schoolSub.subscribed : null,
    curriculum_free: sub?.curriculum_free === true,
    known: true,
  };
}

export function parseLearnerVisibility(raw: unknown): LearnerVisibility {
  if (!raw || typeof raw !== 'object') return ALL_VISIBLE;
  const r = raw as Record<string, unknown>;
  return { parent: flags(r.parent), student: flags(r.student), known: true };
}

export async function fetchLearnerAccess(learnerId: string): Promise<LearnerAccess> {
  try {
    const data = await deskFetch<unknown>(`/parent-app/learners/${encodeURIComponent(learnerId)}/access`, {
      expectStatus: [404],
      timeoutMs: 12_000,
    });
    return parseLearnerAccess(data);
  } catch {
    // 404 (route not live yet), offline or a server error: do not lock the learner's modules.
    return OPEN_ACCESS;
  }
}

export async function fetchLearnerVisibility(learnerId: string): Promise<LearnerVisibility> {
  try {
    const data = await deskFetch<unknown>(`/parent-app/visibility?learnerId=${encodeURIComponent(learnerId)}`, {
      expectStatus: [404],
      timeoutMs: 12_000,
    });
    return parseLearnerVisibility(data);
  } catch {
    return ALL_VISIBLE;
  }
}

/**
 * Dashboard tile id → visibility key. Tiles not listed here are never hidden by visibility (account, wallet,
 * courses, AI, join school).
 */
export const ACTION_VISIBILITY_KEY: Record<string, string> = {
  courses: 'elearning',
  learn: 'elearning',
  reports: 'reports',
  'school-fees': 'fees',
  fees: 'fees',
  'pocket-money': 'pocket_money',
  assessments: 'exams',
  'my-grades': 'exams',
  'my-assignments': 'assignments',
  'my-discipline': 'discipline',
  'school-events': 'events',
  grades: 'exams',
  'exam-results': 'exams',
  attendance: 'attendance',
  'my-attendance': 'attendance',
  discipline: 'discipline',
  timetable: 'timetable',
  'my-timetable': 'timetable',
  transport: 'transport',
  events: 'events',
  teachers: 'teachers',
  meetings: 'meetings',
  clubs: 'clubs',
  library: 'library',
  bursary: 'bursary',
  assignments: 'assignments',
};

/**
 * Tiles that show a learner's own school records: locked while that learner's access is not active. Paying
 * fees, the wallet, courses, AI and account tiles stay open (a parent can always pay the school).
 */
export const LEARNER_GATED_ACTIONS = new Set<string>([
  'assessments',
  'my-grades',
  'my-assignments',
  'my-discipline',
  'school-events',
  'grades',
  'exam-results',
  'attendance',
  'my-attendance',
  'discipline',
  'timetable',
  'my-timetable',
  'transport',
  'events',
  'teachers',
  'meetings',
  'clubs',
  'library',
  'assignments',
  'pocket-money',
]);

export function isActionHidden(actionId: string, vis: LearnerVisibility, audience: 'parent' | 'student'): boolean {
  const key = ACTION_VISIBILITY_KEY[actionId];
  if (!key) return false;
  return vis[audience][key] === false;
}

export function isActionLocked(actionId: string, access: LearnerAccess): boolean {
  return access.known && !access.active && LEARNER_GATED_ACTIONS.has(actionId);
}

/** "Active until 12 Apr 2027" style line; null when there is no date. */
export function accessUntilText(access: LearnerAccess): string | null {
  if (!access.expires_at) return null;
  const d = new Date(access.expires_at);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ─── Paying (same TukuPay token route as top-ups) ─────────────────────────────────────────────────

export type LearnerQuote = { amount_kes: number | null; charges_text: string | null; tokens: number | null };

export type LearnerBuyResult =
  | { kind: 'prompt'; purchaseId: string }
  | { kind: 'hosted'; checkoutUrl: string; purchaseId: string | null };

export class LearnerPayError extends Error {
  constructor(
    message: string,
    public code?: string,
    public status?: number,
  ) {
    super(message);
  }
}

async function bearer(): Promise<string> {
  const t = await resolveNestAccessTokenForWebView().catch(() => null);
  if (!t) throw new LearnerPayError('Your session has ended. Sign in again, then retry.', 'auth_required', 401);
  return t;
}

/** POST to the Nest API with the sign-in token in the header (never in the URL); one retry after a 401. */
async function nestPostAuthed(path: string, body: unknown): Promise<{ status: number; json: any }> {
  const url = `${getNestApiBaseUrl().replace(/\/$/, '')}${path}`;
  const send = async (token: string) => {
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      },
      25_000,
    );
    return { status: res.status, json: await readJsonSafe(res) };
  };
  const token = await bearer();
  let out;
  try {
    out = await send(token);
  } catch {
    throw new LearnerPayError('No connection to Tukua. Check your internet and try again.', 'network', 0);
  }
  if (out.status === 401) {
    const next = await recoverPlatformTokenAfter401(token).catch(() => null);
    if (next && next !== token) out = await send(next);
  }
  return out;
}

function dataOf(json: any): any {
  return json && typeof json === 'object' && 'data' in json ? json.data : json;
}

function messageOf(json: any, fallback: string): string {
  const m = json?.message ?? json?.error?.message;
  return typeof m === 'string' && m.trim() ? m.trim() : fallback;
}

/** The price and TukuPay's charge line for a plan (the API prices it); nulls when it cannot say. */
export async function quoteLearnerPlan(learnerId: string, plan: LearnerPlan): Promise<LearnerQuote> {
  try {
    const { status, json } = await nestPostAuthed('/tokens/quote', { for: 'learner', learner_id: learnerId, plan });
    if (status < 200 || status >= 300) return { amount_kes: null, charges_text: null, tokens: null };
    const d = dataOf(json) || {};
    return {
      amount_kes: numOrNull(d.total_kes ?? d.amount_kes),
      charges_text: str(d.charges_text),
      tokens: numOrNull(d.tokens),
    };
  } catch {
    return { amount_kes: null, charges_text: null, tokens: null };
  }
}

/**
 * Start paying a learner's plan. With a phone: an M-Pesa prompt to that phone (the payer approves with their
 * own PIN). Without one: TukuPay's hosted checkout page (opened in the browser; no token in the link).
 */
export async function buyLearnerPlan(opts: {
  learnerId: string;
  plan: LearnerPlan;
  phone?: string | null;
}): Promise<LearnerBuyResult> {
  const phone = opts.phone ? mpesaMsisdn(opts.phone) : null;
  if (opts.phone && !phone) throw new LearnerPayError('Enter a valid M-Pesa number, e.g. 0712 345 678.', 'invalid_phone');
  const body: Record<string, unknown> = {
    for: 'learner',
    learner_id: opts.learnerId,
    plan: opts.plan,
    mode: phone ? 'prompt' : 'hosted',
  };
  if (phone) body.phone = phone;
  const { status, json } = await nestPostAuthed('/tokens/buy', body);
  if (status === 401 || status === 403) {
    throw new LearnerPayError(messageOf(json, 'Your session has ended. Sign in again, then retry.'), 'auth_required', status);
  }
  if (status === 404 || status === 400) {
    throw new LearnerPayError(
      messageOf(json, 'Paying for a learner is not open yet. Please try again soon.'),
      'not_available',
      status,
    );
  }
  if (status < 200 || status >= 300) {
    throw new LearnerPayError(messageOf(json, 'Could not start the payment. Try again.'), 'failed', status);
  }
  const d = dataOf(json) || {};
  const purchaseId = str(d.purchase_id);
  const checkoutUrl = str(d.checkout_url);
  if (phone && purchaseId) return { kind: 'prompt', purchaseId };
  if (checkoutUrl) return { kind: 'hosted', checkoutUrl, purchaseId };
  if (purchaseId) return { kind: 'prompt', purchaseId };
  throw new LearnerPayError('TukuPay did not confirm the payment. Try again.', 'no_purchase');
}

/** One check of a purchase: 'pending' | 'paid' | 'failed' (with the reason). */
export async function learnerPurchaseState(purchaseId: string): Promise<{ state: 'pending' | 'paid' | 'failed'; message?: string }> {
  try {
    const token = await bearer();
    const res = await tokenPurchaseStatus(purchaseId, token);
    if (!res.ok) return { state: 'pending' };
    const p = (res.data || {}) as Record<string, unknown>;
    const raw = String(p.status || '').toLowerCase();
    if (isCheckoutDone(raw)) return { state: 'paid' };
    if (isWalletStopped(raw)) return { state: 'failed', message: checkoutProblem(p, 'The payment was stopped in TukuPay. Nothing was taken.') };
    if (raw === 'failed' || raw === 'expired' || raw === 'amount_mismatch') {
      return { state: 'failed', message: str(p.problem) ?? undefined };
    }
    return { state: 'pending' };
  } catch {
    return { state: 'pending' };
  }
}
