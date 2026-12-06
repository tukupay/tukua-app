/**
 * The teacher's working dashboard (owner, 2026-12-05: "analyse the full teachers dashboard, we need to improve it so
 * much"). Shown on the dashboard home under the hero card, for the teacher persona:
 *
 * - Quick actions: Enter marks, Scan marks, Timetable, Register (the four things a teacher does daily); row 2:
 *   Discipline, AI assistants (with the connected assistants under it), Gate check-in, Tukua AI (yellow, glowing).
 * - Today: today's lessons in order, the one on now / next marked; taps open the timetable grid.
 * - Marks to enter: for the current exam (else the newest open one), each of the teacher's classes × subjects with
 *   marks still missing, with a progress bar; a tap opens the marks table on that class and subject.
 *
 * Owner, 2026-12-05:
 * - Class performance is not a quick-access item: it moved to <ClassPerformanceCard>, shown at the foot of the
 *   dashboard and at the top of Reports.
 * - Attendance opens the native class register (ClassRegister), not the Desk web page (which never loaded on phones
 *   without a Desk web host, and took long where it did).
 * - The school office uses the same layout (variant "office"): its quick actions are the office powers the API lets
 *   that person use (register, fees, discipline review, learners …); Today / Marks to enter show only when they teach.
 *
 * Every block loads on its own and shows a skeleton, a short line with Retry, or nothing (the tiles below still
 * work). The marks block and the timetable load in parallel. It reloads when the dashboard comes back into view
 * (after entering marks), at most every 20 s.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../../context/AppThemeContext';
import { useDeskAuth } from '../../context/DeskAuthContext';
import type { DashboardStackParamList } from '../../navigation/types';
import {
  examDisplayName,
  examSlotKey,
  fetchExamAggregates,
  fetchMyExamSlots,
  fetchTeacherExams,
  fetchTeacherTimetable,
  fetchTimetableNames,
  isExamClosed,
  nameTimetableEntries,
  pickDefaultExam,
  sortExamsForMarking,
  type DeskExam,
  type ExamSlot,
} from '../../lib/teacherPortalApi';
import { MenuCard, MenuItem, ViewAllPill, INK, rgba } from './DashboardKit';
import { holdsAnyRole } from '../../lib/deskRoles';
import type { DashboardAction } from '../../screens/dashboard/dashboardActions';
import { Skeleton } from '../ui/Skeleton';
import { MUTED_INK, StatusPill, num } from '../ui/ModuleKit';

type Nav = NativeStackNavigationProp<DashboardStackParamList>;

type Lesson = { id: string; start: string; end: string; subject: string; className: string; room: string };
type Perf = { key: string; className: string; subjectName: string; mean: number; grade: string };

type Block<T> = { state: 'loading' } | { state: 'error' } | { state: 'ok'; data: T };

const RELOAD_MS = 20_000;
const DAY = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

function dayIdx(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isNaN(n)) return n >= 0 && n <= 6 ? n : null;
  const i = DAY.findIndex((d) => String(raw).toLowerCase().startsWith(d));
  return i >= 0 ? i : null;
}

function mins(v: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(v);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function todaysLessons(data: unknown, now: Date): Lesson[] {
  let rows: Array<Record<string, unknown>> = [];
  if (Array.isArray(data)) rows = data as Array<Record<string, unknown>>;
  else if (data && typeof data === 'object') {
    const o = data as Record<string, unknown>;
    for (const k of ['entries', 'items', 'data']) if (Array.isArray(o[k])) rows = o[k] as Array<Record<string, unknown>>;
  }
  const today = (now.getDay() + 6) % 7;
  return rows
    .filter((r) => dayIdx(r.day_of_week) === today)
    .map((r, i) => ({
      id: String(r.id ?? i),
      start: String(r.period_start_time ?? r.period_start ?? r.start_time ?? '').slice(0, 5),
      end: String(r.period_end_time ?? r.period_end ?? r.end_time ?? '').slice(0, 5),
      subject: String(r.subject_name ?? r.subject_code ?? 'Lesson'),
      className: String(r.class_name ?? ''),
      room: String(r.classroom_name ?? r.room ?? ''),
    }))
    .sort((a, b) => (mins(a.start) ?? 0) - (mins(b.start) ?? 0));
}

type Quick = {
  id: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  go: () => void;
  roles?: string[];
  subtitle?: string | null;
  /** Tukua AI: brand-yellow tile with a soft glow. */
  highlight?: boolean;
};

