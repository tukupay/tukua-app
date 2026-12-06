/**
 * My timetable as a real timetable (owner, 2026-12-05: "My timetable too, look like a timetable"), like Desk's
 * Calendar → Timetable (scope mine): days across, periods down.
 *
 * - Teachers: GET /timetable/teacher/:teacherId; learners: GET /students/me/timetable.
 * - Rows are the school's periods (GET /timetable/periods, breaks as thin rows); when the periods cannot be read,
 *   the rows come from the lessons themselves.
 * - The period column stays put while the days scroll sideways on small screens; today's column is tinted and
 *   scrolled into view, and the lesson on now is outlined.
 * - Above the grid, today's lessons in order, with the next one marked.
 * - Owner, 2026-12-05: a class teacher switches between "My lessons" and "My class" (their class's timetable,
 *   GET /timetable/class/:classId); "Download PDF" prints the week (expo-print) and opens the share sheet.
 * - Lesson cells have a full border or none (no one-side accent stripes).
 * - Owner, 6 Dec 2026: every lesson shows its subject and class (and room and time when known). The staff timetable
 *   answers ids only, so the names come from the school's classes, subjects and rooms (fetchTimetableNames).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useDeskAuth } from '../../context/DeskAuthContext';
import { useAppTheme } from '../../context/AppThemeContext';
import { DashboardStackParamList } from '../../navigation/types';
import { log } from '../../lib/logger';
import {
  fetchClassTeacherClasses,
  fetchClassTimetable,
  fetchTeacherTimetable,
  fetchTimetableNames,
  fetchTimetablePeriods,
  nameTimetableEntries,
  type TimetablePeriod,
  clearTeacherReadCache,
} from '../../lib/teacherPortalApi';
import { esc, sharePdfFromHtml } from '../../lib/reportFormPdf';
import { deskFetch } from '../../lib/deskApi';
import { CARD_SURFACE, INK } from '../../components/theme/ThemedPage';
import { rgba } from '../../theme/color';
import { Skeleton } from '../../components/ui/Skeleton';
import {
  ChipRow,
  ErrorState,
  ModuleScrollPage,
  MUTED_INK,
  SectionLabel,
  StateCard,
  StatusPill,
  SurfaceCard,
} from '../../components/ui/ModuleKit';

type Props = NativeStackScreenProps<DashboardStackParamList, 'TeacherTimetable'>;

type TimetableEntry = {
  id?: string;
  period_id?: string | null;
  day_of_week?: number | string;
  period_name?: string;
  period_start?: string;
  period_end?: string;
  period_start_time?: string;
  period_end_time?: string;
  period_sort_order?: number;
  start_time?: string;
  end_time?: string;
  subject_name?: string;
  subject_code?: string;
  class_name?: string;
  room?: string;
  classroom_name?: string;
  teacher_name?: string;
};

type Row = {
  key: string;
  label: string;
  start: string;
  end: string;
  isBreak: boolean;
  order: number;
};

const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PERIOD_COL = 74;
const DAY_COL = 116;
const LESSON_H = 74;
const BREAK_H = 30;

/** "MON".."SUN" or 0-6 (0 = Monday) → 0..6. */
function dayIndex(entry: TimetableEntry): number {
  const raw = entry.day_of_week;
  const n = Number(raw);
  if (raw !== '' && raw != null && !Number.isNaN(n)) return n >= 0 && n <= 6 ? n : 0;
  const i = DAY_SHORT.findIndex((d) => String(raw ?? '').toLowerCase().startsWith(d.toLowerCase()));
  return i >= 0 ? i : 0;
}

/** The lesson's room, when the data has one. */
function roomOf(e: TimetableEntry): string {
  return String(e.classroom_name || e.room || '').trim();
}

/** "08:00–08:40" (or just the start). */
function timeRange(e: TimetableEntry): string {
  const s = entryStart(e);
  const t = entryEnd(e);
  return s && t ? `${s}–${t}` : s;
}

function hhmm(v: unknown): string {
  return String(v ?? '').slice(0, 5);
}

