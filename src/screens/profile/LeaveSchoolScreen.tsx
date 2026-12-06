/**
 * Leave a school (owner, 6 Dec 2026): not instant. The person says why; the school is told and has 3 days to check
 * (it may let them go at once, or stop it); otherwise it takes effect by itself. While pending they can cancel.
 *
 * Route params (optional): { schoolId, schoolName } — else the school open now (DeskAuth selectedSchool).
 * API: src/lib/leaveSchoolApi.ts.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../theme/yana';
import { floatingHeaderInset, moduleScrollBottomPad } from '../../constants/layout';
import { useDialog } from '../../context/DialogContext';
import { useDeskAuth } from '../../context/DeskAuthContext';
import { cancelLeaveRequest, listMyLeaveRequests, requestLeaveSchool, type LeaveRequest } from '../../lib/leaveSchoolApi';

const STATUS_WORDS: Record<LeaveRequest['status'], string> = {
  pending: 'Waiting',
  completed: 'You left',
  rejected: 'Stopped by the school',
  cancelled: 'You cancelled it',
};

const day = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export default function LeaveSchoolScreen() {
  const insets = useSafeAreaInsets();
  const route = useRoute();
  const params = (route.params ?? {}) as { schoolId?: string; schoolName?: string };
  const { selectedSchool, selectedSchoolId } = useDeskAuth();
  const schoolId = params.schoolId || selectedSchoolId || '';
  const schoolName = params.schoolName || (selectedSchool as { name?: string } | null)?.name || 'this school';
  const { showDialog } = useDialog();

  const [items, setItems] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try {
      setItems(await listMyLeaveRequests());
    } catch (e) {
      showDialog({ title: 'Could not load', message: e instanceof Error ? e.message : String(e), variant: 'warning' });
    } finally {
      setLoading(false);
    }
  }, [showDialog]);

  useEffect(() => {
    void load();
  }, [load]);

  const pending = useMemo(() => items.find((r) => r.school_id === schoolId && r.status === 'pending') ?? null, [items, schoolId]);
  const history = useMemo(() => items.filter((r) => r !== pending), [items, pending]);

  const send = () => {
    const why = reason.trim();
    if (why.length < 3) {
      showDialog({ title: 'Say why', message: 'Tell the school why you are leaving. They read it before you go.', variant: 'warning' });
      return;
    }
    showDialog({
      title: `Leave ${schoolName}?`,
      message: 'The school is told now. You leave in 3 days unless the school stops it, and you can cancel before then.',
      variant: 'danger',
      buttons: [
        { text: 'Not now', style: 'cancel' },
        {
          text: 'Ask to leave',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusy(true);
              try {
                const r = await requestLeaveSchool(schoolId, why);
                setReason('');
                showDialog({ title: 'Request sent', message: r.message || `You leave on ${day(r.effective_at)} unless the school stops it.`, variant: 'success' });
                await load();
              } catch (e) {
                showDialog({ title: 'Could not send', message: e instanceof Error ? e.message : String(e), variant: 'warning' });
              } finally {
                setBusy(false);
              }
            })();
          },
        },
      ],
    });
  };

  const cancel = (r: LeaveRequest) => {
    showDialog({
      title: 'Cancel your request?',
      message: `You stay a member of ${r.school_name || schoolName}.`,
      buttons: [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Cancel request',
          onPress: () => {
            void (async () => {
              setBusy(true);
              try {
                await cancelLeaveRequest(r.id);
                await load();
              } catch (e) {
                showDialog({ title: 'Could not cancel', message: e instanceof Error ? e.message : String(e), variant: 'warning' });
              } finally {
                setBusy(false);
              }
            })();
          },
        },
      ],
    });
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingTop: floatingHeaderInset(insets.top) + 8, paddingBottom: moduleScrollBottomPad(insets.bottom), paddingHorizontal: 16 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} />}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title}>Leave school</Text>
      <Text style={styles.sub}>{schoolName}</Text>

      {loading ? (
        <ActivityIndicator color={Colors.primary} style={{ marginTop: 24 }} />
      ) : pending ? (
        <View style={styles.card}>
          <View style={styles.row}>
            <Ionicons name="time-outline" size={22} color={Colors.primary} />
            <Text style={styles.cardTitle}>You asked to leave</Text>
          </View>
          <Text style={styles.body}>
            You leave on {day(pending.effective_at)} ({pending.days_left ?? 0} day(s) left) unless the school stops it.
          </Text>
          <Text style={styles.label}>Your reason</Text>
          <Text style={styles.body}>{pending.reason}</Text>
          <Pressable style={[styles.button, styles.buttonOutline]} disabled={busy} onPress={() => cancel(pending)}>
            <Text style={[styles.buttonText, { color: Colors.primary }]}>{busy ? 'Please wait…' : 'Cancel my request'}</Text>
          </Pressable>
        </View>
      ) : schoolId ? (
        <View style={styles.card}>
          <Text style={styles.body}>
            Leaving is not instant. The school reads your reason and has 3 days to check; it may let you go at once or stop the
            request. To join again later you send a new request.
          </Text>
          <Text style={styles.label}>Why are you leaving?</Text>
          <TextInput
            style={styles.input}
            value={reason}
            onChangeText={setReason}
            placeholder="e.g. We moved to Nakuru"
            placeholderTextColor={Colors.mutedForeground}
            multiline
            maxLength={1000}
          />
          <Pressable style={[styles.button, styles.buttonDanger]} disabled={busy} onPress={send}>
            <Text style={styles.buttonText}>{busy ? 'Sending…' : 'Ask to leave'}</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={styles.body}>Open the school you want to leave first.</Text>
      )}

      {history.length ? (
        <>
          <Text style={[styles.label, { marginTop: 20 }]}>Earlier requests</Text>
          {history.map((r) => (
            <View key={r.id} style={styles.card}>
              <Text style={styles.cardTitle}>{r.school_name || 'School'}</Text>
              <Text style={styles.body}>
                {STATUS_WORDS[r.status]} · asked {day(r.created_at)}
              </Text>
              {r.decision_note ? <Text style={styles.body}>School: {r.decision_note}</Text> : null}
              {r.status === 'pending' ? (
                <Pressable style={[styles.button, styles.buttonOutline]} disabled={busy} onPress={() => cancel(r)}>
                  <Text style={[styles.buttonText, { color: Colors.primary }]}>Cancel request</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  title: { fontSize: 22, fontWeight: '700', color: Colors.foreground },
  sub: { fontSize: 14, color: Colors.mutedForeground, marginBottom: 12 },
  card: { backgroundColor: Colors.white, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, padding: 14, marginTop: 10, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: '600', color: Colors.foreground },
  label: { fontSize: 13, fontWeight: '600', color: Colors.mutedForeground },
  body: { fontSize: 14, color: Colors.foreground, lineHeight: 20 },
  input: {
    minHeight: 90,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    padding: 10,
    fontSize: 15,
    color: Colors.foreground,
    textAlignVertical: 'top',
  },
  button: { borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  buttonDanger: { backgroundColor: Colors.destructive },
  buttonOutline: { borderWidth: 1, borderColor: Colors.primary },
  buttonText: { color: Colors.white, fontWeight: '600', fontSize: 15 },
});
