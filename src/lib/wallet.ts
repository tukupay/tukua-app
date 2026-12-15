/**
 * Wallet helpers — Nest REST only (no tukupay-proxy edge, no /platform/edge).
 * Balance: GET /platform/me/balances (token balance).
 * Top-up: POST /payments/mpesa/stk.
 */
import { getNestApiBaseUrl } from './localHost';
import { mpesaCheckStatus, mpesaStk, tokenPackages, tokenPurchaseStatus, tokenQuote, tokensBuyPrompt } from './platformAuthApi';
import { recoverPlatformTokenAfter401, resolveNestAccessTokenForWebView } from './platformNestAuth';
import { mpesaMsisdn } from './phoneUtils';
import { fetchWithTimeout } from './apiHttp';
import { checkoutProblem, isCheckoutDone, isWalletStopped } from './checkoutStatus';

export type Wallet = {
  id: number;
  name: string | null;
  wallet_type: string;
  balance: number;
  currency: string;
  is_active: boolean;
  is_primary: boolean;
  is_tukupay_wallet: boolean;
  alias: string;
};

async function nestAuthedGet<T>(path: string, accessToken?: string): Promise<T> {
  const token = accessToken || (await resolveNestAccessTokenForWebView());
  if (!token) throw new Error('Sign in required');
  const base = getNestApiBaseUrl().replace(/\/$/, '');
  const res = await fetchWithTimeout(`${base}${path.startsWith('/') ? path : `/${path}`}`, {
    method: 'GET',
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      (typeof json?.message === 'string' && json.message) ||
      (typeof json?.error === 'string' && json.error) ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }
  if (json && typeof json === 'object' && 'data' in json) {
    return (json as { data: T }).data;
  }
  return json as T;
}

/**
 * List wallets via Nest.
 * Prefers `/platform/me/balances` (platform token balance).
 * School collection wallets (`/accounts/wallets`) require finance roles — tried next.
 * TukuPay edge proxy is retired — never call `/platform/edge`.
 */
export async function listWallets(accessToken?: string): Promise<Wallet[]> {
  const token = accessToken || (await resolveNestAccessTokenForWebView());
  if (!token) throw new Error('Please sign in again.');

  // 1) Platform token balance (always available for signed-in Nest users).
  try {
    const data = await nestAuthedGet<{
      balance?: { balance?: number; monthly_grant_amount?: number; user_id?: string };
    }>('/platform/me/balances?limit=40', token);
    const bal = Number(data?.balance?.balance ?? 0) || 0;
    return [
      {
        id: 1,
        name: 'Tukua balance',
        wallet_type: 'tokens',
        balance: bal,
        currency: 'KES',
        is_active: true,
        is_primary: true,
        is_tukupay_wallet: false,
        alias: 'tukua',
      },
    ];
  } catch (e) {
    // Continue to school wallets / clear error
    const balErr = e instanceof Error ? e.message : String(e);

    // 2) School collection wallets (finance / bursar).
    try {
      const data = await nestAuthedGet<{
        wallets?: Array<Record<string, unknown>>;
      }>('/accounts/wallets', token);
      const rows = Array.isArray(data?.wallets) ? data.wallets : [];
      if (rows.length) {
        return rows.map((w, i) => ({
          id: Number(w.id ?? i + 1) || i + 1,
          name: (w.display_name as string) || (w.name as string) || 'School wallet',
          wallet_type: String(w.purpose || w.wallet_type || 'collection'),
          balance: Number(w.balance ?? 0) || 0,
          currency: String(w.currency || 'KES'),
          is_active: w.is_active !== false,
          is_primary: Boolean(w.is_primary) || i === 0,
          is_tukupay_wallet: Boolean(w.tukupay_wallet_id || w.is_tukupay_wallet),
          alias: String(w.alias || w.purpose || 'wallet'),
        }));
      }
    } catch {
      /* not a finance user or route unavailable */
    }

    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.warn('[wallet] balances failed (/platform/me/balances, /accounts/wallets):', balErr);
    }
    throw new Error('We could not load your balance. Check your connection and try again.');
  }
}

