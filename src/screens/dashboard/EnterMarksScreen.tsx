/**
 * Teacher → Enter marks, step 1: pick the exam (as on Desk: Assessments → Fill marks).
 *
 * Owner, 2026-12-05: "make it like Desk. You select exam, then you get a form with students and marks editable."
 * Exams open for marking come first (the current one on top) with the teacher's own progress on each: how many
 * of their classes × subjects are on it and how many marks are still to enter (from the server's entry status,
 * which only counts the signed-in teacher's own rows). Closed exams follow, in batches. Tap an exam → the marks
 * table (EnterMarksEntry), where the class and subject are picked from a dropdown.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { DashboardStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../context/AppThemeContext';
import { useDeskAuth } from '../../context/DeskAuthContext';
import { log } from '../../lib/logger';
import {
  examDisplayName,
  fetchMyExamSlots,
  fetchTeacherExams,
  isExamClosed,
  isExamCurrent,
  sortExamsForMarking,
  type DeskExam,
  type ExamSlot,
  clearTeacherReadCache,
} from '../../lib/teacherPortalApi';
import { INK } from '../../components/theme/ThemedPage';
import { rgba } from '../../theme/color';
import { Skeleton } from '../../components/ui/Skeleton';
import {
  ErrorState,
  ListSkeleton,
  ModuleScrollPage,
  MUTED_INK,
  SectionLabel,
  ShowMoreButton,
  StateCard,
  StatusPill,
  SurfaceCard,
  useClientPager,
} from '../../components/ui/ModuleKit';

type Props = NativeStackScreenProps<DashboardStackParamList, 'EnterMarks'>;

/** Progress is loaded for this many open exams (each is one small request). */
const PROGRESS_FOR = 6;

type Progress = { state: 'loading' } | { state: 'error' } | { state: 'ok'; slots: ExamSlot[] };

