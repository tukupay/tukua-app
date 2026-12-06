/**
 * TukuPay checkout statuses the app treats the same everywhere (API, 6 Dec 2026):
 * done = paid / completed / credited; stopped by the payer's TukuPay wallet = wallet_declined,
 * wallet_failed, wallet_expired (show the API's problem / message text as it is).
 */
export const CHECKOUT_DONE = new Set(['paid', 'completed', 'credited']);
export const CHECKOUT_WALLET_STOPPED = new Set(['wallet_declined', 'wallet_failed', 'wallet_expired']);

export function isCheckoutDone(status: unknown): boolean {
  return CHECKOUT_DONE.has(String(status ?? '').toLowerCase());
}

export function isWalletStopped(status: unknown): boolean {
  return CHECKOUT_WALLET_STOPPED.has(String(status ?? '').toLowerCase());
}

/** The API's own words for a stopped checkout (problem, then message, then reason). */
export function checkoutProblem(p: { problem?: unknown; message?: unknown; reason?: unknown } | null | undefined, fallback: string): string {
  for (const v of [p?.problem, p?.message, p?.reason]) if (typeof v === 'string' && v.trim()) return v.trim();
  return fallback;
}
