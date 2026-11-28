import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DashboardBackground } from '../../components/dashboard/DashboardBackground';
import {
  ModuleBackBar,
  ModuleGlassCard,
  ModuleKicker,
  ModuleScreenHeader,
} from '../dashboard/ModuleChrome';
import { floatingHeaderInset, moduleScrollBottomPad } from '../../constants/layout';
import { DashboardStackParamList } from '../../navigation/types';
import { Colors } from '../../theme/yana';
import { useAuth } from '../../context/AuthContext';
import {
  MpesaTopUpError,
  pollMpesaTopUpStatus,
  topUpOutcome,
  topUpPresets,
  topUpViaMpesa,
} from '../../lib/wallet';
import { useTokenPricing } from '../../hooks/useTokenPricing';
import { fetchMyKyc } from '../../lib/profileApi';
import { humanizeError } from '../../lib/humanizeError';

type Props = NativeStackScreenProps<DashboardStackParamList, 'TukuaPayDeposit'>;

export function TukuaPayDepositScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const { profile, session } = useAuth();
  const [phone, setPhone] = useState('');
  // Price and minimum from the API (POST /tokens/quote); no presets or estimate until known.
  const pricing = useTokenPricing();
  const presets = topUpPresets(pricing);
  const [amount, setAmount] = useState('');
  useEffect(() => {
    if (pricing && !amount) setAmount(String(pricing.minKes));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pricing]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [kycOk, setKycOk] = useState<boolean | null>(null);

  useEffect(() => {
    // UserProfile.phone already falls back to the account's phone_number (lib/auth.ts).
    const fromProfile = String(profile?.phone || '').trim();
    if (fromProfile && !phone) setPhone(fromProfile);
  }, [profile?.phone, phone]);

  useEffect(() => {
    void (async () => {
      try {
        const kyc = await fetchMyKyc();
        setKycOk(Boolean(kyc.approved));
      } catch {
        setKycOk(false);
      }
    })();
  }, []);

  const submit = async () => {
    const kes = Number(amount);
    setError(null);
    if (!kycOk) {
      setError('Verify your ID in TukuPay and link it before depositing.');
      return;
    }
    if (!phone.trim()) {
      setError('Enter the M-Pesa number to charge.');
      return;
    }
    if (!(kes >= 1)) {
      setError('Enter an amount.');
      return;
    }
    if (pricing && kes < pricing.minKes) {
      setError(`The least you can buy is KES ${pricing.minKes.toLocaleString()}.`);
      return;
    }
    setBusy(true);
    setStatus('Sending M-Pesa prompt…');
    try {
      // The API works out the tokens (its own price); the estimate is only for the dialog.
      const { checkout_request_id, tokens } = await topUpViaMpesa({
        phone_number: phone.trim(),
        amount: kes,
        user_id: session?.user?.id,
      });
      setStatus('Prompt sent — enter your M-Pesa PIN on your phone…');
      const result = await pollMpesaTopUpStatus(checkout_request_id, {
        onTick: (s) => {
          if (s.status === 'pending') setStatus('Waiting for M-Pesa confirmation…');
        },
      });
      const outcome = topUpOutcome(result, tokens);
      if (result.status === 'completed') {
        setStatus(outcome.message);
      } else if (result.status === 'failed' || result.status === 'cancelled') {
        setError(`${outcome.title}. ${outcome.message}`);
        setStatus('');
      } else {
        setStatus(outcome.message);
      }
    } catch (e) {
      setError(e instanceof MpesaTopUpError ? e.message : humanizeError(e));
      setStatus('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <DashboardBackground patternOnly liquid />
      <View
        style={{
          paddingTop: floatingHeaderInset(insets.top),
          paddingBottom: moduleScrollBottomPad(insets.bottom),
          paddingHorizontal: 18,
          flex: 1,
        }}>
        <ModuleBackBar onBack={() => navigation.goBack()} />
        <ModuleKicker>Tukua Pay</ModuleKicker>
        <ModuleScreenHeader
          title="Deposit with M-Pesa"
          description="Phone is prefilled from your profile and always editable. Min KES 1."
        />
        {kycOk === false ? (
          <ModuleGlassCard>
            <Text style={styles.err}>Verify your ID in the TukuPay app and link it here before depositing.</Text>
            <Pressable style={styles.btn} onPress={() => navigation.navigate('TukuaPayKyc')}>
              <Text style={styles.btnText}>Set up TukuPay</Text>
            </Pressable>
          </ModuleGlassCard>
        ) : (
          <ModuleGlassCard>
            <Text style={styles.label}>M-Pesa phone</Text>
            <TextInput
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              placeholder="07XX XXX XXX"
              placeholderTextColor={Colors.mutedForeground}
              style={styles.input}
              editable={!busy}
            />
            <Text style={styles.label}>Amount (KES)</Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              keyboardType="numeric"
              style={styles.input}
              editable={!busy}
            />
            <View style={styles.presets}>
              {presets.map((p) => (
                <Pressable key={p} style={styles.chip} onPress={() => setAmount(String(p))}>
                  <Text style={styles.chipText}>{p.toLocaleString()}</Text>
                </Pressable>
              ))}
            </View>
            {error ? <Text style={styles.err}>{error}</Text> : null}
            {status ? <Text style={styles.status}>{status}</Text> : null}
            <Pressable
              style={[styles.btn, busy && { opacity: 0.7 }]}
              onPress={() => void submit()}
              disabled={busy || kycOk === null}>
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.btnText}>Pay with M-Pesa</Text>
              )}
            </Pressable>
          </ModuleGlassCard>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },
  label: { fontSize: 12, fontWeight: '700', color: Colors.mutedForeground, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.1)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginBottom: 12,
    fontSize: 16,
    color: Colors.ink,
    backgroundColor: '#fff',
  },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(10,61,46,0.08)',
  },
  chipText: { fontWeight: '700', color: Colors.primary },
  err: { color: '#B91C1C', marginBottom: 8, fontWeight: '600' },
  status: { color: Colors.primary, marginBottom: 8, fontWeight: '600' },
  btn: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
