import { useEffect, useState } from 'react';
import { fetchTokenPricing, type TokenPricing } from '../lib/wallet';

/** The signed-in person's token price and minimum from the API; null while loading or when unknown. */
export function useTokenPricing(enabled = true): TokenPricing | null {
  const [pricing, setPricing] = useState<TokenPricing | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    void fetchTokenPricing().then((p) => {
      if (!stop) setPricing(p);
    });
    return () => {
      stop = true;
    };
  }, [enabled]);
  return pricing;
}