/** Panel labels and icons for dashboard tiles moved into the teacher's row 2 (owner, 6 Dec 2026). */
const EXTRA_TILE: Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  'attendance-scanner': { label: 'Gate check-in', icon: 'scan-outline' },
  'tukua-ai': { label: 'Tukua AI', icon: 'sparkles' },
};

/** Office roles that may take each office quick action (server role-access rules). */
const OFFICE_LEADERS = ['school_admin', 'principal', 'deputy_principal', 'admin', 'super_admin'];
const FINANCE = ['bursar', 'accountant', 'accounts_clerk', 'finance_officer', 'school_admin', 'principal', 'admin'];
/** API comms COMMS_ROLES (staff left out: the office panel is for the office). */
const SMS_ROLES = ['school_admin', 'owner', 'principal', 'bulk_sms', 'finance_officer', 'super_admin', 'admin'];
const DISCIPLINE_REVIEW = [...OFFICE_LEADERS, 'discipline_master'];

export function TeacherTodayPanel({
  variant = 'teacher',
  assistantsLabel,
  extraActions = [],
  onAction,
}: {
  variant?: 'teacher' | 'office';
  /** Connected AI assistants in a few words ("Claude · ChatGPT"), shown under the AI assistants tile. */
  assistantsLabel?: string | null;
  /** Teacher row 2 extras (Gate check-in, Tukua AI), already gated by the dashboard; tapped through `onAction`. */
  extraActions?: DashboardAction[];
  onAction?: (action: DashboardAction) => void;
}) {
  const navigation = useNavigation<Nav>();
  const focused = useIsFocused();
  const { palette } = useAppTheme();
  const { deskUser, activeRoles } = useDeskAuth();
  const teacherId = String(deskUser?.id ?? deskUser?.user_id ?? '').trim();
  const office = variant === 'office';
  const roles = activeRoles.map(String);

  const [lessons, setLessons] = useState<Block<Lesson[]>>({ state: 'loading' });
  const [marks, setMarks] = useState<Block<{ exam: DeskExam; slots: ExamSlot[] } | null>>({ state: 'loading' });
  const [now, setNow] = useState(() => new Date());
  const lastLoad = useRef(0);

  const load = useCallback(async () => {
    if (!teacherId) {
      setLessons({ state: 'ok', data: [] });
      setMarks({ state: 'ok', data: null });
      return;
    }
    lastLoad.current = Date.now();
    const at = new Date();
    setNow(at);
    setLessons((l) => (l.state === 'ok' ? l : { state: 'loading' }));
    setMarks((m) => (m.state === 'ok' ? m : { state: 'loading' }));

    // Timetable and marks in parallel (no waterfall).
    // The staff timetable answers ids only: class, subject and room names come alongside (fetchTimetableNames).
    const tt = Promise.all([fetchTeacherTimetable(teacherId), fetchTimetableNames({ teacherId }).catch(() => null)])
      .then(([d, names]) => {
        const rows = Array.isArray(d) ? d : ((d?.entries ?? d?.items ?? []) as Array<Record<string, unknown>>);
        setLessons({ state: 'ok', data: todaysLessons(names ? nameTimetableEntries(rows, names) : d, at) });
      })
      .catch(() => setLessons({ state: 'error' }));

    const mk = (async () => {
      try {
        const exams = sortExamsForMarking(await fetchTeacherExams(20));
        const current = pickDefaultExam(exams.filter((e) => !isExamClosed(e)));
        if (!current) {
          setMarks({ state: 'ok', data: null });
          return;
        }
        const slots = await fetchMyExamSlots(current.id, teacherId, { onlyMine: true });
        setMarks({ state: 'ok', data: { exam: current, slots } });
      } catch {
        setMarks({ state: 'error' });
      }
    })();
    await Promise.all([tt, mk]);
  }, [teacherId]);

  useEffect(() => {
    if (!focused) return;
    if (Date.now() - lastLoad.current < RELOAD_MS) return;
    void load();
  }, [focused, load]);

  const nowMin = now.getHours() * 60 + now.getMinutes();

  const register: Quick = {
    id: 'att',
    label: office ? 'Attendance' : 'Register',
    icon: 'checkbox-outline',
    go: () => navigation.navigate('ClassRegister'),
    roles: office ? [...OFFICE_LEADERS, 'registrar', 'teacher', 'class_teacher'] : undefined,
  };
  const quick: Quick[] = (
    office
      ? ([
          register,
          { id: 'fees', label: 'Fees', icon: 'cash-outline', go: () => navigation.navigate('AdminAccounts'), roles: FINANCE },
          { id: 'disc', label: 'Discipline', icon: 'shield-outline', go: () => navigation.navigate('Discipline'), roles: DISCIPLINE_REVIEW },
          { id: 'sms', label: 'Bulk SMS', icon: 'chatbubbles-outline', go: () => navigation.navigate('BulkSms'), roles: SMS_ROLES },
          { id: 'approve', label: 'Approvals', icon: 'checkmark-circle-outline', go: () => navigation.navigate('Approvals'), roles: ['school_admin', 'principal'] },
          { id: 'learners', label: 'Learners', icon: 'people-outline', go: () => navigation.navigate('AdminStudents'), roles: [...OFFICE_LEADERS, 'registrar'] },
          { id: 'staff', label: 'Staff', icon: 'id-card-outline', go: () => navigation.navigate('AdminTeachers'), roles: OFFICE_LEADERS },
          { id: 'overview', label: 'Overview', icon: 'stats-chart-outline', go: () => navigation.navigate('SchoolOverview'), roles: OFFICE_LEADERS },
          { id: 'tt', label: 'Timetable', icon: 'calendar-outline', go: () => navigation.navigate('TeacherTimetable'), roles: ['teacher', 'class_teacher'] },
          { id: 'ai-assistants', label: 'AI assistants', icon: 'hardware-chip-outline', go: () => navigation.navigate('ConnectedAssistants'), subtitle: assistantsLabel },
        ] as Quick[])
      : ([
          { id: 'enter', label: 'Enter marks', icon: 'create-outline', go: () => navigation.navigate('EnterMarks') },
          { id: 'scan', label: 'Scan marks', icon: 'camera-outline', go: () => navigation.navigate('ScanMarksheet') },
          { id: 'tt', label: 'Timetable', icon: 'calendar-outline', go: () => navigation.navigate('TeacherTimetable') },
          register,
          // Second row (owner, 6 Dec 2026: "for teachers discipline is a major"): Discipline first, then AI assistants,
          // Gate check-in and Tukua AI (those two moved up from the sections below, which no longer repeat them).
          { id: 'disc', label: 'Discipline', icon: 'shield-outline', go: () => navigation.navigate('Discipline') },
          { id: 'ai-assistants', label: 'AI assistants', icon: 'hardware-chip-outline', go: () => navigation.navigate('ConnectedAssistants'), subtitle: assistantsLabel },
          ...(onAction
            ? extraActions
                .filter((a) => EXTRA_TILE[a.id])
                .map<Quick>((a) => ({
                  id: a.id,
                  label: EXTRA_TILE[a.id].label,
                  icon: EXTRA_TILE[a.id].icon,
                  go: () => onAction(a),
                  highlight: a.id === 'tukua-ai',
                }))
            : []),
        ] as Quick[])
  )
    .filter((q) => !q.roles || holdsAnyRole(roles, q.roles))
    .slice(0, 12);
  const quickRows: Quick[][] = [];
  for (let i = 0; i < quick.length; i += 4) quickRows.push(quick.slice(i, i + 4));

  // The office sees Today / Marks only when it teaches (lessons or mark slots of its own).
  const showToday = !office || (lessons.state === 'ok' && lessons.data.length > 0);
  const showMarks = !office || (marks.state === 'ok' && !!marks.data && marks.data.slots.length > 0);

  return (
    <View>
      <MenuCard title={office ? 'Office quick actions' : 'Quick actions'} style={styles.card}>
        <View style={{ gap: 14 }}>
          {quickRows.map((row, r) => (
            <View key={r} style={styles.tileRow}>
              {row.map((q, i) => (
                <MenuItem
                  key={q.id}
                  label={q.label}
                  solid={(r + i) % 2 === 0}
                  subtitle={q.subtitle}
                  highlight={q.highlight}
                  onPress={q.go}
                  renderIcon={(c) => <Ionicons name={q.icon} size={22} color={c} />}
                />
              ))}
              {row.length < 4 ? Array.from({ length: 4 - row.length }, (_, k) => <View key={`pad${k}`} style={{ flex: 1 }} />) : null}
            </View>
          ))}
        </View>
      </MenuCard>

      {/* Today's lessons */}
      {showToday ? (
      <MenuCard
        title="Today"
        isList
        style={styles.card}
        right={<ViewAllPill label="Timetable" onPress={() => navigation.navigate('TeacherTimetable')} />}>
        {lessons.state === 'loading' ? (
          <LinesSkeleton />
        ) : lessons.state === 'error' ? (
          <RetryLine text="Couldn’t load today’s lessons." onRetry={() => void load()} />
        ) : lessons.data.length === 0 ? (
          <Text style={styles.empty}>No lessons on your timetable today.</Text>
        ) : (
          (() => {
            const nextIdx = lessons.data.findIndex((l) => (mins(l.start) ?? -1) >= nowMin);
            return lessons.data.slice(0, 6).map((l, i) => {
              const s = mins(l.start);
              const e = mins(l.end);
              const on = s != null && e != null && nowMin >= s && nowMin < e;
              const done = e != null && nowMin >= e;
              const next = !on && i === nextIdx;
              return (
                <Pressable
                  key={l.id}
                  onPress={() => navigation.navigate('TeacherTimetable')}
                  style={[styles.row, i > 0 && styles.divider]}
                  accessibilityRole="button"
                  accessibilityLabel={`${l.start} ${l.subject} ${l.className}`}>
                  <View
                    style={[
                      styles.timeBox,
                      { backgroundColor: on ? palette.primary : rgba(palette.primary, done ? 0.04 : 0.08) },
                    ]}>
                    <Text style={[styles.timeText, { color: on ? '#FFFFFF' : done ? MUTED_INK : palette.primary }]}>
                      {l.start || '—'}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.title, done && { color: MUTED_INK }]} numberOfLines={1}>
                      {l.subject}
                    </Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      {[l.className, l.room, l.end ? `till ${l.end}` : ''].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  {on ? <StatusPill label="Now" tone="success" /> : next ? <StatusPill label="Next" tone="primary" /> : null}
                </Pressable>
              );
            });
          })()
        )}
      </MenuCard>
      ) : null}

      {/* Marks still to enter */}
      {!showMarks || (marks.state === 'ok' && !marks.data) ? null : (
        <MenuCard
          title="Marks to enter"
          isList
          style={styles.card}
          right={<ViewAllPill label="All exams" onPress={() => navigation.navigate('EnterMarks')} />}>
          {marks.state === 'loading' ? (
            <LinesSkeleton />
          ) : marks.state === 'error' || !marks.data ? (
            <RetryLine text="Couldn’t load mark entry." onRetry={() => void load()} />
          ) : (
            (() => {
              const { exam, slots } = marks.data;
              const seeded = slots.filter((s) => s.seeded);
              const total = seeded.reduce((a, s) => a + s.total, 0);
              const entered = seeded.reduce((a, s) => a + s.entered, 0);
              const pending = slots.filter((s) => s.pending > 0 || !s.seeded);
              const pct = total ? Math.round((entered / total) * 100) : null;
              return (
                <>
                  <View style={styles.examHead}>
                    <Text style={styles.examName} numberOfLines={1}>
                      {examDisplayName(exam)}
                    </Text>
                    <Text style={[styles.examPct, { color: palette.primary }]}>{pct != null ? `${pct}% entered` : ''}</Text>
                  </View>
                  {slots.length === 0 ? (
                    <Text style={styles.empty}>None of your classes are on this exam.</Text>
                  ) : pending.length === 0 ? (
                    <View style={styles.doneRow}>
                      <Ionicons name="checkmark-circle" size={18} color="#067647" />
                      <Text style={styles.doneText}>All your marks are entered for this exam.</Text>
                    </View>
                  ) : (
                    pending.slice(0, 4).map((s, i) => {
                      const frac = s.total ? s.entered / s.total : 0;
                      return (
                        <Pressable
                          key={s.key}
                          onPress={() =>
                            navigation.navigate('EnterMarksEntry', {
                              examId: exam.id,
                              title: examDisplayName(exam),
                              classId: s.classId,
                              subjectId: s.subjectId,
                            })
                          }
                          style={[styles.slot, i > 0 && styles.divider]}
                          accessibilityRole="button"
                          accessibilityLabel={`Enter marks for ${s.className} ${s.subjectName}`}>
                          <View style={styles.slotTop}>
                            <Text style={[styles.title, { flex: 1 }]} numberOfLines={1}>
                              {s.className} · {s.subjectName}
                            </Text>
                            <StatusPill label={s.seeded && s.total ? `${s.pending} to enter` : 'Not started'} tone="warning" />
                            <Ionicons name="chevron-forward" size={16} color={MUTED_INK} />
                          </View>
                          <View style={[styles.bar, { backgroundColor: rgba(palette.primary, 0.08) }]}>
                            <View style={[styles.barFill, { width: `${Math.round(frac * 100)}%`, backgroundColor: palette.primary }]} />
                          </View>
                        </Pressable>
                      );
                    })
                  )}
                  {pending.length > 4 ? (
                    <Text style={styles.more}>
                      +{pending.length - 4} more class{pending.length - 4 === 1 ? '' : 'es'} to enter
                    </Text>
                  ) : null}
                </>
              );
            })()
          )}
        </MenuCard>
      )}

    </View>
  );
}

