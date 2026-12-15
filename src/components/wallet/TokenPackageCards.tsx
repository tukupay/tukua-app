import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { TokenPackages } from '../../lib/wallet';

const GREEN = '#12302e';
const LIME = '#c3d116';
const fmt = (n: number) => Math.round(Number(n) || 0).toLocaleString('en-KE');
const shortTokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString('en-KE', { maximumFractionDigits: 2 })}M` : fmt(n));

/**
 * "Term package" and "Year package" cards with the big line "1,000,000 tokens = KES 1,000" and "valid until 30 Apr"
 * (owner, 15 Dec 2026). One screen, no popups: tapping a card selects it for the M-Pesa payment below; tapping it
 * again goes back to another amount.
 */
export function TokenPackageCards({
  data,
  selected,
  onSelect,
  disabled,
}: {
  data: TokenPackages | null;
  selected: 'term' | 'year' | null;
  onSelect: (kind: 'term' | 'year' | null) => void;
  disabled?: boolean;
}) {
  if (!data) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="small" color={GREEN} />
      </View>
    );
  }
  const term = data.packages.find((p) => p.kind === 'term');
  const year = data.packages.find((p) => p.kind === 'year');
  const saving = term && year ? term.kes * 3 - year.kes : 0;
  return (
    <View style={styles.wrap} accessibilityRole="radiogroup">
      <View style={styles.line}>
        <Text style={styles.lineText}>{data.line}</Text>
      </View>
      <View style={styles.row}>
        {data.packages.map((p) => {
          const on = selected === p.kind;
          return (
            <Pressable
              key={p.kind}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled }}
              disabled={disabled}
              onPress={() => onSelect(on ? null : p.kind)}
              style={[styles.card, on && styles.cardOn]}
              testID={`token-package-${p.kind}`}
            >
              <Text style={styles.label}>{p.label}</Text>
              <Text style={styles.price}>KES {fmt(p.kes)}</Text>
              <Text style={styles.tokens}>{shortTokens(p.tokens)} tokens</Text>
              <Text style={styles.until}>valid until {p.until_label}</Text>
              <Text style={styles.period}>{p.period_label}</Text>
              {p.kind === 'year' && saving > 0 ? <Text style={styles.save}>Save KES {fmt(saving)}</Text> : null}
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.note}>
        The term package is the least you can top up (KES {fmt(data.minimum_kes)}). Tokens are valid until the end of the package's period; everything resets on 31 Dec.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: 18, alignItems: 'center' },
  wrap: { gap: 10, marginBottom: 12 },
  line: { backgroundColor: GREEN, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12 },
  lineText: { color: '#ffffff', fontSize: 18, fontWeight: '900' },
  row: { flexDirection: 'row', gap: 10 },
  card: { flex: 1, borderRadius: 16, padding: 12, backgroundColor: 'rgba(18,48,46,0.06)', gap: 2 },
  cardOn: { backgroundColor: LIME },
  label: { color: GREEN, fontSize: 13, fontWeight: '700' },
  price: { color: GREEN, fontSize: 20, fontWeight: '900' },
  tokens: { color: GREEN, fontSize: 13, fontWeight: '600' },
  until: { color: GREEN, fontSize: 12, fontWeight: '700', marginTop: 4 },
  period: { color: GREEN, fontSize: 11, opacity: 0.7 },
  save: { marginTop: 4, alignSelf: 'flex-start', backgroundColor: GREEN, color: LIME, fontSize: 11, fontWeight: '700', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  note: { color: GREEN, opacity: 0.7, fontSize: 11, lineHeight: 15 },
});