function minutes(v: unknown): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(v ?? ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function entryStart(e: TimetableEntry): string {
  return hhmm(e.period_start_time || e.period_start || e.start_time);
}

function entryEnd(e: TimetableEntry): string {
  return hhmm(e.period_end_time || e.period_end || e.end_time);
}

/** Which grid row a lesson sits in: its period id when it has one, else its period name / start time. */
function rowKeyFor(e: TimetableEntry): string {
  if (e.period_id) return `p:${e.period_id}`;
  return `n:${e.period_name || entryStart(e) || '?'}`;
}

function unwrapEntries(data: unknown): TimetableEntry[] {
  if (Array.isArray(data)) return data as TimetableEntry[];
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    for (const k of ['entries', 'items', 'data']) {
      if (Array.isArray(obj[k])) return obj[k] as TimetableEntry[];
    }
  }
  return [];
}

/** 0 = Monday for today. */
function todayIndex(now = new Date()): number {
  return (now.getDay() + 6) % 7;
}

/** Date of each weekday this week, for the column headers ("8"). */
function weekDates(now = new Date()): number[] {
  const t = todayIndex(now);
  return DAY_SHORT.map((_, i) => {
    const d = new Date(now);
    d.setDate(now.getDate() + (i - t));
    return d.getDate();
  });
}

type Scope = 'mine' | 'class';
type MyClass = { id: string; name: string };

function className(c: Record<string, unknown>): string {
  return (
    [c.name, c.section].filter((x) => x != null && String(x).trim()).join(' ').trim() ||
    String(c.short_form ?? c.class_name ?? 'My class')
  );
}

