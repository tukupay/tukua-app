/**
 * The page a parent sees instead of the payment form while the child's school cannot take online payments (owner,
 * 20 Dec 2026): the school is in the process of setting them up, please call and ask. The school's phone number is
 * on the page with a Call button; "Ask by email" (tokens) stays below it, and paying at the school or bank still works.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { AskSchoolActivateCard } from '../../components/dashboard/AskSchoolActivateCard';
import { MoneyButton, MoneyHeader } from '../../components/dashboard/MoneyKit';
import { CARD_SURFACE, INK, ThemedBackdrop } from '../../components/theme/ThemedPage';
import { useBottomBarSpace } from '../../components/navigation/useBottomBarSpace';
import { useAppTheme } from '../../context/AppThemeContext';
import { useDialog } from '../../context/DialogContext';
import { DashboardStackParamList } from '../../navigation/types';
import { Colors } from '../../theme/yana';
import { rgba } from '../../theme/color';
import { log } from '../../lib/logger';
import { fetchSchoolPaymentsStatus, type SchoolPaymentsStatus } from '../../lib/schoolPaymentsAsk';

type Props = NativeStackScreenProps<DashboardStackParamList, 'SchoolPaymentsPending'>;

export function SchoolPaymentsPendingScreen({ navigation, route }: Props) {
  const { studentId, schoolName, status: initial, refused } = route.params ?? {};
  const bottomSpace = useBottomBarSpace();
  const { palette } = useAppTheme();
  const { showDialog } = useDialog();
  const [status, setStatus] = useState<SchoolPaymentsStatus | null>(initial ?? null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setStatus(await fetchSchoolPaymentsStatus(studentId));
    } catch (e) {
      log.warn('SchoolPayments', 'status', String(e));
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const school = String(status?.school_name || schoolName || '').trim() || 'The school';
  const phone = status?.phone || null;
  const shown = status?.phone_display || phone;

  const call = async () => {
    if (!phone) return;
    try {
      // Straight to the dialler: canOpenURL answers "no" for tel: on newer Android versions.
      await Linking.openURL(`tel:${phone}`);
    } catch {
      showDialog({ title: 'Could not open the phone', message: `Please dial ${shown}.`, variant: 'info', icon: 'call-outline' });
    }
  };

  return (
    <View style={styles.root}>
      <ThemedBackdrop />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottomSpace + 16, gap: 12 }}>
        <MoneyHeader title="Pay fees" subtitle={school} onBack={() => navigation.goBack()} />
        {status?.active && !refused ? (
          <View style={styles.card}>
            <Text style={styles.title}>{school} now takes online payments</Text>
            <MoneyButton label="Go to fees" icon="card" onPress={() => navigation.popTo('Accounts')} style={styles.wide} />
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <View style={[styles.icon, { backgroundColor: rgba(palette.secondary, 0.18) }]}>
                <Ionicons name="construct-outline" size={30} color={palette.primary} />
              </View>
              <Text style={styles.title}>{school} is in the process of setting up online payments</Text>
              <Text style={styles.body}>
                Call the school and ask them to finish, so you can pay fees from your phone and get the receipt at once. The more
                parents call, the sooner it is done.
              </Text>
              {phone ? (
                <>
                  <Text style={[styles.phone, { color: palette.primary }]} selectable>
                    {shown}
                  </Text>
                  <MoneyButton label="Call the school" icon="call" variant="accent" onPress={() => void call()} style={styles.wide} />
                </>
              ) : loading ? (
                <ActivityIndicator color={palette.primary} />
              ) : (
                <Text style={styles.body}>The school has not given us a phone number yet. Please ask at the school office.</Text>
              )}
            </View>
            <AskSchoolActivateCard
              schoolName={school}
              studentId={status?.student_id ?? studentId}
              ask={status?.ask ?? null}
              onAsked={(ask) => setStatus((p) => (p ? { ...p, ask } : p))}
            />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  card: { ...CARD_SURFACE, padding: 18, gap: 12, alignItems: 'center' },
  icon: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: INK, textAlign: 'center' },
  body: { fontSize: 14, lineHeight: 20, color: Colors.mutedForeground, textAlign: 'center' },
  phone: { fontSize: 26, lineHeight: 32, fontWeight: '800', letterSpacing: 0.5 },
  wide: { alignSelf: 'stretch' },
});
