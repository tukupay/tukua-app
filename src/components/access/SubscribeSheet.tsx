/**
 * "Subscribe for {name}": pay a learner's termly or yearly plan through TukuPay, the same way tokens are bought
 * (lib/learnerAccessApi → POST /tokens/buy with for: 'learner'). A parent or the learner can pay. Two ways, as the
 * token top-up offers: an M-Pesa prompt to a phone (the payer approves with their own PIN), or TukuPay's checkout
 * page in the browser. Nothing is charged here; the API marks the plan paid once TukuPay confirms it.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useDialog } from '../../context/DialogContext';
import { useAppTheme } from '../../context/AppThemeContext';
import { Colors } from '../../theme/yana';
import { rgba } from '../../theme/color';
import {
  LearnerPayError,
  buyLearnerPlan,
  learnerPurchaseState,
  quoteLearnerPlan,
  type LearnerPlan,
  type LearnerQuote,
} from '../../lib/learnerAccessApi';

const PLANS: ReadonlyArray<{ key: LearnerPlan; label: string; sub: string }> = [
  { key: 'termly', label: 'Termly', sub: 'One school term' },
  { key: 'yearly', label: 'Yearly', sub: 'Three terms · best value' },
];

/** Prompt polling: every 5 s for 3 minutes (as the token top-up). */
const POLL_MS = 5000;
const POLL_MAX = 36;

