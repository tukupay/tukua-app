/**
 * The learner switcher in the app header (owner, 2026-11-29: "make the student switcher clearly visible"). A chip
 * with the selected learner's photo, name and class; tapping it opens the list of linked learners (photo, name,
 * class, school, a lock when that learner's subscription is off). Picking one switches the whole app to them.
 * Below the list: link another child, or change school / role (the full picker).
 */
import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDeskAuth } from '../../context/DeskAuthContext';
import { useAppTheme } from '../../context/AppThemeContext';
import { useLearnerAccess } from '../../context/LearnerAccessContext';
import { ProfileAvatar } from './ProfileAvatar';
import { Colors } from '../../theme/yana';
import { rgba } from '../../theme/color';
import { navigateDashboard } from '../../navigation/rootNavigation';
import type { LinkedStudent } from '../../lib/orgRoles';

/** One row per child (a child linked at two schools is listed once per school, as the picker does). */
function useLearners(): LinkedStudent[] {
  const { linkedStudents } = useDeskAuth();
  return useMemo(() => {
    const seen = new Set<string>();
    return linkedStudents.filter((s) => {
      const k = `${s.id}:${s.schoolId}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [linkedStudents]);
}

/** True when the header should show the switcher (parent hat with at least one linked learner). */
export function useShowsLearnerSwitcher(): boolean {
  const { persona, selectedStudent } = useDeskAuth();
  const learners = useLearners();
  return persona === 'parent' && (learners.length > 0 || Boolean(selectedStudent));
}

export function LearnerSwitcher({ size = 'large' }: { size?: 'large' | 'compact' }) {
  const insets = useSafeAreaInsets();
  const { palette } = useAppTheme();
  const { selectedStudent, selectStudent, requestSchoolChange } = useDeskAuth();
  const { access } = useLearnerAccess();
  const learners = useLearners();
  const [open, setOpen] = useState(false);
  const accent = palette.secondary;

  const name = selectedStudent?.name || 'Select learner';
  const firstName = name.split(/\s+/)[0];
  const meta = [selectedStudent?.className, size === 'large' ? selectedStudent?.schoolName : null]
    .filter(Boolean)
    .join(' · ');
  const locked = access.known && !access.active;
  const large = size === 'large';

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Learner: ${name}${meta ? `, ${meta}` : ''}. Change learner`}
        style={({ pressed }) => [large ? styles.chipLarge : styles.chipCompact, pressed && { opacity: 0.85 }]}>
        <View style={[styles.avatarRing, { borderColor: accent }, !large && styles.avatarRingCompact]}>
          <ProfileAvatar name={name} uri={selectedStudent?.avatarUrl ?? null} size={large ? 36 : 24} />
        </View>
        <View style={styles.chipText}>
          <Text style={large ? styles.chipName : styles.chipNameCompact} numberOfLines={1}>
            {large ? name : firstName}
          </Text>
          {meta ? (
            <Text style={large ? styles.chipMeta : styles.chipMetaCompact} numberOfLines={1}>
              {meta}
            </Text>
          ) : null}
        </View>
        {locked && large ? (
          <View style={[styles.lockPill, { backgroundColor: rgba(accent, 0.2) }]}>
            <Ionicons name="lock-closed" size={10} color={accent} />
            <Text style={[styles.lockPillText, { color: accent }]}>Not subscribed</Text>
          </View>
        ) : null}
        <View style={[styles.chevron, !large && styles.chevronCompact]}>
          <Ionicons name="chevron-down" size={large ? 16 : 14} color={accent} />
        </View>
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.overlay} onPress={() => setOpen(false)}>
          <Pressable
            style={[styles.sheet, { paddingBottom: 18 + insets.bottom }]}
            onPress={(e) => e.stopPropagation()}>
            <View style={styles.grabber} />
            <Text style={styles.sheetTitle}>Your learners</Text>
            <Text style={styles.sheetSub}>Pick whose fees, results and attendance to show.</Text>
            <ScrollView style={styles.list} contentContainerStyle={{ gap: 8 }}>
              {learners.map((s) => {
                const on = s.id === selectedStudent?.id && s.schoolId === selectedStudent?.schoolId;
                return (
                  <Pressable
                    key={`${s.id}:${s.schoolId}`}
                    onPress={() => {
                      setOpen(false);
                      if (!on) void selectStudent(s);
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${s.name}${s.className ? `, ${s.className}` : ''}, ${s.schoolName}`}
                    style={({ pressed }) => [
                      styles.row,
                      on && { borderColor: palette.primary, backgroundColor: rgba(palette.primary, 0.05) },
                      pressed && { opacity: 0.85 },
                    ]}>
                    <ProfileAvatar name={s.name} uri={s.avatarUrl ?? null} size={44} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.rowName} numberOfLines={1}>
                        {s.name}
                      </Text>
                      <Text style={styles.rowMeta} numberOfLines={1}>
                        {[s.className, s.admissionNumber ? `#${s.admissionNumber}` : null, s.schoolName]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                    <Ionicons
                      name={on ? 'checkmark-circle' : 'ellipse-outline'}
                      size={22}
                      color={on ? palette.primary : Colors.border}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
            <View style={styles.footer}>
              <Pressable
                style={styles.footerBtn}
                accessibilityRole="button"
                onPress={() => {
                  setOpen(false);
                  navigateDashboard('JoinSchool', { preferRole: 'parent' });
                }}>
                <Ionicons name="person-add-outline" size={18} color={palette.primary} />
                <Text style={[styles.footerText, { color: palette.primary }]}>Link a child</Text>
              </Pressable>
              <Pressable
                style={styles.footerBtn}
                accessibilityRole="button"
                onPress={() => {
                  setOpen(false);
                  void requestSchoolChange();
                }}>
                <Ionicons name="swap-horizontal" size={18} color={palette.primary} />
                <Text style={[styles.footerText, { color: palette.primary }]}>School or role</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  chipLarge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 7,
    paddingLeft: 7,
    paddingRight: 10,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.26)',
  },
  chipCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 3,
    paddingLeft: 3,
    paddingRight: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.26)',
    maxWidth: 170,
  },
  avatarRing: {
    borderRadius: 999,
    borderWidth: 2,
    padding: 1,
  },
  avatarRingCompact: { borderWidth: 1.5, padding: 0 },
  chipText: { flexShrink: 1, minWidth: 0, flexGrow: 1 },
  chipName: { fontFamily: 'Poppins_600SemiBold', fontSize: 15, color: Colors.white },
  chipMeta: { fontFamily: 'Inter_500Medium', fontSize: 11.5, color: 'rgba(255,255,255,0.78)', marginTop: -1 },
  chipNameCompact: { fontFamily: 'Inter_600SemiBold', fontSize: 12, color: Colors.white },
  chipMetaCompact: { fontFamily: 'Inter_500Medium', fontSize: 10, color: 'rgba(255,255,255,0.75)' },
  lockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  lockPillText: { fontFamily: 'Inter_700Bold', fontSize: 10 },
  chevron: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  chevronCompact: { width: 20, height: 20, borderRadius: 10, backgroundColor: 'transparent' },
  overlay: { flex: 1, backgroundColor: 'rgba(4,31,24,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 10,
    maxHeight: '80%',
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border, marginBottom: 12 },
  sheetTitle: { fontFamily: 'Poppins_600SemiBold', fontSize: 17, color: Colors.foreground },
  sheetSub: { fontFamily: 'Inter_400Regular', fontSize: 12.5, color: Colors.mutedForeground, marginTop: 2, marginBottom: 12 },
  list: { flexGrow: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.white,
  },
  rowName: { fontFamily: 'Poppins_600SemiBold', fontSize: 14.5, color: Colors.foreground },
  rowMeta: { fontFamily: 'Inter_400Regular', fontSize: 12, color: Colors.mutedForeground, marginTop: 1 },
  footer: { flexDirection: 'row', gap: 10, marginTop: 14 },
  footerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.muted,
  },
  footerText: { fontFamily: 'Inter_700Bold', fontSize: 13.5 },
});
