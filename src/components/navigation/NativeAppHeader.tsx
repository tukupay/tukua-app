import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../context/AuthContext';
import { useDialog } from '../../context/DialogContext';
import { useWebViewControl } from '../../context/WebViewControlContext';
import { biometricEnableMessage, enableBiometrics } from '../../lib/biometrics';
import { toggleSavageMode } from '../../lib/userPreferences';
import { hideSystemStatusBar } from '../ImmersiveSystemBars';
import { ProfileAvatar } from './ProfileAvatar';
import { TokenBalancePill } from './TokenBalancePill';
import { NativeChatDrawer } from './NativeChatDrawer';
import { Colors } from '../../theme/yana';
import { rgba as hexToRgba } from '../../theme/color';
import { FLOATING_HEADER_BODY as NATIVE_HEADER_BODY_HEIGHT, SHEET_OVERLAP } from '../../constants/layout';
import { navigateDashboard, navigateProfile } from '../../navigation/rootNavigation';
import { useAppTheme } from '../../context/AppThemeContext';
import { TintedPattern } from '../theme/ThemedPage';
import { useAppHeader } from '../../context/AppHeaderContext';
import { useDeskAuth } from '../../context/DeskAuthContext';
import { LearnerSwitcher, useShowsLearnerSwitcher } from './LearnerSwitcher';

export { NATIVE_HEADER_BODY_HEIGHT };

const SAVAGE_ON_OPACITY = 1;
const SAVAGE_OFF_OPACITY = 0.35;
/** Same whitened maths pattern strength as the old floating bar. */
const BAR_PATTERN_OPACITY = 0.42;

