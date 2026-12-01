/**
 * Explore (signed out): a preview of the parent dashboard (owner, 2026-12-01). It looks like the real one: the
 * small green top bar with the sheet rising out of it, the fees card, and the same tiles (School fees, Exams,
 * Attendance, Discipline…). Tapping a tile says "Sign in or join to see this"; fees stay payable with no account
 * (School fees and the fees card open the Pay fees tab). No courses, videos or feature lists here any more.
 * Nothing here sends a token.
 */
import React, { useCallback } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDialog } from '../../context/DialogContext';
import { useAppTheme } from '../../context/AppThemeContext';
import { MenuCard, MenuItem, rgba } from '../../components/dashboard/DashboardKit';
import { TintedPattern } from '../../components/theme/ThemedPage';
import { DashboardTileIcon } from '../dashboard/DashboardHomeScreen';
import { PARENT_DASHBOARD_SECTIONS, type DashboardAction } from '../dashboard/dashboardActions';
import { SHEET_OVERLAP, SHEET_RADIUS } from '../../constants/layout';
import { Colors } from '../../theme/yana';

type Nav = { onSignIn: () => void; onCreateAccount: () => void; onPayFees: () => void; bottomSpace: number };

const PER_ROW = 4;

function rowsOf<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += PER_ROW) rows.push(items.slice(i, i + PER_ROW));
  return rows;
}

/** Fees are payable without an account: these open the Pay fees tab instead of asking to sign in. */
const isFees = (a: DashboardAction) => a.id === 'school-fees';

export function ExplorePage({ onSignIn, onCreateAccount, onPayFees, bottomSpace }: Nav) {
  const insets = useSafeAreaInsets();
  const { palette } = useAppTheme();
  const { showDialog } = useDialog();
  const green = palette.primary;
  const yellow = palette.secondary;

  const askToJoin = useCallback(
    (what: string) =>
      showDialog({
        title: 'Sign in or join to see this',
        message: `${what} shows here for each of your children once you sign in. Joining is free and takes about two minutes.`,
        variant: 'info',
        icon: 'lock-closed-outline',
        buttons: [
          { text: 'Sign in', style: 'cancel' as const, onPress: onSignIn },
          { text: 'Join', style: 'default' as const, onPress: onCreateAccount },
        ],
      }),
    [onCreateAccount, onSignIn, showDialog],
  );

  const onTile = (a: DashboardAction) => (isFees(a) ? onPayFees() : askToJoin(a.title));

  return (
    <View style={[styles.root, { backgroundColor: green }]}>
      {/* The signed-in app's top bar, small: brand on the left, Sign in on the right. */}
      <View style={[styles.top, { paddingTop: insets.top + 8, paddingBottom: SHEET_OVERLAP + 8 }]}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <TintedPattern opacity={0.42} rows={2} />
        </View>
        <View style={styles.topRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.kicker, { color: yellow }]}>PREVIEW</Text>
            <Text style={styles.topTitle} numberOfLines={1}>
              Parent dashboard
            </Text>
          </View>
          <Pressable
            onPress={onSignIn}
            accessibilityRole="button"
            style={({ pressed }) => [styles.signInBtn, pressed && { opacity: 0.85 }]}>
            <Ionicons name="log-in-outline" size={16} color={Colors.white} />
            <Text style={styles.signInText}>Sign in</Text>
          </Pressable>
        </View>
      </View>

      <View style={[styles.sheet, { marginTop: -SHEET_OVERLAP, backgroundColor: palette.muted }]}>
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: bottomSpace + insets.bottom + 20 }}
          showsVerticalScrollIndicator={false}>
          {/* The fees card, as on the dashboard: figures hidden until sign-in; paying needs no account. */}
          <View style={[styles.feeCard, { backgroundColor: green }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.feeKicker, { color: yellow }]}>FEES BALANCE</Text>
              <Text style={styles.feeValue}>••••••</Text>
              <Text style={styles.feeCaption} numberOfLines={1}>
                Sign in to see each child's balance
              </Text>
            </View>
            <Pressable
              onPress={onPayFees}
              accessibilityRole="button"
              accessibilityLabel="Pay fees, no account needed"
              style={({ pressed }) => [styles.payBtn, { backgroundColor: yellow }, pressed && { opacity: 0.85 }]}>
              <Text style={[styles.payText, { color: green }]}>Pay fees</Text>
            </Pressable>
          </View>

          {PARENT_DASHBOARD_SECTIONS.map((section) => (
            <MenuCard key={section.id} title={section.title} style={styles.sectionCard}>
              <View style={styles.cardRows}>
                {rowsOf(section.actions).map((row, rowIndex) => (
                  <View key={`${section.id}-r${rowIndex}`} style={styles.tileRow}>
                    {row.map((action, colIndex) => (
                      <MenuItem
                        key={action.id}
                        label={action.title}
                        solid={(rowIndex + colIndex) % 2 === 0}
                        onPress={() => onTile(action)}
                        accessibilityLabel={`${action.title}. ${isFees(action) ? 'Pay fees, no account needed' : 'Sign in to see this'}`}
                        renderIcon={(c) => <DashboardTileIcon name={action.icon} size={26} color={c} />}
                      />
                    ))}
                    {row.length < PER_ROW
                      ? Array.from({ length: PER_ROW - row.length }).map((_, i) => (
                          <View key={`pad-${section.id}-${rowIndex}-${i}`} style={styles.tilePad} />
                        ))
                      : null}
                  </View>
                ))}
              </View>
            </MenuCard>
          ))}

          <Pressable onPress={onCreateAccount} hitSlop={8} accessibilityRole="link" style={styles.joinLink}>
            <Text style={styles.joinText}>
              New to Tukua? <Text style={[styles.joinEm, { color: rgba(green, 1) }]}>Join free</Text>
            </Text>
          </Pressable>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { paddingHorizontal: 16, overflow: 'hidden' },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  kicker: { fontFamily: 'Inter_700Bold', fontSize: 10.5, letterSpacing: 1 },
  topTitle: { fontFamily: 'Poppins_600SemiBold', fontSize: 17, color: Colors.white },
  signInBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  signInText: { fontFamily: 'Inter_600SemiBold', fontSize: 12.5, color: Colors.white },
  sheet: {
    flex: 1,
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
    overflow: 'hidden',
  },
  feeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 14,
  },
  feeKicker: { fontFamily: 'Inter_700Bold', fontSize: 10.5, letterSpacing: 0.8 },
  feeValue: { fontFamily: 'Poppins_700Bold', fontSize: 22, color: Colors.white, marginTop: 2 },
  feeCaption: { fontFamily: 'Inter_500Medium', fontSize: 11.5, color: 'rgba(255,255,255,0.8)' },
  payBtn: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9 },
  payText: { fontFamily: 'Poppins_600SemiBold', fontSize: 13 },
  sectionCard: { marginBottom: 14 },
  cardRows: { gap: 14 },
  tileRow: { flexDirection: 'row' },
  tilePad: { flex: 1 },
  joinLink: { alignSelf: 'center', marginTop: 6 },
  joinText: { fontFamily: 'Inter_400Regular', fontSize: 13, color: Colors.mutedForeground },
  joinEm: { fontFamily: 'Poppins_600SemiBold' },
});
