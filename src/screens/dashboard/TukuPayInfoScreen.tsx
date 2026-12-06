/**
 * TukuPay — a short explanation and a big "Download TukuPay" button. The wallet screens themselves are
 * off the navigation (owner, 2026-12-05); teachers also see how parents' tips reach them.
 */
import React from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { DashboardStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../context/AppThemeContext';
import { useDeskAuth } from '../../context/DeskAuthContext';
import { INK } from '../../components/theme/ThemedPage';
import { rgba } from '../../theme/color';
import { ModuleScrollPage, MUTED_INK, SurfaceCard } from '../../components/ui/ModuleKit';
import { PrimaryButton } from '../../components/discipline/DisciplineParts';
import { openTukuPayStore } from '../pay/tukuPayLink';

type Props = NativeStackScreenProps<DashboardStackParamList, 'TukuPayInfo'>;

const TUKUPAY_SITE = 'https://tuku.money';

async function downloadTukuPay(): Promise<void> {
  try {
    await openTukuPayStore();
  } catch {
    await Linking.openURL(TUKUPAY_SITE).catch(() => undefined);
  }
}

export function TukuPayInfoScreen({ navigation }: Props) {
  const { palette } = useAppTheme();
  const { persona } = useDeskAuth();
  const isTeacher = persona === 'teacher';

  return (
    <ModuleScrollPage title="TukuPay" description="Kenya’s wallet app for paying and getting paid." onBack={() => navigation.goBack()}>
      <SurfaceCard>
        <View style={styles.row}>
          <View style={[styles.icon, { backgroundColor: rgba(palette.secondary, 0.18) }]}>
            <Ionicons name="wallet-outline" size={22} color={INK} />
          </View>
          <Text style={styles.title}>What is TukuPay?</Text>
        </View>
        <Text style={styles.body}>
          TukuPay is a wallet on your phone number. Send and receive money with M-Pesa, pay bills, and keep school
          payments in one place. Your money stays in your own TukuPay account, protected by your PIN.
        </Text>
      </SurfaceCard>

      {isTeacher ? (
        <SurfaceCard>
          <View style={styles.row}>
            <View style={[styles.icon, { backgroundColor: rgba(palette.primary, 0.14) }]}>
              <Ionicons name="heart-outline" size={22} color={palette.primary} />
            </View>
            <Text style={styles.title}>Tips from parents</Text>
          </View>
          <Text style={styles.body}>
            You can receive tips from parents in TukuPay. Parents’ tips go straight to the TukuPay account on your phone
            number — if your number isn’t on TukuPay, the tip can’t reach you.
          </Text>
        </SurfaceCard>
      ) : null}

      <View style={styles.cta}>
        <PrimaryButton label="Download TukuPay" icon="download-outline" tone="accent" size="lg" onPress={() => void downloadTukuPay()} />
      </View>
    </ModuleScrollPage>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '800', color: INK },
  body: { fontSize: 15, lineHeight: 22, color: MUTED_INK },
  cta: { marginTop: 8 },
});