export function EnterMarksScreen({ navigation }: Props) {
  const { palette } = useAppTheme();
  const { deskUser, persona } = useDeskAuth();
  const teacherId = String(deskUser?.id ?? deskUser?.user_id ?? '').trim();

  const [exams, setExams] = useState<DeskExam[]>([]);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (soft = false) => {
      if (!soft) setLoading(true);
      setError(null);
      try {
        const list = sortExamsForMarking(await fetchTeacherExams(40));
        setExams(list);
        const open = list.filter((e) => !isExamClosed(e)).slice(0, PROGRESS_FOR);
        setProgress(Object.fromEntries(open.map((e) => [e.id, { state: 'loading' } as Progress])));
        setLoading(false);
        await Promise.all(
          open.map(async (e) => {
            try {
              const slots = await fetchMyExamSlots(e.id, teacherId, { onlyMine: persona === 'teacher' });
              setProgress((p) => ({ ...p, [e.id]: { state: 'ok', slots } }));
            } catch {
              setProgress((p) => ({ ...p, [e.id]: { state: 'error' } }));
            }
          }),
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        log.warn('EnterMarks', msg);
        setError(msg);
        setExams([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [teacherId, persona],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const openExams = useMemo(() => exams.filter((e) => !isExamClosed(e)), [exams]);
  const closedExams = useMemo(() => exams.filter(isExamClosed), [exams]);
  const closedPager = useClientPager(closedExams, 8);

  const openExam = (exam: DeskExam) =>
    navigation.navigate('EnterMarksEntry', { examId: exam.id, title: examDisplayName(exam), closed: isExamClosed(exam) });

  const renderExam = (exam: DeskExam) => {
    const closed = isExamClosed(exam);
    const current = isExamCurrent(exam);
    const p = progress[exam.id];
    let line: React.ReactNode = (
      <Text style={styles.meta} numberOfLines={1}>
        {[exam.term, exam.academic_year ?? exam.academicyear ?? exam.year, exam.exam_type].filter(Boolean).join(' · ') || 'Exam'}
      </Text>
    );
    let barFrac: number | null = null;
    let pendingTotal = 0;
    if (p?.state === 'loading') {
      line = <Skeleton height={10} width="55%" style={{ marginTop: 6 }} />;
    } else if (p?.state === 'ok') {
      const seeded = p.slots.filter((s) => s.seeded);
      const total = seeded.reduce((a, s) => a + s.total, 0);
      const entered = seeded.reduce((a, s) => a + s.entered, 0);
      pendingTotal = seeded.reduce((a, s) => a + s.pending, 0);
      barFrac = total > 0 ? entered / total : null;
      const n = p.slots.length;
      line = (
        <Text style={styles.meta} numberOfLines={1}>
          {n === 0
            ? 'None of your classes on this exam yet'
            : `${n} class${n === 1 ? '' : 'es'} · ${total > 0 ? `${entered} of ${total} marks entered` : 'not started'}`}
        </Text>
      );
    }
    return (
      <SurfaceCard
        key={exam.id}
        onPress={() => openExam(exam)}
        accessibilityLabel={`${closed ? 'View marks for' : 'Enter marks for'} ${examDisplayName(exam)}`}>
        <View style={styles.row}>
          <View style={[styles.icon, { backgroundColor: rgba(palette.primary, closed ? 0.05 : 0.09) }]}>
            <Ionicons name={closed ? 'lock-closed-outline' : 'create-outline'} size={18} color={closed ? MUTED_INK : palette.primary} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.title} numberOfLines={2}>
              {examDisplayName(exam)}
            </Text>
            {line}
          </View>
          {current ? (
            <StatusPill label="Current" tone="accent" />
          ) : closed ? (
            <StatusPill label="View only" tone="neutral" icon="eye-outline" />
          ) : pendingTotal > 0 ? (
            <StatusPill label={`${pendingTotal} to enter`} tone="warning" />
          ) : (
            <StatusPill label="Open" tone="primary" />
          )}
          <Ionicons name="chevron-forward" size={18} color={MUTED_INK} />
        </View>
        {barFrac != null ? (
          <View style={[styles.bar, { backgroundColor: rgba(palette.primary, 0.08) }]}>
            <View
              style={[
                styles.barFill,
                { width: `${Math.round(barFrac * 100)}%`, backgroundColor: barFrac >= 1 ? '#067647' : palette.primary },
              ]}
            />
          </View>
        ) : null}
      </SurfaceCard>
    );
  };

  return (
    <ModuleScrollPage
      title="Enter marks"
      description="Pick an exam. Next you choose your class and subject and fill the marks table."
      onBack={() => navigation.goBack()}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        clearTeacherReadCache();
        void load(true);
      }}>
      {loading ? (
        <ListSkeleton rows={5} height={68} />
      ) : error ? (
        <ErrorState title="Couldn’t load exams" message={error} onRetry={() => void load()} />
      ) : exams.length === 0 ? (
        <StateCard icon="clipboard-outline" title="No exams yet" body="When the school office creates an exam, it shows here." />
      ) : (
        <>
          <SurfaceCard
            style={styles.scanCard}
            onPress={() => navigation.navigate('ScanMarksheet')}
            accessibilityLabel="Scan a mark sheet instead">
            <View style={[styles.icon, { backgroundColor: rgba(palette.secondary, 0.22) }]}>
              <Ionicons name="camera-outline" size={18} color={palette.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title}>Have a paper mark sheet?</Text>
              <Text style={styles.meta}>Scan it: photo → marks read for you (uses tokens).</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={MUTED_INK} />
          </SurfaceCard>

          <SectionLabel>{`Open for marking · ${openExams.length}`}</SectionLabel>
          {openExams.length === 0 ? (
            <StateCard icon="checkmark-done-outline" title="No exam is open for marking" body="Closed exams are listed below; only the school office can change their marks." />
          ) : (
            openExams.map(renderExam)
          )}

          {closedExams.length ? (
            <>
              <SectionLabel>{`Closed · view marks only · ${closedExams.length}`}</SectionLabel>
              {closedPager.visible.map(renderExam)}
              {closedPager.hasMore ? (
                <ShowMoreButton shown={closedPager.shown} total={closedPager.total} onPress={closedPager.showMore} />
              ) : null}
            </>
          ) : null}
        </>
      )}
    </ModuleScrollPage>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '800', color: INK },
  meta: { marginTop: 3, fontSize: 12, color: MUTED_INK },
  bar: { height: 6, borderRadius: 3, marginTop: 12, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
  scanCard: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