export function totalSavings(wallets: Wallet[]) {
  return wallets.reduce((sum, w) => sum + (w.balance ?? 0), 0);
}

/**
 * Token prices come from the API (POST /tokens/quote), never from a number in the app (2026-11-29: the old
 * 950-per-1M default and KES 50-500 presets were wrong: the API minimum is KES 950 and parents pay 2,450 per 1M).
 * While the price is unknown the app shows no estimate and no presets; the API's own answer (minimum, tokens)
 * is what the person sees.
 */
export type TokenPricing = { pricePer1mKes: number; minKes: number; vatPct: number; rateType: string | null };

/** @deprecated Do not show it: kept only so old imports compile. Use {@link useTokenPricing}. */
export const DEFAULT_PRICE_PER_1M_KES = 0;

/** @deprecated No fixed presets any more: {@link topUpPresets} from the API's minimum. */
export const TOPUP_PRESETS: readonly number[] = [];

/** @deprecated The minimum comes from the API ({@link TokenPricing.minKes}). */
export const MIN_TOPUP_KES = 0;

/** Tokens a base amount buys at `pricePer1mKes` (the API's formula); 0 when the price is unknown. */
export function tokensFromKes(amountKes: number, pricePer1mKes: number = DEFAULT_PRICE_PER_1M_KES): number {
  if (!amountKes || !pricePer1mKes || pricePer1mKes <= 0) return 0;
  return Math.floor((amountKes / pricePer1mKes) * 1_000_000);
}

/** Quick amounts from the API's minimum: the minimum, then 2x, 5x and 10x it. */
export function topUpPresets(pricing: TokenPricing | null): number[] {
  if (!pricing || !(pricing.minKes > 0)) return [];
  return [1, 2, 5, 10].map((m) => pricing.minKes * m);
}

let pricingCache: { at: number; value: TokenPricing } | null = null;
const PRICING_TTL_MS = 10 * 60_000;
/** A probe amount well above any minimum and far below TukuPay's per-payment cap. */
const PRICING_PROBE_KES = 20_000;

/** This person's token price and minimum, from POST /tokens/quote (cached 10 min). Null when unknown. */
export async function fetchTokenPricing(force = false): Promise<TokenPricing | null> {
  if (!force && pricingCache && Date.now() - pricingCache.at < PRICING_TTL_MS) return pricingCache.value;
  try {
    const r = await withPaymentAuth((bearer) => tokenQuote(PRICING_PROBE_KES, bearer));
    if (!r.ok) return null;
    const d = (r.data || {}) as Record<string, unknown>;
    const price = Number(d.price_per_1m_kes);
    const min = Number(d.min_kes);
    if (!(price > 0) || !(min > 0)) return null;
    const value: TokenPricing = {
      pricePer1mKes: price,
      minKes: Math.round(min),
      vatPct: Number(d.vat_pct) || 0,
      rateType: typeof d.rate_type === 'string' ? d.rate_type : null,
    };
    pricingCache = { at: Date.now(), value };
    return value;
  } catch {
    return null;
  }
}

/** One package card (GET /tokens/packages). */
export type TokenPackage = {
  kind: 'term' | 'year';
  label: string;
  kes: number;
  tokens: number;
  valid_until: string;
  until_label: string;
  period_label: string;
};
export type TokenPackages = { line: string; minimum_kes: number; packages: TokenPackage[] };

/** The term and year packages for me (owner, 15 Dec 2026). Null when unknown. */
export async function fetchTokenPackages(): Promise<TokenPackages | null> {
  try {
    const r = await withPaymentAuth((bearer) => tokenPackages(bearer));
    if (!r.ok) return null;
    const d = (r.data || {}) as Partial<TokenPackages>;
    if (!Array.isArray(d.packages) || !d.packages.length) return null;
    return { line: String(d.line || '1,000,000 tokens = KES 1,000'), minimum_kes: Number(d.minimum_kes) || 0, packages: d.packages as TokenPackage[] };
  } catch {
    return null;
  }
}