function greetingNow(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Bar look (owner, 2026-11-07: "the theme you have used in landing"): the shared AppTopBar shell (flat
 * palette.primary, whitened maths pattern, wave lip inside FLOATING_HEADER_GAP, then the one allowed fade).
 */
export function NativeAppHeader() {
  const insets = useSafeAreaInsets();
  const { palette } = useAppTheme();
  const { profile, logout, session, savageMode, setSavageMode } = useAuth();
  const { showDialog } = useDialog();
  const { jumpToTab, activeTabPath } = useWebViewControl();
  const [open, setOpen] = useState(false);
  const [chatsOpen, setChatsOpen] = useState(false);
  const savageOpacity = useRef(new Animated.Value(SAVAGE_OFF_OPACITY)).current;
  const showSavageToggle = activeTabPath === '/chat';
  const accent = palette.secondary;

  useEffect(() => {
    if (!session?.user) {
      savageOpacity.setValue(SAVAGE_OFF_OPACITY);
      return;
    }
    savageOpacity.setValue(savageMode ? SAVAGE_ON_OPACITY : SAVAGE_OFF_OPACITY);
  }, [session?.user?.id, savageMode, savageOpacity]);

  const handleSavageToggle = useCallback(async () => {
    try {
      const enabled = await toggleSavageMode();
      if (enabled === null) {
        showDialog({
          title: 'Sign in required',
          message: 'Sign in to toggle savage mode.',
          variant: 'warning',
          icon: 'flame-outline',
        });
        return;
      }
      setSavageMode(enabled);
      Animated.timing(savageOpacity, {
        toValue: enabled ? SAVAGE_ON_OPACITY : SAVAGE_OFF_OPACITY,
        duration: 220,
        useNativeDriver: true,
      }).start();
      showDialog({
        title: enabled ? 'Savage mode ON 😏' : 'Savage mode off',
        message: enabled
          ? 'Tukua will respond with extra wit. Enjoy responsibly.'
          : 'Back to the regular Tukua tone.',
        variant: 'success',
        icon: 'flame-outline',
      });
    } catch {
      showDialog({
        title: 'Could not update',
        message: 'Savage mode failed to save. Try again.',
        variant: 'danger',
        icon: 'flame-outline',
      });
    }
  }, [savageOpacity, setSavageMode, showDialog]);

  const displayName = profile?.fullName?.trim() || profile?.email?.split('@')[0] || 'Account';
  const avatarUrl = useMemo(() => {
    const candidates = [
      profile?.avatarUrl,
      session?.user?.user_metadata?.avatar_url as string | undefined,
      session?.user?.user_metadata?.profile_image_url as string | undefined,
      session?.user?.user_metadata?.picture as string | undefined,
    ];
    for (const c of candidates) {
      if (typeof c === 'string' && c.trim()) return c.trim();
    }
    return null;
  }, [profile?.avatarUrl, session?.user?.user_metadata]);

  const closeAnd = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  const openProfileScreen = useCallback(
    (screen: 'ProfileHome' | 'Balances' | 'Preferences' | 'ProfileThemes') => {
      jumpToTab('Profile');
      setTimeout(() => navigateProfile(screen), 0);
    },
    [jumpToTab],
  );

  const handleEnableBiometrics = useCallback(() => {
    const email = session?.user?.email;
    if (!email) return;
    setOpen(false);
    void (async () => {
      const result = await enableBiometrics(email);
      hideSystemStatusBar();
      if (result.ok) {
        showDialog({
          title: 'Biometrics enabled',
          message: 'Fingerprint or face unlock is ready on the login screen.',
          variant: 'success',
          icon: 'finger-print-outline',
        });
        return;
      }
      showDialog({
        title: 'Could not enable biometrics',
        message: biometricEnableMessage(result.reason),
        variant: 'warning',
        icon: 'finger-print-outline',
      });
    })();
  }, [session?.user?.email, showDialog]);

  const handleLogout = useCallback(() => {
    setOpen(false);
    showDialog({
      title: 'Sign out of Tukua?',
      message: 'You will need to sign in again to access your chats and courses.',
      variant: 'danger',
      icon: 'log-out-outline',
      buttons: [
        { text: 'Stay signed in', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: () => logout() },
      ],
    });
  }, [logout, showDialog]);

  /**
   * Account menu only (owner, 2026-11-07: "remove apps and etc."). Gone from here: New chat and AI models
   * (chat drawer and chat screen), Apps, Balances & tokens (the balance pill in this bar), Courses and
   * Dashboard (bottom tabs).
   */
  const menuSections = useMemo(
    () => [
      {
        title: 'Account',
        items: [
          {
            id: 'profile',
            label: 'Profile',
            icon: 'person-outline' as const,
            onPress: () => openProfileScreen('ProfileHome'),
          },
          {
            id: 'notifications',
            label: 'Notifications',
            icon: 'notifications-outline' as const,
            onPress: () => navigateDashboard('Notifications'),
          },
          {
            id: 'settings',
            label: 'Settings',
            icon: 'settings-outline' as const,
            onPress: () => openProfileScreen('Preferences'),
          },
          {
            id: 'themes',
            label: 'Theme',
            icon: 'color-palette-outline' as const,
            onPress: () => openProfileScreen('ProfileThemes'),
          },
          {
            id: 'biometrics',
            label: 'Fingerprint login',
            icon: 'finger-print-outline' as const,
            onPress: handleEnableBiometrics,
          },
          {
            id: 'logout',
            label: 'Sign out',
            icon: 'log-out-outline' as const,
            destructive: true,
            onPress: handleLogout,
          },
        ],
      },
    ],
    [handleEnableBiometrics, handleLogout, openProfileScreen],
  );

  const header = useAppHeader();
  const showSwitcher = useShowsLearnerSwitcher();
  const { width: screenW } = useWindowDimensions();
  const [cardH, setCardH] = useState(0);
  const patternRows = Math.ceil(Math.max(cardH, 120) / Math.max(1, screenW)) + 1;
  const onCardLayout = useCallback((e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height);
    setCardH((prev) => (Math.abs(prev - h) > 1 ? h : prev));
  }, []);
  const big = header.isDashboardHome;
  const { personaLabel, persona, schools, schoolRoleOptions, linkedStudents, requestSchoolChange } = useDeskAuth();
  // Hats without the learner switcher keep a swap button (school or role) on the dashboard card.
  const canSwitchContext =
    !showSwitcher && (schools.length > 1 || schoolRoleOptions.length > 1 || (linkedStudents.length === 0 && schools.length >= 1));

  return (
    <>
      {/* The curved app card (owner, 2026-11-29): part of the layout on every screen. Top controls, then the page
          title (and Back) with the learner switcher, then (dashboard) the figures. The page sheet below rises out
          of its bottom edge with rounded corners (MainTabs). Flat palette.primary + whitened maths pattern. */}
      <View
        onLayout={onCardLayout}
        style={[
          styles.card,
          { backgroundColor: palette.primary, paddingTop: insets.top + 4, paddingBottom: SHEET_OVERLAP + (big ? 14 : 10) },
        ]}>
        <View pointerEvents="none" style={styles.patternFill}>
          <TintedPattern opacity={BAR_PATTERN_OPACITY} rows={patternRows} />
        </View>
        <View style={styles.controlsRow}>
        <TouchableOpacity
          style={styles.chatsBtn}
          onPress={() => setChatsOpen(true)}
          accessibilityLabel="Open chats">
          <Ionicons name="menu" size={20} color={Colors.white} />
        </TouchableOpacity>

        <TokenBalancePill />

        <View style={styles.actions}>
          {showSavageToggle ? (
            <TouchableOpacity
              style={[
                styles.savageBtn,
                savageMode && { borderColor: accent, backgroundColor: hexToRgba(accent, 0.22) },
              ]}
              onPress={() => void handleSavageToggle()}
              accessibilityLabel={savageMode ? 'Savage mode on' : 'Savage mode off'}
              accessibilityRole="button">
              <Animated.Text style={[styles.savageEmoji, { opacity: savageOpacity }]}>😏</Animated.Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={styles.menuTrigger}
            onPress={() => setOpen(true)}
            accessibilityLabel="Open menu">
            <View style={[styles.avatarRing, { borderColor: accent }]}>
              <ProfileAvatar name={displayName} uri={avatarUrl} size={22} />
            </View>
            <Text style={styles.userName} numberOfLines={1}>
              {displayName}
            </Text>
            <Ionicons name="chevron-down" size={16} color={accent} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.signOutBtn}
            onPress={handleLogout}
            accessibilityLabel="Sign out">
            <Ionicons name="log-out-outline" size={18} color={Colors.white} />
          </TouchableOpacity>
        </View>
        </View>

        <View style={[styles.titleRow, big && styles.titleRowBig]}>
          {header.canGoBack ? (
            <TouchableOpacity
              onPress={header.goBack}
              hitSlop={10}
              style={styles.backBtn}
              accessibilityRole="button"
              accessibilityLabel="Back">
              <Ionicons name="chevron-back" size={22} color={accent} />
            </TouchableOpacity>
          ) : null}
          <View style={styles.titleCol}>
            {big ? (
              <Text style={styles.kicker} numberOfLines={1}>
                {greetingNow()}, {displayName.split(/\s+/)[0]}
                {personaLabel && persona !== 'individual' ? ` · ${personaLabel}` : ''}
              </Text>
            ) : null}
            <Text style={[styles.pageTitle, big && styles.pageTitleBig]} numberOfLines={1} accessibilityRole="header">
              {header.title}
            </Text>
          </View>
          {big ? (
            <View style={styles.titleActions}>
              {canSwitchContext ? (
                <TouchableOpacity
                  style={styles.roundBtn}
                  onPress={() => void requestSchoolChange()}
                  accessibilityRole="button"
                  accessibilityLabel="Switch school or role">
                  <Ionicons name="swap-horizontal" size={18} color={Colors.white} />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={styles.roundBtn}
                onPress={() => navigateDashboard('Notifications')}
                accessibilityRole="button"
                accessibilityLabel="Notifications">
                <Ionicons name="notifications-outline" size={18} color={Colors.white} />
              </TouchableOpacity>
            </View>
          ) : showSwitcher ? (
            <LearnerSwitcher size="compact" />
          ) : null}
        </View>

        {big && showSwitcher ? (
          <View style={styles.switcherRow}>
            <LearnerSwitcher size="large" />
          </View>
        ) : null}

        {big && header.extra ? <View style={styles.extra}>{header.extra}</View> : null}
      </View>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={[styles.overlay, { paddingTop: insets.top + 48 }]} onPress={() => setOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHeader}>
              <View style={styles.sheetHeaderRow}>
                <ProfileAvatar name={displayName} uri={avatarUrl} size={40} />
                <View style={styles.sheetHeaderText}>
                  <Text style={styles.sheetName}>{displayName}</Text>
                  {profile?.email ? <Text style={styles.sheetEmail}>{profile.email}</Text> : null}
                </View>
              </View>
            </View>

            <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
              {menuSections.map((section) => (
                <View key={section.title} style={styles.section}>
                  <Text style={styles.sectionTitle}>{section.title}</Text>
                  {section.items.map((item) => (
                    <TouchableOpacity
                      key={item.id}
                      style={styles.menuRow}
                      onPress={() => closeAnd(item.onPress)}>
                      <Ionicons
                        name={item.icon}
                        size={20}
                        color={
                          'destructive' in item && item.destructive
                            ? Colors.destructive
                            : palette.primary
                        }
                      />
                      <Text
                        style={[
                          styles.menuLabel,
                          'destructive' in item && item.destructive && styles.menuLabelDestructive,
                        ]}>
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <NativeChatDrawer visible={chatsOpen} onClose={() => setChatsOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    overflow: 'hidden',
    zIndex: 1,
  },
  patternFill: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    minHeight: NATIVE_HEADER_BODY_HEIGHT,
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginTop: 6,
    gap: 8,
    minHeight: 34,
  },
  titleRowBig: { marginTop: 8 },
  backBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    marginLeft: -6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleCol: { flex: 1, minWidth: 0 },
  kicker: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
    color: 'rgba(255,255,255,0.78)',
  },
  pageTitle: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 18,
    color: Colors.white,
  },
  pageTitleBig: { fontSize: 22, marginTop: -2 },
  roundBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  titleActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  switcherRow: { paddingHorizontal: 16, marginTop: 10 },
  extra: { paddingHorizontal: 16, marginTop: 10 },
  avatarRing: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatsBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    backgroundColor: 'rgba(255,255,255,0.10)',
    flexShrink: 0,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    justifyContent: 'flex-end',
    minWidth: 0,
  },
  savageBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    backgroundColor: 'rgba(255,255,255,0.10)',
    flexShrink: 0,
  },
  savageEmoji: {
    fontSize: 14,
    lineHeight: 17,
  },
  menuTrigger: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 3,
    paddingRight: 9,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    maxWidth: 150,
    minWidth: 0,
  },
  signOutBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    backgroundColor: 'rgba(255,255,255,0.10)',
    flexShrink: 0,
  },
  userName: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
    color: Colors.white,
    fontFamily: 'Inter_600SemiBold',
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingRight: 12,
  },
  sheet: {
    width: 280,
    maxHeight: '78%',
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  sheetHeader: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    backgroundColor: Colors.primaryLight,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sheetHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  sheetName: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.foreground,
    fontFamily: 'Poppins_600SemiBold',
  },
  sheetEmail: {
    marginTop: 2,
    fontSize: 11,
    color: Colors.mutedForeground,
    fontFamily: 'Inter_400Regular',
  },
  sheetScroll: { paddingVertical: 6 },
  section: { paddingHorizontal: 8, paddingBottom: 4 },
  sectionTitle: {
    fontSize: 10,
    fontWeight: '700',
    color: Colors.mutedForeground,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontFamily: 'Inter_600SemiBold',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 10,
  },
  menuLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.foreground,
    fontFamily: 'Inter_500Medium',
  },
  menuLabelDestructive: {
    color: Colors.destructive,
  },
});
