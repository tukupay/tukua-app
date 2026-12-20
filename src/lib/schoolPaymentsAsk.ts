import { deskFetch } from './deskApi';

/**
 * "<School> hasn't activated online payments yet" + "Ask the school to activate" (owner, 15 Dec 2026).
 * API: desktop/packages/api/src/modules/school-payments-ask (GET /parents/me/school-payments,
 * POST /parents/me/school-payments/ask-activate). The ask emails the school's admins and costs the parent tokens.
 */

export type SchoolAskQuote = {
  tokens: number;
  balance: number;
  enough: boolean;
  asked_at: string | null;
  next_ask_at: string | null;
  can_ask: boolean;
};

export type SchoolPaymentsStatus = {
  student_id?: string;
  school_id?: string;
  school_name: string;
  active: boolean;
  reason: 'not_verified' | 'not_connected' | 'no_fees_paypoint' | null;
  message: string | null;
  /** The school's number to dial and to read (null: the school gave no usable one). */
  phone?: string | null;
  phone_display?: string | null;
  ask: SchoolAskQuote | null;
};

export type SchoolAskResult = Partial<SchoolAskQuote> & {
  school_name?: string;
  active?: boolean;
  sent: boolean;
  tokens_used?: number;
};

/** Refusal codes of the payment routes that mean the school has not activated online payments. */
export const PAYMENTS_OFF_CODES = new Set([
  'school_not_verified',
  'tukupay_not_connected',
  'tukupay_paypoint_missing',
  'not_connected',
  'no_paypoint',
]);

export function fetchSchoolPaymentsStatus(studentId?: string | null) {
  const q = studentId ? `?student_id=${encodeURIComponent(studentId)}` : '';
  return deskFetch<SchoolPaymentsStatus>(`/parents/me/school-payments${q}`);
}

/** Without confirm: the cost only. With confirm: the email goes and the tokens are taken. */
export function askSchoolToActivate(studentId: string | null | undefined, confirm: boolean) {
  return deskFetch<SchoolAskResult>('/parents/me/school-payments/ask-activate', {
    method: 'POST',
    body: { student_id: studentId ?? undefined, confirm },
  });
}

/** The line shown when the school's payments are off. */
export function paymentsOffLine(schoolName?: string | null): string {
  const name = String(schoolName ?? '').trim() || 'Your school';
  return `${name} is in the process of setting up online payments.`;
}