function RetryLine({ text, onRetry }: { text: string; onRetry: () => void }) {
  const { palette } = useAppTheme();
  return (
    <View style={styles.retryRow}>
      <Text style={[styles.empty, { flex: 1, paddingBottom: 0 }]}>{text}</Text>
      <Pressable onPress={onRetry} hitSlop={8} accessibilityRole="button" style={[styles.retryBtn, { borderColor: rgba(palette.primary, 0.2) }]}>
        <Text style={[styles.retryText, { color: palette.primary }]}>Retry</Text>
      </Pressable>
    </View>
  );
}

/**
 * Class performance (moved out of the quick-access area, owner 2026-12-05): the mean mark of each of the teacher's
 * classes × subjects on the current exam if it has results, else the newest closed one. Loads on its own; the two
 * candidate exams are read in parallel. Shown at the foot of the teacher dashboard and at the top of Reports.
 */
export function ClassPerformanceCard({ showReportsLink = true }: { showReportsLink?: boolean }) {
  const navigation = useNavigation<Nav>();
  const { palette } = useAppTheme();
  const { deskUser } = useDeskAuth();
  const teacherId = String(deskUser?.id ?? deskUser?.user_id ?? '').trim();
  const [perf, setPerf] = useState<Block<{ exam: DeskExam; rows: Perf[] } | null>>({ state: 'loading' });

  const load = useCallback(async () => {
    setPerf({ state: 'loading' });
    try {
      const exams = sortExamsForMarking(await fetchTeacherExams(20));
      const current = pickDefaultExam(exams.filter((e) => !isExamClosed(e)));
      const candidates = [current, exams.find(isExamClosed)].filter(
        (e, i, a): e is DeskExam => !!e && a.findIndex((x) => x?.id === e.id) === i,
      );
      if (!candidates.length) {
        setPerf({ state: 'ok', data: null });
        return;
      }
      const [slotLists, aggs] = await Promise.all([
        Promise.all(candidates.map((e) => (teacherId ? fetchMyExamSlots(e.id, teacherId, { onlyMine: true }).catch(() => []) : []))),
        Promise.all(candidates.map((e) => fetchExamAggregates(e.id).catch(() => null))),
      ]);
      for (let i = 0; i < candidates.length; i++) {
        const exam = candidates[i];
        const mine = new Set((slotLists[i] as ExamSlot[]).map((s) => s.key));
        const rows: Perf[] = [];
        for (const r of aggs[i]?.aggregates ?? []) {
          const cid = String(r.class_id ?? '');
          const sid = String(r.subject_id ?? '');
          const mean = num(r.mean_marks);
          if (!cid || !sid || mean == null) continue;
          const key = examSlotKey(cid, sid);
          if (mine.size && !mine.has(key)) continue;
          rows.push({
            key,
            className: String(r.class_name ?? 'Class'),
            subjectName: String(r.subject_name ?? 'Subject'),
            mean,
            grade: String(r.mean_grade ?? '').trim(),
          });
        }
        if (rows.length && (mine.size || rows.length <= 12)) {
          rows.sort((a, b) => b.mean - a.mean);
          setPerf({ state: 'ok', data: { exam, rows } });
          return;
        }
      }
      setPerf({ state: 'ok', data: null });
    } catch {
      setPerf({ state: 'error' });
    }
  }, [teacherId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (perf.state === 'ok' && !perf.data) return null;
  return (
    <MenuCard
      title="Class performance"
      isList
      style={styles.card}
      right={showReportsLink ? <ViewAllPill label="Reports" onPress={() => navigation.navigate('TeacherReports')} /> : undefined}>
      {perf.state === 'loading' ? (
        <LinesSkeleton />
      ) : perf.state === 'error' ? (
        <RetryLine text="Couldn’t load class results." onRetry={() => void load()} />
      ) : perf.data ? (
        <>
          <Text style={styles.perfExam} numberOfLines={1}>
            {examDisplayName(perf.data.exam)} · mean mark
          </Text>
          {perf.data.rows.slice(0, 8).map((r, i) => {
            const pct = Math.max(0, Math.min(100, r.mean));
            const tone = pct >= 60 ? '#067647' : pct >= 40 ? palette.secondary : '#B42318';
            return (
              <View key={r.key} style={[styles.perfRow, i > 0 && styles.divider]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.title} numberOfLines={1}>
                    {r.className} · {r.subjectName}
                  </Text>
                  <View style={[styles.bar, { backgroundColor: rgba(palette.primary, 0.08) }]}>
                    <View style={[styles.barFill, { width: `${Math.round(pct)}%`, backgroundColor: tone }]} />
                  </View>
                </View>
                <View style={styles.perfFig}>
                  <Text style={styles.perfMean}>{Math.round(r.mean)}%</Text>
                  {r.grade ? <Text style={[styles.perfGrade, { color: palette.primary }]}>{r.grade}</Text> : null}
                </View>
              </View>
            );
          })}
        </>
      ) : null}
    </MenuCard>
  );
}

function LinesSkeleton() {
  return (
    <View style={{ gap: 12, paddingBottom: 8 }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Skeleton width={46} height={34} radius={10} />
          <View style={{ flex: 1, gap: 6 }}>
            <Skeleton height={11} width="65%" />
            <Skeleton height={9} width="40%" />
          </View>
        </View>
      ))}
    </View>
  );
}