/** Thrown by {@link topUpViaMpesa} with a message that is safe to show as-is. */
export class MpesaTopUpError extends Error {
  readonly code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = 'MpesaTopUpError';
    this.code = code;
  }
}

/** Kept here so existing `mpesaMsisdn` imports from wallet keep working (lives in phoneUtils). */
export { mpesaMsisdn };

const SESSION_ENDED = 'Your session has ended. Sign in again, then retry the top-up.';

/**
 * The Nest JWT for payment calls. `/payments/mpesa/stk` and `/payments/mpesa/status` refuse a call
 * without one (401 "Authentication required") — sending none is what made every in-app top-up fail.
 */
async function paymentBearer(): Promise<string> {
  const token = await resolveNestAccessTokenForWebView().catch(() => null);
  if (!token) throw new MpesaTopUpError(SESSION_ENDED, 'auth_required');
  return token;
}

type NestPostResult = Awaited<ReturnType<typeof mpesaStk>>;

/** Call with the Bearer token; on a 401 refresh the token once and retry (a 401 never sent a prompt). */
async function withPaymentAuth(call: (bearer: string) => Promise<NestPostResult>): Promise<NestPostResult> {
  const token = await paymentBearer();
  const first = await call(token);
  if (first.status !== 401) return first;
  const next = await recoverPlatformTokenAfter401(token).catch(() => null);
  if (!next || next === token) return first;
  return call(next);
}

/** A purchase id from topUpViaMpesa (Tukua's token paypoint on TukuPay), told apart from an old M-Pesa checkout id. */
const PURCHASE_PREFIX = 'tok:';

/**
 * Buy your own Tukua tokens (owner, 18 Nov 2026): an M-Pesa prompt through TukuPay on Tukua's token paypoint
 * (POST /tokens/buy, mode prompt), never Tukua's own internal M-Pesa. `amount` is KES before VAT (the API adds VAT and
 * works out the tokens); the tokens are added once, by the API, after TukuPay says it was paid. Answers a
 * `checkout_request_id` for {@link pollMpesaTopUpStatus} (a purchase reference) and the tokens the purchase buys.
 * Purposes other than 'tokens' (a gift, the first-activation fee) keep the old prompt for now.
 * Throws {@link MpesaTopUpError} with a user-facing message. */
