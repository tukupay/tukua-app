import type { FeeQuote } from './payFeesApi';

// The provider total already includes any payer fees. Never add them again.
export function feeSummary(q: FeeQuote | null, amount: string) {
  if (!q || q.problem || Number(amount) < 10 || Number(amount) !== Number(q.amount_kes)
      || !Number.isFinite(Number(q.total_kes)) || Number(q.total_kes) < Number(amount)) return null;
  const bank = q.charges?.charges_paid_by === 'you' ? 0 : Number(q.charges?.bank_charges ?? q.bank_app_charge_kes ?? 0);
  const app = Number(q.tukua_charge_kes ?? q.charges?.app_fee ?? 0);
  return { bank, app, total: Number(q.total_kes), estimated: q.charges?.available === false };
}