const LINE = '#E6ECE9';

const styles = StyleSheet.create({
  card: { marginBottom: 14 },
  tileRow: { flexDirection: 'row', justifyContent: 'space-between' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: LINE },
  timeBox: { width: 54, borderRadius: 10, paddingVertical: 8, alignItems: 'center' },
  timeText: { fontSize: 13, fontWeight: '800' },
  title: { flexShrink: 1, fontSize: 14, fontWeight: '800', color: INK },
  meta: { marginTop: 2, fontSize: 12, color: MUTED_INK },
  empty: { fontSize: 13, color: MUTED_INK, paddingBottom: 8, lineHeight: 18 },
  examHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 },
  examName: { flex: 1, fontSize: 12, fontWeight: '800', color: MUTED_INK, textTransform: 'uppercase', letterSpacing: 0.5 },
  examPct: { fontSize: 12.5, fontWeight: '800' },
  slot: { paddingVertical: 10 },
  slotTop: { flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'space-between' },
  bar: { height: 6, borderRadius: 3, marginTop: 8, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
  more: { fontSize: 12, color: MUTED_INK, paddingTop: 4, paddingBottom: 8 },
  doneRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  doneText: { flex: 1, fontSize: 13.5, fontWeight: '700', color: INK },
  perfExam: { fontSize: 12, fontWeight: '800', color: MUTED_INK, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 },
  perfRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  perfFig: { width: 52, alignItems: 'flex-end' },
  perfMean: { fontSize: 16, fontWeight: '800', color: INK },
  perfGrade: { fontSize: 11.5, fontWeight: '800', marginTop: 1 },
  retryRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  retryBtn: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, backgroundColor: '#FFFFFF' },
  retryText: { fontSize: 13, fontWeight: '800' },
});