export async function topUpViaMpesa(body: {
  phone_number: string;
  amount: number;
  user_id?: string;
  tokens?: number;
  purpose?: string;
  description?: string;
  account_reference?: string;
  metadata?: Record<string, unknown>;
  /** A term / year package (owner, 15 Dec 2026): the API prices it. */
  package?: 'term' | 'year';
}): Promise<{ checkout_request_id: string; tokens: number }> {
  const phone = mpesaMsisdn(String(body.phone_number || ''));
  if (!phone) throw new MpesaTopUpError('Enter a valid M-Pesa number, e.g. 0712 345 678.', 'invalid_phone');
  const amount = Math.round(Number(body.amount));
  if (!(amount >= 1)) throw new MpesaTopUpError('Enter an amount of at least KES 1.', 'invalid_amount');
  const tokens = body.tokens != null ? Math.max(0, Math.floor(body.tokens)) : tokensFromKes(amount);

  if (!body.purpose || body.purpose === 'tokens') {
    const bought = await withPaymentAuth((bearer) => tokensBuyPrompt({ amount_kes: amount, phone, ...(body.package ? { package: body.package } : {}) }, bearer));
    if (!bought.ok) {
      if (bought.status === 401 || bought.status === 403) throw new MpesaTopUpError(SESSION_ENDED, 'auth_required');
      if (bought.status === 0) throw new MpesaTopUpError('No connection to Tukua. Check your internet and try again.', bought.error);
      throw new MpesaTopUpError(bought.message || 'Could not start the M-Pesa payment. Try again.', bought.error);
    }
    const d = (bought.data || {}) as { purchase_id?: string; tokens?: number };
    if (!d.purchase_id) throw new MpesaTopUpError('M-Pesa did not confirm the prompt. Try again.', 'no_checkout_id');
    return { checkout_request_id: `${PURCHASE_PREFIX}${d.purchase_id}`, tokens: Number(d.tokens) || tokens };
  }

  const res = await withPaymentAuth((bearer) =>
    mpesaStk(
      {
        phone_number: phone,
        amount,
        user_id: body.user_id,
        tokens,
        purpose: body.purpose || 'tokens',
        description: body.description || (tokens > 0 ? `${tokens.toLocaleString()} Tukua tokens` : 'Tukua tokens'),
        account_reference: body.account_reference,
        metadata: body.metadata,
      },
      bearer,
    ),
  );
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new MpesaTopUpError(SESSION_ENDED, 'auth_required');
    if (res.status === 0) {
      throw new MpesaTopUpError(
        res.error === 'timeout'
          ? 'M-Pesa is slow to answer. If a prompt reaches your phone, finish it there; otherwise try again in a minute.'
          : 'No connection to Tukua. Check your internet and try again.',
        res.error,
      );
    }
    throw new MpesaTopUpError(res.message || 'Could not start the M-Pesa payment. Try again.', res.error);
  }
  const data = (res.data || {}) as { checkout_request_id?: string; data?: { checkout_request_id?: string } };
  const checkoutRequestId = String(data.checkout_request_id || data.data?.checkout_request_id || '');
  if (!checkoutRequestId) throw new MpesaTopUpError('M-Pesa did not confirm the prompt. Try again.', 'no_checkout_id');
  return { checkout_request_id: checkoutRequestId, tokens };
}

export type MpesaTopUpStatus = {
  status: 'pending' | 'completed' | 'failed' | 'cancelled' | 'unknown';
  tokens?: number;
  mpesa_receipt?: string;
  message?: string;
};

function normaliseStatus(raw: string, resultCode: unknown): MpesaTopUpStatus['status'] {
  const s = raw.toLowerCase();
  if (isCheckoutDone(s)) return 'completed';
  if (isWalletStopped(s)) return 'failed';
  if (s === 'cancelled' || (s === 'failed' && Number(resultCode) === 1032)) return 'cancelled';
  if (s === 'failed' || s === 'timeout' || s === 'expired') return 'failed';
  if (s === 'pending') return 'pending';
  return 'unknown';
}

/** TukuPay's own charge line for a top-up of `amountKes` (before VAT), or "Charges are shown on the M-Pesa prompt". */
export async function topUpChargesText(amountKes: number): Promise<string> {
  try {
    const r = await withPaymentAuth((bearer) => tokenQuote(amountKes, bearer));
    const t = String(((r.data || {}) as { charges_text?: unknown }).charges_text || '').trim();
    return r.ok && t ? t : 'Charges are shown on the M-Pesa prompt';
  } catch {
    return 'Charges are shown on the M-Pesa prompt';
  }
}

/** Poll a checkout request until it resolves, or maxAttempts is hit (default 5s interval, 3 min).
 * Never throws: network blips and token refreshes keep polling; the end of the wait is `unknown`. */