export function SubscribeSheet({
  visible,
  learnerId,
  learnerName,
  payerIsLearner,
  onClose,
  onPaid,
}: {
  visible: boolean;
  learnerId: string | null;
  learnerName: string | null;
  payerIsLearner: boolean;
  onClose: () => void;
  onPaid: () => void;
}) {
  const { profile } = useAuth();
  const { showDialog } = useDialog();
  const { palette } = useAppTheme();
  const [plan, setPlan] = useState<LearnerPlan>('termly');
  const [phone, setPhone] = useState('');
  const [quotes, setQuotes] = useState<Partial<Record<LearnerPlan, LearnerQuote>>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const cancelled = useRef(false);

  const firstName = (learnerName || 'this learner').split(/\s+/)[0];

  useEffect(() => {
    if (!visible) {
      cancelled.current = true;
      return;
    }
    cancelled.current = false;
    if (profile?.phone && !phone) setPhone(profile.phone);
    if (!learnerId) return;
    let stop = false;
    void (async () => {
      const [t, y] = await Promise.all([quoteLearnerPlan(learnerId, 'termly'), quoteLearnerPlan(learnerId, 'yearly')]);
      if (!stop) setQuotes({ termly: t, yearly: y });
    })();
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, learnerId]);

  const waitForPayment = async (purchaseId: string) => {
    for (let i = 0; i < POLL_MAX; i += 1) {
      await new Promise((r) => setTimeout(r, i === 0 ? 4000 : POLL_MS));
      if (cancelled.current) return;
      const st = await learnerPurchaseState(purchaseId);
      if (st.state === 'paid') {
        setStatus('');
        showDialog({
          title: `${firstName} is subscribed`,
          message: `Payment received. ${firstName}'s results, attendance and school records are open now.`,
          variant: 'success',
          icon: 'checkmark-circle-outline',
        });
        onPaid();
        return;
      }
      if (st.state === 'failed') {
        setStatus('');
        showDialog({
          title: 'Payment not completed',
          message: st.message || 'The M-Pesa payment was not completed. Nothing was charged. You can try again.',
          variant: 'warning',
        });
        return;
      }
      setStatus('Waiting for M-Pesa confirmation…');
    }
    setStatus('');
    showDialog({
      title: 'Still processing',
      message: "We did not get M-Pesa's answer in time. If you entered your PIN, the subscription opens shortly.",
      variant: 'warning',
    });
  };

  const pay = async (how: 'prompt' | 'hosted') => {
    if (!learnerId) return;
    if (how === 'prompt' && !phone.trim()) {
      showDialog({ title: 'Phone required', message: 'Enter the M-Pesa number to pay from.', variant: 'warning' });
      return;
    }
    setBusy(true);
    setStatus(how === 'prompt' ? 'Sending M-Pesa prompt…' : 'Opening TukuPay checkout…');
    try {
      const res = await buyLearnerPlan({ learnerId, plan, phone: how === 'prompt' ? phone.trim() : null });
      if (res.kind === 'hosted') {
        setStatus('');
        // TukuPay's own page: no Tukua token in the link.
        await Linking.openURL(res.checkoutUrl);
        showDialog({
          title: 'Finish in TukuPay',
          message: `Pay on the TukuPay page that opened. ${firstName}'s modules open as soon as TukuPay confirms it.`,
          variant: 'info',
          icon: 'open-outline',
        });
        if (res.purchaseId) void waitForPayment(res.purchaseId);
        else onClose();
        return;
      }
      setStatus('Prompt sent — enter your M-Pesa PIN on your phone…');
      await waitForPayment(res.purchaseId);
    } catch (e) {
      setStatus('');
      const msg = e instanceof LearnerPayError || e instanceof Error ? e.message : 'Could not start the payment.';
      showDialog({ title: 'Could not start the payment', message: msg, variant: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const priceLine = (k: LearnerPlan) => {
    const q = quotes[k];
    if (!q) return 'Checking price…';
    if (q.amount_kes != null) return `KES ${q.amount_kes.toLocaleString()}`;
    return 'Price shown at checkout';
  };
  const chargesText = quotes[plan]?.charges_text;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={busy ? undefined : onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.grabber} />
          <View style={[styles.iconWrap, { backgroundColor: rgba(palette.primary, 0.08) }]}>
            <Ionicons name="lock-open-outline" size={24} color={palette.primary} />
          </View>
          <Text style={styles.title}>Subscribe for {firstName}</Text>
          <Text style={styles.message}>
            {payerIsLearner
              ? 'Open your results, attendance, timetable and school records. A parent can pay this too.'
              : `Open ${firstName}'s results, attendance, discipline and school records. ${firstName} can pay this too.`}
          </Text>

          <View style={styles.planRow}>
            {PLANS.map((p) => {
              const on = plan === p.key;
              return (
                <Pressable
                  key={p.key}
                  onPress={() => setPlan(p.key)}
                  disabled={busy}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  style={[
                    styles.plan,
                    on && { borderColor: palette.primary, backgroundColor: rgba(palette.primary, 0.06) },
                  ]}>
                  <View style={styles.planHead}>
                    <Text style={[styles.planLabel, on && { color: palette.primary }]}>{p.label}</Text>
                    <Ionicons
                      name={on ? 'radio-button-on' : 'radio-button-off'}
                      size={18}
                      color={on ? palette.primary : Colors.mutedForeground}
                    />
                  </View>
                  <Text style={styles.planPrice}>{priceLine(p.key)}</Text>
                  <Text style={styles.planSub}>{p.sub}</Text>
                </Pressable>
              );
            })}
          </View>
          {chargesText ? <Text style={styles.charges}>{chargesText}</Text> : null}

          <Text style={styles.fieldLabel}>M-Pesa phone number</Text>
          <TextInput
            style={styles.input}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            placeholder="0712345678"
            placeholderTextColor={Colors.mutedForeground}
            editable={!busy}
          />

          {status ? (
            <View style={styles.statusRow}>
              <ActivityIndicator size="small" color={palette.primary} />
              <Text style={styles.statusText}>{status}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.btnPrimary, { backgroundColor: palette.primary }, busy && styles.btnDisabled]}
            onPress={() => void pay('prompt')}
            disabled={busy}
            accessibilityRole="button">
            <Text style={styles.btnPrimaryText}>Pay with M-Pesa</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.btnSecondary, busy && styles.btnDisabled]}
            onPress={() => void pay('hosted')}
            disabled={busy}
            accessibilityRole="button">
            <Ionicons name="open-outline" size={16} color={Colors.foreground} />
            <Text style={styles.btnSecondaryText}>Pay on TukuPay checkout</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.btnCancel} onPress={onClose} disabled={busy} accessibilityRole="button">
            <Text style={styles.btnCancelText}>Not now</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(4,31,24,0.48)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 28,
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border, marginBottom: 14 },
  iconWrap: {
    alignSelf: 'center',
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  title: { fontSize: 18, color: Colors.foreground, textAlign: 'center', fontFamily: 'Poppins_600SemiBold' },
  message: {
    fontSize: 13.5,
    lineHeight: 20,
    color: Colors.mutedForeground,
    textAlign: 'center',
    marginTop: 6,
    fontFamily: 'Inter_400Regular',
  },
  planRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  plan: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    padding: 12,
    backgroundColor: Colors.white,
  },
  planHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  planLabel: { fontFamily: 'Poppins_600SemiBold', fontSize: 14, color: Colors.foreground },
  planPrice: { marginTop: 4, fontFamily: 'Inter_700Bold', fontSize: 15, color: Colors.foreground, fontVariant: ['tabular-nums'] },
  planSub: { marginTop: 2, fontFamily: 'Inter_400Regular', fontSize: 11.5, color: Colors.mutedForeground },
  charges: { marginTop: 8, fontFamily: 'Inter_400Regular', fontSize: 11.5, color: Colors.mutedForeground, textAlign: 'center' },
  fieldLabel: { marginTop: 14, marginBottom: 6, fontSize: 13, fontFamily: 'Inter_600SemiBold', color: Colors.foreground },
  input: {
    height: 46,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    fontSize: 15,
    color: Colors.foreground,
    backgroundColor: Colors.white,
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  statusText: { flex: 1, fontSize: 13, color: Colors.mutedForeground, fontFamily: 'Inter_400Regular' },
  btnPrimary: { marginTop: 16, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  btnPrimaryText: { fontSize: 15, fontFamily: 'Inter_700Bold', color: Colors.white },
  btnDisabled: { opacity: 0.65 },
  btnSecondary: {
    marginTop: 10,
    height: 44,
    borderRadius: 14,
    backgroundColor: Colors.muted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  btnSecondaryText: { fontSize: 14, fontFamily: 'Inter_700Bold', color: Colors.foreground },
  btnCancel: { marginTop: 6, height: 40, alignItems: 'center', justifyContent: 'center' },
  btnCancelText: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: Colors.mutedForeground },
});
