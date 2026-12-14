/**
 * Shown inline (never a popup) when the child's school cannot take online payments yet (owner, 15 Dec 2026):
 * "<School> hasn't activated online payments yet." and "Ask the school to activate". The cost in tokens is shown
 * before anything is sent; a second tap sends one email to the school's admins and takes the tokens. With too few
 * tokens it says so, with a Buy tokens link. Everything else in the app stays available.
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../context/AppThemeContext';
import { Colors } from '../../theme/yana';
import { rgba } from '../../theme/color';
import { INK } from '../theme/ThemedPage';
import { MoneyButton } from './MoneyKit';
import { navigateProfile } from '../../navigation/rootNavigation';
import { askSchoolToActivate, paymentsOffLine, type SchoolAskQuote } from '../../lib/schoolPaymentsAsk';

const n = (v: number) => Math.round(v).toLocaleString('en-KE');
const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-KE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

export function AskSchoolActivateCard({
  schoolName,
  studentId,
  ask,
  onAsked,
}: {
  schoolName: string;
  studentId?: string | null;
  /** The cost, balance and 24-hour state from GET /parents/me/school-payments (null: unknown yet). */
  ask: SchoolAskQuote | null;
  /** After a send (or a refresh of the quote), with the new state. */
  onAsked?: (next: SchoolAskQuote) => void;
}) {
  const { palette } = useAppTheme();
  const [quote, setQuote] = useState<SchoolAskQuote | null>(ask);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => setQuote(ask), [ask]);

  const school = String(schoolName || '').trim() || 'The school';

  const send = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const r = await askSchoolToActivate(studentId, true);
      const next: SchoolAskQuote = {
        tokens: Number(r.tokens ?? quote?.tokens ?? 0),
        balance: Number(r.balance ?? quote?.balance ?? 0),
        enough: Boolean(r.enough ?? quote?.enough),
        asked_at: r.asked_at ?? null,
        next_ask_at: r.next_ask_at ?? null,
        can_ask: Boolean(r.can_ask),
      };
      setQuote(next);
      setConfirming(false);
      setDone(Boolean(r.sent));
      if (!r.sent && next.enough && next.can_ask) setProblem('Nothing was sent. Try again.');
      onAsked?.(next);
    } catch (e) {
      // The API's own words (deskFetch adds " (code)" at the end: take it off).
      const msg = e instanceof Error ? e.message : String(e);
      setProblem(msg.replace(/\s*\([a-z_]+\)\s*$/, '') || 'Could not send just now. No tokens were taken.');
    } finally {
      setBusy(false);
    }
  };

  const short = quote ? !quote.enough : false;

  return (
    <View style={[styles.card, { borderColor: rgba(palette.primary, 0.16) }]} accessibilityRole="summary">
      <View style={styles.head}>
        <Ionicons name="information-circle" size={20} color={palette.primary} />
        <Text style={styles.title}>{paymentsOffLine(school)}</Text>
      </View>
      <Text style={styles.body}>
        Everything else in the app works as usual. Until then you can pay at the school or the bank and upload the slip under Slips.
      </Text>

      {done ? (
        <View style={[styles.okBox, { backgroundColor: rgba(palette.primary, 0.07) }]}>
          <Ionicons name="checkmark-circle" size={18} color="#15803D" />
          <Text style={styles.okText}>We emailed {school} for you. Thank you for asking.</Text>
        </View>
      ) : quote && !quote.can_ask ? (
        <Text style={styles.meta}>
          You asked {school} {quote.asked_at ? `on ${when(quote.asked_at)}` : 'recently'}. You can ask again after {when(quote.next_ask_at)}.
        </Text>
      ) : confirming ? (
        <View style={{ gap: 10 }}>
          <Text style={styles.meta}>
            This sends one email to {school}'s admins and uses {n(quote?.tokens ?? 0)} tokens.
          </Text>
          <View style={styles.row}>
            <MoneyButton label="Cancel" variant="secondary" onPress={() => setConfirming(false)} disabled={busy} style={{ flex: 1 }} />
            {busy ? (
              <View style={[styles.busy, { backgroundColor: palette.primary }]}>
                <ActivityIndicator color={Colors.white} size="small" />
              </View>
            ) : (
              <MoneyButton label="Send" icon="mail" onPress={() => void send()} style={{ flex: 1 }} />
            )}
          </View>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <MoneyButton
            label="Ask the school to activate"
            icon="mail-outline"
            onPress={() => setConfirming(true)}
            disabled={!quote || short}
          />
          {quote ? (
            short ? (
              <Text style={styles.warn}>
                Asking costs {n(quote.tokens)} tokens; you have {n(quote.balance)}.{' '}
                <Text style={[styles.link, { color: palette.primary }]} onPress={() => navigateProfile('Balances')} accessibilityRole="link">
                  Buy tokens
                </Text>
              </Text>
            ) : (
              <Text style={styles.meta}>
                Costs {n(quote.tokens)} tokens (you have {n(quote.balance)}). The school gets one email; you can ask once a day.
              </Text>
            )
          ) : (
            <Text style={styles.meta}>Checking the cost…</Text>
          )}
        </View>
      )}

      {problem ? <Text style={styles.warn}>{problem}</Text> : null}
    </View>
  );
}

export default AskSchoolActivateCard;

const styles = StyleSheet.create({
  card: { backgroundColor: 'rgba(255,255,255,0.97)', borderRadius: 16, borderWidth: 1, padding: 14, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: '800', color: INK, lineHeight: 20 },
  body: { fontSize: 13, lineHeight: 18, color: Colors.mutedForeground },
  meta: { fontSize: 12, lineHeight: 17, color: Colors.mutedForeground },
  warn: { fontSize: 13, lineHeight: 18, color: '#92400E' },
  link: { fontWeight: '800', textDecorationLine: 'underline' },
  row: { flexDirection: 'row', gap: 10 },
  busy: { flex: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  okBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12 },
  okText: { flex: 1, fontSize: 13, color: INK, lineHeight: 18 },
});