export function TeacherTimetableScreen({ navigation }: Props) {
  const { palette } = useAppTheme();
  const { deskUser, persona, selectedSchool } = useDeskAuth();
  const isStudent = persona === 'student';
  const teacherId = String(deskUser?.id ?? deskUser?.user_id ?? '').trim();

  // Class teacher: the class(es) they lead, for the "My class" view.
  const [myClasses, setMyClasses] = useState<MyClass[]>([]);
  const [scope, setScope] = useState<Scope>('mine');
  const [classId, setClassId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  useEffect(() => {
    if (isStudent || !teacherId) return;
    let gone = false;
    fetchClassTeacherClasses(teacherId)
      .then((list) => {
        if (gone) return;
        const mapped = list.map((c) => ({ id: String(c.id ?? ''), name: className(c) })).filter((c) => c.id);
        setMyClasses(mapped);
        setClassId((prev) => prev ?? mapped[0]?.id ?? null);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [isStudent, teacherId]);
  const classView = scope === 'class' && !!classId;
  const activeClass = myClasses.find((c) => c.id === classId) ?? null;

  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [periods, setPeriods] = useState<TimetablePeriod[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const hScroll = useRef<ScrollView>(null);

  const load = useCallback(
    async (soft = false) => {
      if (!isStudent && !teacherId && !classView) {
        setError('Your teacher profile is not linked to this school yet.');
        setLoading(false);
        return;
      }
      if (!soft) setLoading(true);
      setError(null);
      try {
        const [data, per, names] = await Promise.all([
          isStudent
            ? deskFetch<{ entries?: TimetableEntry[] }>('/students/me/timetable')
            : classView && classId
              ? fetchClassTimetable(classId)
              : fetchTeacherTimetable(teacherId),
          fetchTimetablePeriods(),
          // The staff timetable answers ids only: class, subject, room (and teacher) names come from these lists.
          isStudent
            ? Promise.resolve(null)
            : fetchTimetableNames({ teacherId: teacherId || undefined, withTeachers: classView }).catch(() => null),
        ]);
        const list = unwrapEntries(data);
        setEntries(names ? nameTimetableEntries(list, names) : list);
        setPeriods(per);
        setNow(new Date());
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        log.warn('TeacherTimetable', msg);
        setError(msg);
        setEntries([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isStudent, teacherId, classView, classId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Keep "now" fresh so the current lesson outline moves on.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const today = todayIndex(now);
  const dates = useMemo(() => weekDates(now), [now]);

  /** Mon–Fri always; Sat / Sun only when a lesson falls on them. */
  const days = useMemo(() => {
    const used = new Set(entries.map(dayIndex));
    return [0, 1, 2, 3, 4, ...(used.has(5) ? [5] : []), ...(used.has(6) ? [6] : [])];
  }, [entries]);

  const rows = useMemo<Row[]>(() => {
    const byKey = new Map<string, Row>();
    const usedKeys = new Set(entries.map(rowKeyFor));
    for (const p of periods) {
      const key = `p:${p.id}`;
      const isBreak = p.is_break === true || p.is_break === 1;
      byKey.set(key, {
        key,
        label: String(p.name ?? '').trim() || (isBreak ? 'Break' : 'Period'),
        start: hhmm(p.start_time),
        end: hhmm(p.end_time),
        isBreak: isBreak && !usedKeys.has(key),
        order: Number(p.sort_order ?? 0) || minutes(p.start_time) || 0,
      });
    }
    for (const e of entries) {
      const key = rowKeyFor(e);
      if (byKey.has(key)) continue;
      byKey.set(key, {
        key,
        label: e.period_name || entryStart(e) || 'Period',
        start: entryStart(e),
        end: entryEnd(e),
        isBreak: false,
        order: Number(e.period_sort_order ?? 0) || minutes(entryStart(e)) || 999,
      });
    }
    // Order by start time when every row has one (sort orders can mix with fallback rows), else by sort order.
    const list = [...byKey.values()];
    const allTimed = list.every((r) => minutes(r.start) != null);
    list.sort((a, b) =>
      allTimed ? (minutes(a.start) ?? 0) - (minutes(b.start) ?? 0) || a.order - b.order : a.order - b.order,
    );
    // Trailing / leading breaks around no lessons add nothing.
    while (list.length && list[list.length - 1].isBreak) list.pop();
    while (list.length && list[0].isBreak) list.shift();
    return list;
  }, [entries, periods]);

  const cells = useMemo(() => {
    const map = new Map<string, TimetableEntry[]>();
    for (const e of entries) {
      const k = `${rowKeyFor(e)}#${dayIndex(e)}`;
      const list = map.get(k) ?? [];
      list.push(e);
      map.set(k, list);
    }
    return map;
  }, [entries]);

  const todayLessons = useMemo(
    () =>
      entries
        .filter((e) => dayIndex(e) === today)
        .sort((a, b) => (minutes(entryStart(a)) ?? 0) - (minutes(entryStart(b)) ?? 0)),
    [entries, today],
  );
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const isNow = (start: string, end: string) => {
    const s = minutes(start);
    const e = minutes(end);
    return s != null && e != null && nowMin >= s && nowMin < e;
  };
  const nextIdx = todayLessons.findIndex((e) => (minutes(entryStart(e)) ?? -1) >= nowMin);

  // Bring today's column into view on phones.
  useEffect(() => {
    if (loading) return;
    const col = days.indexOf(today);
    if (col > 1) {
      const t = setTimeout(() => hScroll.current?.scrollTo({ x: (col - 1) * DAY_COL, animated: false }), 50);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [loading, days, today]);

  const who = (e: TimetableEntry) => (isStudent || classView ? e.teacher_name : e.class_name);

  const title = classView ? `${activeClass?.name ?? 'Class'} timetable` : 'My timetable';

  const exportPdf = async () => {
    if (exporting || entries.length === 0) return;
    setExporting(true);
    try {
      const html = buildTimetableHtml({
        title,
        school: selectedSchool?.name ?? '',
        days,
        rows,
        cells,
        who,
        accent: palette.primary,
      });
      await sharePdfFromHtml(html, title, `${title} ${new Date().toISOString().slice(0, 10)}`, 'timetable');
    } catch (e) {
      log.warn('TeacherTimetable', `pdf: ${String(e)}`);
      Alert.alert('Couldn’t make the PDF', 'Please try again in a moment.');
    } finally {
      setExporting(false);
    }
  };

  const headerRight =
    entries.length > 0 && !loading ? (
      <Pressable
        onPress={() => void exportPdf()}
        disabled={exporting}
        accessibilityRole="button"
        accessibilityLabel="Download timetable as PDF"
        style={({ pressed }) => [styles.pdfBtn, { backgroundColor: palette.secondary }, pressed && { opacity: 0.85 }]}>
        {exporting ? (
          <ActivityIndicator size="small" color={INK} />
        ) : (
          <Ionicons name="download-outline" size={17} color={INK} />
        )}
        <Text style={styles.pdfText}>PDF</Text>
      </Pressable>
    ) : undefined;

  return (
    <ModuleScrollPage
      title={title}
      description={
        isStudent
          ? 'Your class lessons for the week.'
          : classView
            ? 'Every lesson your class has this week, with its teacher.'
            : 'Your teaching periods for the week.'
      }
      onBack={() => navigation.goBack()}
      headerRight={headerRight}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        clearTeacherReadCache();
        void load(true);
      }}>
      {!isStudent && myClasses.length > 0 ? (
        <ChipRow<string>
          options={[
            { key: 'mine', label: 'My lessons' },
            ...myClasses.map((c) => ({ key: `class:${c.id}`, label: myClasses.length > 1 ? c.name : `My class · ${c.name}` })),
          ]}
          value={classView ? `class:${classId}` : 'mine'}
          onChange={(k) => {
            if (k === 'mine') setScope('mine');
            else {
              setClassId(k.slice(6));
              setScope('class');
            }
          }}
        />
      ) : null}
      {loading ? (
        <GridSkeleton />
      ) : error ? (
        <ErrorState title="Couldn’t load the timetable" message={error} onRetry={() => void load()} />
      ) : entries.length === 0 ? (
        <StateCard
          icon="calendar-outline"
          title={classView ? 'No lessons for this class yet' : 'No lessons on your timetable'}
          body="When the school publishes the timetable, the lessons show here."
          actionLabel="Reload"
          onAction={() => void load()}
        />
      ) : (
        <>
          <SectionLabel right={<StatusPill label={DAY_SHORT[today]} tone="accent" />}>
            {`Today · ${todayLessons.length} lesson${todayLessons.length === 1 ? '' : 's'}`}
          </SectionLabel>
          <SurfaceCard style={styles.todayCard}>
            {todayLessons.length === 0 ? (
              <Text style={styles.meta}>No lessons today.</Text>
            ) : (
              todayLessons.map((e, i) => {
                const on = isNow(entryStart(e), entryEnd(e));
                const next = !on && i === nextIdx;
                return (
                  <View key={String(e.id ?? i)} style={[styles.todayRow, i > 0 && styles.divider]}>
                    <Text style={[styles.todayTime, on && { color: palette.primary }]}>{entryStart(e) || '—'}</Text>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.todaySubject} numberOfLines={1}>
                        {e.subject_name || e.subject_code || 'Lesson'}
                      </Text>
                      <Text style={styles.meta} numberOfLines={1}>
                        {[who(e), roomOf(e), e.period_name, timeRange(e)].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    {on ? <StatusPill label="Now" tone="success" /> : next ? <StatusPill label="Next" tone="primary" /> : null}
                  </View>
                );
              })
            )}
          </SurfaceCard>

          <SectionLabel>Week</SectionLabel>
          <View style={styles.grid}>
            {/* Period column: stays put while the days scroll. */}
            <View style={{ width: PERIOD_COL }}>
              <View style={[styles.headCell, styles.periodHead, { backgroundColor: rgba(palette.primary, 0.06) }]}>
                <Ionicons name="time-outline" size={15} color={MUTED_INK} />
              </View>
              {rows.map((r) => (
                <View
                  key={r.key}
                  style={[
                    styles.periodCell,
                    { height: r.isBreak ? BREAK_H : LESSON_H },
                    r.isBreak && { backgroundColor: rgba(palette.secondary, 0.1) },
                  ]}>
                  {r.isBreak ? (
                    <Text style={styles.breakLabel} numberOfLines={1}>
                      {r.label}
                    </Text>
                  ) : (
                    <>
                      <Text style={styles.periodName} numberOfLines={1}>
                        {r.label}
                      </Text>
                      {r.start ? <Text style={styles.periodTime}>{r.start}</Text> : null}
                      {r.end ? <Text style={styles.periodTime}>{r.end}</Text> : null}
                    </>
                  )}
                </View>
              ))}
            </View>

            <ScrollView ref={hScroll} horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>
              <View>
                <View style={styles.dayRow}>
                  {days.map((d) => {
                    const isToday = d === today;
                    return (
                      <View
                        key={d}
                        style={[
                          styles.headCell,
                          { width: DAY_COL, backgroundColor: isToday ? palette.primary : rgba(palette.primary, 0.06) },
                        ]}>
                        <Text style={[styles.dayName, { color: isToday ? '#FFFFFF' : INK }]}>{DAY_SHORT[d]}</Text>
                        <Text style={[styles.dayDate, { color: isToday ? 'rgba(255,255,255,0.85)' : MUTED_INK }]}>
                          {isToday ? 'Today' : dates[d]}
                        </Text>
                      </View>
                    );
                  })}
                </View>
                {rows.map((r) => (
                  <View key={r.key} style={styles.dayRow}>
                    {days.map((d) => {
                      const isToday = d === today;
                      if (r.isBreak) {
                        return (
                          <View
                            key={d}
                            style={[styles.cell, { width: DAY_COL, height: BREAK_H, backgroundColor: rgba(palette.secondary, 0.1) }]}
                          />
                        );
                      }
                      const list = cells.get(`${r.key}#${d}`) ?? [];
                      const e = list[0];
                      const live = isToday && e != null && isNow(r.start || entryStart(e), r.end || entryEnd(e));
                      return (
                        <View
                          key={d}
                          style={[
                            styles.cell,
                            { width: DAY_COL, height: LESSON_H },
                            isToday && { backgroundColor: rgba(palette.primary, 0.04) },
                          ]}>
                          {e ? (
                            <View
                              style={[
                                styles.lesson,
                                { backgroundColor: rgba(palette.primary, isToday ? 0.12 : 0.07) },
                                live && { borderColor: palette.secondary, borderWidth: 2 },
                              ]}>
                              <Text style={[styles.lessonSubject, { color: palette.primary }]} numberOfLines={1}>
                                {e.subject_name || e.subject_code || 'Lesson'}
                              </Text>
                              {who(e) ? (
                                <Text style={styles.lessonWho} numberOfLines={1}>
                                  {who(e)}
                                  {list.length > 1 ? `  +${list.length - 1}` : ''}
                                </Text>
                              ) : null}
                              {roomOf(e) || (!who(e) && list.length > 1) ? (
                                <Text style={styles.lessonMeta} numberOfLines={1}>
                                  {roomOf(e)}
                                  {!who(e) && list.length > 1 ? `  +${list.length - 1}` : ''}
                                </Text>
                              ) : null}
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
          <Text style={styles.hint}>
            {entries.length} lesson{entries.length === 1 ? '' : 's'} a week · swipe the grid sideways for more days.
          </Text>
        </>
      )}
    </ModuleScrollPage>
  );
}

function GridSkeleton() {
  return (
    <View style={[styles.grid, { padding: 12, gap: 10 }]}>
      {Array.from({ length: 6 }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
          <Skeleton width={56} height={40} radius={8} />
          <Skeleton width="30%" height={40} radius={8} />
          <Skeleton width="30%" height={40} radius={8} />
        </View>
      ))}
    </View>
  );
}

const LINE = '#E6ECE9';

const styles = StyleSheet.create({
  todayCard: { paddingVertical: 4 },
  todayRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: LINE },
  todayTime: { width: 44, fontSize: 13, fontWeight: '800', color: INK },
  todaySubject: { fontSize: 14.5, fontWeight: '800', color: INK },
  meta: { marginTop: 2, fontSize: 12, color: MUTED_INK },
  grid: { ...CARD_SURFACE, flexDirection: 'row', overflow: 'hidden', marginBottom: 8 },
  headCell: { height: 48, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: LINE },
  periodHead: { borderRightWidth: 1, borderRightColor: LINE },
  periodCell: {
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: LINE,
    borderRightWidth: 1,
    borderRightColor: LINE,
  },
  periodName: { fontSize: 12, fontWeight: '800', color: INK },
  periodTime: { fontSize: 10.5, color: MUTED_INK, marginTop: 1 },
  breakLabel: { fontSize: 10.5, fontWeight: '700', color: MUTED_INK, textTransform: 'uppercase', letterSpacing: 0.4 },
  dayRow: { flexDirection: 'row' },
  dayName: { fontSize: 13, fontWeight: '800' },
  dayDate: { fontSize: 10.5, marginTop: 1, fontWeight: '600' },
  cell: {
    padding: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: LINE,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: LINE,
  },
  lesson: { flex: 1, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 5, justifyContent: 'center' },
  pdfBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 14,
  },
  pdfText: { fontSize: 14, fontWeight: '800', color: INK },
  lessonSubject: { fontSize: 12.5, fontWeight: '800' },
  lessonWho: { marginTop: 2, fontSize: 11.5, color: INK, fontWeight: '700' },
  lessonMeta: { marginTop: 1, fontSize: 11, color: MUTED_INK, fontWeight: '600' },
  hint: { fontSize: 11.5, color: MUTED_INK, textAlign: 'center', marginBottom: 8 },
});

/** Printable week grid (A4 landscape) for expo-print. */
function buildTimetableHtml(o: {
  title: string;
  school: string;
  days: number[];
  rows: Row[];
  cells: Map<string, TimetableEntry[]>;
  who: (e: TimetableEntry) => string | undefined;
  accent: string;
}): string {
  const head = o.days.map((d) => `<th>${DAY_SHORT[d]}</th>`).join('');
  const body = o.rows
    .map((r) => {
      const label = `<td class="p"><b>${esc(r.label)}</b>${r.start ? `<br/><span>${esc(r.start)}${r.end ? `–${esc(r.end)}` : ''}</span>` : ''}</td>`;
      if (r.isBreak) return `<tr class="b">${label}<td colspan="${o.days.length}">${esc(r.label)}</td></tr>`;
      const tds = o.days
        .map((d) => {
          const list = o.cells.get(`${r.key}#${d}`) ?? [];
          if (!list.length) return '<td></td>';
          return `<td>${list
            .map(
              (e) =>
                `<div class="l"><b>${esc(e.subject_name || e.subject_code || 'Lesson')}</b><br/><span>${esc(
                  [o.who(e), e.classroom_name || e.room].filter(Boolean).join(' · '),
                )}</span></div>`,
            )
            .join('')}</td>`;
        })
        .join('');
      return `<tr>${label}${tds}</tr>`;
    })
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>
@page { size: A4 landscape; margin: 14mm; }
body { font-family: -apple-system, Roboto, Arial, sans-serif; color: #1D1B20; }
h1 { font-size: 18px; margin: 0; color: ${o.accent}; }
.sub { font-size: 11px; color: #5E625B; margin: 2px 0 12px; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
th { background: ${o.accent}; color: #fff; font-size: 11px; padding: 6px; border: 1px solid ${o.accent}; }
td { border: 1px solid #D9DED9; font-size: 10px; padding: 4px; vertical-align: top; }
td.p { width: 74px; background: #F4F6F4; }
td span { color: #5E625B; }
tr.b td { background: #FFF6D6; text-align: center; font-size: 9px; text-transform: uppercase; color: #5E625B; }
.l + .l { margin-top: 4px; }
</style></head><body>
<h1>${esc(o.title)}</h1>
<div class="sub">${esc(o.school)}${o.school ? ' · ' : ''}Printed ${esc(new Date().toLocaleDateString())}</div>
<table><thead><tr><th>Period</th>${head}</tr></thead><tbody>${body}</tbody></table>
</body></html>`;
}
