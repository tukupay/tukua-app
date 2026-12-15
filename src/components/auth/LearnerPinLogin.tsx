import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AuthTextField } from './AuthTextField';
import { AuthButton } from './AuthButton';
import { Colors } from '../../theme/yana';
import { signInWithLearnerPin } from '../../lib/auth';
import { userMessageFromError } from '../../lib/apiHttp';
import type { Session } from '../../lib/auth';

const digits = (v: string, max: number) => v.replace(/\D/g, '').slice(0, max);

/**
 * Learner sign-in in the app: school code + admission number + PIN (plan 15 Dec 2026, Phase 6). The first time,
 * the same place asks for the learner's own PIN. Messages show under the form ("Wrong PIN, 3 tries left").
 */
export function LearnerPinLogin({ onSignedIn, onBack }: { onSignedIn: (session: Session) => Promise<void> | void; onBack: () => void }) {
  const [step, setStep] = useState<'sign_in' | 'choose'>('sign_in');
  const [schoolCode, setSchoolCode] = useState('');
  const [admission, setAdmission] = useState('');
  const [pin, setPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [newPin2, setNewPin2] = useState('');
  const [obscure, setObscure] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (step2: 'login' | 'choose') => {
    setError('');
    if (step2 === 'choose' && newPin !== newPin2) {
      setError('The two PINs are not the same. Type them again.');
      return;
    }
    setBusy(true);
    try {
      const a = await signInWithLearnerPin(step2, {
        school_code: schoolCode.trim(),
        admission_number: admission.trim(),
        pin,
        ...(step2 === 'choose' ? { new_pin: newPin } : {}),
      });
      if (a.outcome === 'signed_in' && a.session) {
        await onSignedIn(a.session);
        return;
      }
      if (a.outcome === 'must_change') {
        setStep('choose');
        return;
      }
      if (step2 === 'choose' && (a.outcome === 'wrong_pin' || a.outcome === 'locked')) {
        setStep('sign_in');
        setPin('');
      }
      setError(a.message || 'Could not sign in. Try again.');
    } catch (e) {
      setError(userMessageFromError(e, 'Could not sign in. Check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      {step === 'sign_in' ? (
        <>
          <AuthTextField hint="School code (on your PIN slip)" autoCapitalize="none" autoCorrect={false} value={schoolCode} onChangeText={setSchoolCode} suffixIcon="school-outline" returnKeyType="next" />
          <View style={styles.gap} />
          <AuthTextField hint="Admission number" autoCapitalize="characters" autoCorrect={false} value={admission} onChangeText={setAdmission} suffixIcon="id-card-outline" returnKeyType="next" />
          <View style={styles.gap} />
          <AuthTextField
            hint="PIN (first time: the PIN on your slip)"
            isPassword
            obscure={obscure}
            onToggleObscure={() => setObscure((v) => !v)}
            keyboardType="number-pad"
            value={pin}
            onChangeText={(v) => setPin(digits(v, 20))}
            returnKeyType="go"
            onSubmitEditing={() => void run('login')}
          />
        </>
      ) : (
        <>
          <View style={styles.note}>
            <Ionicons name="key-outline" size={18} color={Colors.primary} />
            <Text style={styles.noteText}>Choose your own PIN: 4 to 6 digits, not your admission number, not easy like 1234. Keep it secret.</Text>
          </View>
          <AuthTextField hint="New PIN" isPassword obscure={obscure} onToggleObscure={() => setObscure((v) => !v)} keyboardType="number-pad" value={newPin} onChangeText={(v) => setNewPin(digits(v, 6))} />
          <View style={styles.gap} />
          <AuthTextField hint="Type it again" isPassword obscure={obscure} onToggleObscure={() => setObscure((v) => !v)} keyboardType="number-pad" value={newPin2} onChangeText={(v) => setNewPin2(digits(v, 6))} returnKeyType="go" onSubmitEditing={() => void run('choose')} />
        </>
      )}

      {error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      <View style={{ marginTop: 20 }}>
        {step === 'sign_in' ? (
          <AuthButton text="Sign in" enabled={Boolean(schoolCode.trim() && admission.trim() && pin)} loading={busy} onPress={() => void run('login')} />
        ) : (
          <AuthButton text="Save my PIN and sign in" enabled={newPin.length >= 4} loading={busy} onPress={() => void run('choose')} />
        )}
      </View>

      <Text style={styles.help}>Forgot your PIN? Ask your class teacher or your parent to reset it.</Text>
      <TouchableOpacity
        onPress={() => {
          if (step === 'choose') {
            setStep('sign_in');
            setError('');
          } else onBack();
        }}
        accessibilityRole="link"
        style={styles.back}
        hitSlop={8}>
        <Text style={styles.backText}>{step === 'choose' ? 'Back' : 'Sign in with email or phone instead'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { height: 14 },
  note: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: 'rgba(21,65,29,0.08)', borderRadius: 12, padding: 12, marginBottom: 14 },
  noteText: { flex: 1, color: Colors.foreground, fontSize: 13, lineHeight: 18 },
  error: { marginTop: 14, color: '#b91c1c', fontSize: 13, fontWeight: '600' },
  help: { marginTop: 14, textAlign: 'center', color: Colors.mutedForeground, fontSize: 12 },
  back: { alignSelf: 'center', marginTop: 12 },
  backText: { color: Colors.primary, fontSize: 14, fontWeight: '600' },
});
