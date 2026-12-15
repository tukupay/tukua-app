/**
 * Parent: reset a child's sign-in PIN (POST /students/:id/pin/reset; plan 15 Dec 2026, Phase 6). The child signs in
 * with school code + admission number + PIN; after a reset the start PIN works again and they choose a new one.
 * Asked inline first (no pop-up), then the start PIN is shown once.
 */
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { INK } from '../theme/ThemedPage';
import { BrandButton } from '../ui/BrandButton';
import { resetChildSignInPin } from '../../lib/parentPortalApi';

export function ChildSignInPinCard({ studentId, childName }: { studentId: string | null; childName?: string | null }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  if (!studentId) return null;

  const reset = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await resetChildSignInPin(studentId);
      setNote({ ok: true, text: r?.message || 'PIN reset. Your child signs in with the start PIN and chooses a new one.' });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="key-outline" size={20} color={INK} />
        <Text style={styles.title}>Sign-in PIN{childName ? ` · ${childName}` : ''}</Text>
      </View>
      <Text style={styles.body}>
        Your child signs in with the school code, their admission number and their PIN. Forgot it, or locked out? Reset it here.
      </Text>
      {asking ? (
        <View style={{ gap: 8 }}>
          <Text style={styles.body}>Reset {childName || 'your child'}'s PIN? They will sign in with the start PIN and choose a new one.</Text>
          <BrandButton label="Yes, reset PIN" icon="refresh-outline" onPress={() => void reset()} busy={busy} disabled={busy} />
          <Pressable onPress={() => setAsking(false)} disabled={busy} accessibilityRole="button" style={styles.cancel}>
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </View>
      ) : (
        <BrandButton label="Reset sign-in PIN" icon="key-outline" onPress={() => { setNote(null); setAsking(true); }} />
      )}
      {note ? <Text style={[styles.note, { color: note.ok ? '#067647' : '#B42318' }]}>{note.text}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E4E7E1', padding: 14, gap: 10, marginTop: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: '800', color: INK },
  body: { fontSize: 13, lineHeight: 19, color: '#5E625B' },
  cancel: { alignSelf: 'center', padding: 8 },
  cancelText: { fontSize: 14, fontWeight: '700', color: INK },
  note: { fontSize: 13, lineHeight: 18 },
});
