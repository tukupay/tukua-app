/**
 * Parent: a child's pocket-money PIN (POST /parents/me/pocket-money/pin and /unlock). The child tells the
 * canteen the PIN to pay from pocket money. Status from the wallet: has_pin, pin_locked.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../context/AppThemeContext';
import { INK } from '../theme/ThemedPage';
import { rgba } from '../../theme/color';
import { setChildPocketPin, unlockChildPocketPin } from '../../lib/parentPortalApi';

type Props = {
  studentId: string | null;
  childName?: string;
  hasPin: boolean;
  pinLocked: boolean;
  /** Called after a save or unlock with the new state. */
  onChanged?: (s: { has_pin: boolean; pin_locked: boolean }) => void;
};

export function PocketPinCard({ studentId, childName, hasPin, pinLocked, onChanged }: Props) {
  const { palette } = useAppTheme();
  const [pin, setPin] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<null | 'set' | 'unlock'>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const status = pinLocked ? 'Locked' : hasPin ? 'Set' : 'Not set';
  const statusColor = pinLocked ? '#B42318' : hasPin ? '#067647' : '#5E625B';
  const valid = /^\d{4}$/.test(pin);

  const save = async () => {
    if (!studentId || !valid || busy) return;
    setBusy('set');
    setNote(null);
    try {
      const r = await setChildPocketPin(studentId, pin);
      setPin('');
      setShow(false);
      setNote({ ok: true, text: 'PIN saved. Tell your child the PIN; they enter it at the canteen.' });
      onChanged?.({ has_pin: r?.has_pin ?? true, pin_locked: r?.pin_locked ?? false });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };

  const unlock = async () => {
    if (!studentId || busy) return;
    setBusy('unlock');
    setNote(null);
    try {
      const r = await unlockChildPocketPin(studentId);
      setNote({ ok: true, text: 'Unlocked. The PIN can be used again.' });
      onChanged?.({ has_pin: r?.has_pin ?? hasPin, pin_locked: r?.pin_locked ?? false });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="keypad-outline" size={20} color={INK} />
        <Text style={styles.title}>Pocket money PIN{childName ? ` · ${childName}` : ''}</Text>
        <View style={[styles.pill, { backgroundColor: rgba(statusColor, 0.12) }]}>
          <Text style={[styles.pillText, { color: statusColor }]}>PIN: {status}</Text>
        </View>
      </View>
      <Text style={styles.body}>Your child tells the canteen this PIN to pay from pocket money. Don’t use 1234.</Text>

      <View style={styles.inputRow}>
        <TextInput
          value={pin}
          onChangeText={(t) => {
            setPin(t.replace(/\D/g, '').slice(0, 4));
            setNote(null);
          }}
          placeholder="4-digit PIN"
          placeholderTextColor="#9AA09A"
          keyboardType="number-pad"
          maxLength={4}
          secureTextEntry={!show}
          style={styles.input}
          accessibilityLabel="New pocket money PIN"
        />
        <Pressable
          onPress={() => setShow((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={show ? 'Hide PIN' : 'Show PIN'}
          hitSlop={8}
          style={styles.eye}>
          <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={22} color={INK} />
        </Pressable>
      </View>

      <Pressable
        onPress={() => void save()}
        disabled={!valid || !!busy || !studentId}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.btn,
          { backgroundColor: palette.secondary },
          (!valid || !!busy || !studentId) && { opacity: 0.5 },
          pressed && { opacity: 0.85 },
        ]}>
        {busy === 'set' ? <ActivityIndicator color={INK} /> : <Ionicons name="lock-closed-outline" size={18} color={INK} />}
        <Text style={styles.btnText}>{hasPin ? 'Reset PIN' : 'Set PIN'}</Text>
      </Pressable>

      {pinLocked ? (
        <Pressable
          onPress={() => void unlock()}
          disabled={!!busy}
          accessibilityRole="button"
          style={({ pressed }) => [styles.btn, styles.outline, { borderColor: INK }, !!busy && { opacity: 0.5 }, pressed && { opacity: 0.85 }]}>
          {busy === 'unlock' ? <ActivityIndicator color={INK} /> : <Ionicons name="lock-open-outline" size={18} color={INK} />}
          <Text style={styles.btnText}>Unlock</Text>
        </Pressable>
      ) : null}

      {note ? <Text style={[styles.note, { color: note.ok ? '#067647' : '#B42318' }]}>{note.text}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E4E7E1', padding: 14, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: '800', color: INK },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontSize: 12, fontWeight: '800' },
  body: { fontSize: 13, lineHeight: 19, color: '#5E625B' },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#D9DDD6', borderRadius: 12, paddingLeft: 12 },
  input: { flex: 1, fontSize: 20, letterSpacing: 6, paddingVertical: 10, color: INK },
  eye: { padding: 12 },
  btn: { minHeight: 52, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  outline: { backgroundColor: '#FFFFFF', borderWidth: 1 },
  btnText: { fontSize: 16, fontWeight: '800', color: INK },
  note: { fontSize: 13, lineHeight: 18 },
});