export async function pollMpesaTopUpStatus(
  checkoutRequestId: string,
  opts?: {
    intervalMs?: number;
    maxAttempts?: number;
    onTick?: (status: MpesaTopUpStatus) => void;
    /** Return true to stop polling (screen closed). */
    isCancelled?: () => boolean;
  },
): Promise<MpesaTopUpStatus> {
  const intervalMs = opts?.intervalMs ?? 5000;
  const maxAttempts = opts?.maxAttempts ?? 36;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    // The prompt takes a few seconds to reach the phone: wait first, then ask.
    await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? Math.min(intervalMs, 4000) : intervalMs));
    if (opts?.isCancelled?.()) break;
    let res: NestPostResult;
    const purchaseId = checkoutRequestId.startsWith(PURCHASE_PREFIX) ? checkoutRequestId.slice(PURCHASE_PREFIX.length) : '';
    try {
      res = await withPaymentAuth((bearer) => (purchaseId ? tokenPurchaseStatus(purchaseId, bearer) : mpesaCheckStatus(checkoutRequestId, bearer)));
    } catch {
      continue; // no token right now (e.g. offline refresh) — try again on the next tick
    }
    if (!res.ok) continue;
    if (purchaseId) {
      // A TukuPay token purchase: credited (tokens added once), failed / expired, or a different amount paid.
      const p = (res.data || {}) as Record<string, unknown>;
      const raw = String(p.status || '').toLowerCase();
      const st: MpesaTopUpStatus =
        isCheckoutDone(raw)
          ? { status: 'completed', tokens: Number(p.tokens) || undefined }
          : isWalletStopped(raw)
            ? { status: 'failed', message: checkoutProblem(p, 'The payment was stopped in TukuPay. Nothing was taken.') }
          : raw === 'failed' || raw === 'expired'
            ? { status: /cancel/i.test(String(p.problem || '')) ? 'cancelled' : 'failed', message: typeof p.problem === 'string' ? p.problem : undefined }
            : raw === 'amount_mismatch'
              ? { status: 'failed', message: typeof p.problem === 'string' ? p.problem : 'TukuPay received a different amount. Tukua support will sort it out.' }
              : { status: 'pending' };
      opts?.onTick?.(st);
      if (st.status !== 'pending') return st;
      continue;
    }
    const data = (res.data || {}) as Record<string, unknown>;
    const status: MpesaTopUpStatus = {
      status: normaliseStatus(String(data.status || ''), data.result_code),
      tokens: typeof data.tokens === 'number' ? data.tokens : undefined,
      mpesa_receipt: typeof data.mpesa_receipt === 'string' ? data.mpesa_receipt : undefined,
      message:
        typeof data.user_message === 'string'
          ? data.user_message
          : typeof data.message === 'string' && data.message !== 'Payment pending'
            ? data.message
            : undefined,
    };
    opts?.onTick?.(status);
    if (status.status === 'cancelled' && !status.message) {
      status.message = 'You cancelled the M-Pesa prompt. Nothing was charged.';
    }
    if (status.status === 'completed' || status.status === 'failed' || status.status === 'cancelled') return status;
  }
  return {
    status: 'unknown',
    message: 'We did not get M-Pesa’s answer in time. If you entered your PIN, your tokens will show in Balances shortly.',
  };
}

/** Dialog copy for the end of a top-up, shared by Balances, the zero-token gate and Tukua Pay. */
export function topUpOutcome(
  result: MpesaTopUpStatus,
  tokensRequested: number,
): { title: string; message: string; variant: 'success' | 'warning' } {
  if (result.status === 'completed') {
    const tokens = result.tokens || tokensRequested;
    return {
      title: 'Top-up successful',
      message: `${tokens.toLocaleString()} tokens have been added to your balance.${result.mpesa_receipt ? ` M-Pesa receipt ${result.mpesa_receipt}.` : ''}`,
      variant: 'success',
    };
  }
  if (result.status === 'cancelled') {
    return { title: 'Payment cancelled', message: result.message || 'You cancelled the M-Pesa prompt. Nothing was charged.', variant: 'warning' };
  }
  if (result.status === 'failed') {
    return { title: 'Top-up not completed', message: result.message || 'The M-Pesa payment was not completed. You can try again.', variant: 'warning' };
  }
  return {
    title: 'Still processing',
    message: result.message || 'We could not confirm the payment yet — check Balances shortly.',
    variant: 'warning',
  };
}
