/**
 * Class register (daily attendance) on the phone, native (owner, 2026-12-05: attendance "taking forever").
 *
 * Before, the teacher's Attendance shortcut opened the whole Desk web app in a WebView (/teacher/calendar/attendance):
 * a multi-megabyte SPA boot, a sign-in hand-over and then the Desk page's own requests. This screen makes two small
 * requests instead:
 *
 * - GET  /attendance/daily/students?date&class_id&limit=100 (pages fetched in parallel when a class has more)
 * - POST /attendance/daily/students { attendance_date, records: [{ student_id, status, method: 'manual' }] }
 *
 * Teachers pick from their own classes (class teacher + classes they teach); the school office picks any class and
 * sees the same counts (an attendance overview per class). Today or yesterday. Rows not marked yet show "Not marked";
 * "All present" fills those; a class photo ticks the learners it recognises (ClassPhotoPanel). Save sends only the changed rows. Every request has a timeout, an error with Retry.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { DashboardStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../context/AppThemeContext';
import { useDeskAuth } from '../../context/DeskAuthContext';
import { deskFetch } from '../../lib/deskApi';
import { holdsAnyRole } from '../../lib/deskRoles';
import { log } from '../../lib/logger';
import { fetchClassTeacherClasses, fetchClasses, fetchMyTeacherWorkloadsCached } from '../../lib/teacherPortalApi';
import { INK } from '../../components/theme/ThemedPage';
import { rgba } from '../../theme/color';
import { PersonAvatar } from '../../components/ui/PersonPicker';
import { BrandButton } from '../../components/ui/BrandButton';
import { ClassPhotoPanel } from '../../components/attendance/ClassPhotoPanel';
import { useBottomBarSpace } from '../../components/navigation/useBottomBarSpace';
import {
  ChipRow,
  ErrorState,
  ListSkeleton,
  ModuleScrollPage,
  MUTED_INK,
  SelectField,
  StateCard,
  StatTile,
  SurfaceCard,
  friendlyError,
} from '../../components/ui/ModuleKit';

type Props = NativeStackScreenProps<DashboardStackParamList, 'ClassRegister'>;

type Status = 'present' | 'absent' | 'late' | 'excused';
type RegRow = { student_id: string; name: string; admission_number: string | null; status: string; id: string | null };
type ClassOpt = { id: string; name: string; mine: 'class_teacher' | 'teaches' | 'school' };

const STATUSES: Array<{ key: Status; short: string; label: string; color: string }> = [
  { key: 'present', short: 'P', label: 'Present', color: '#067647' },
  { key: 'absent', short: 'A', label: 'Absent', color: '#B42318' },
  { key: 'late', short: 'L', label: 'Late', color: '#B54708' },
  { key: 'excused', short: 'E', label: 'Excused', color: '#2563EB' },
];

const OFFICE = ['school_admin', 'principal', 'deputy_principal', 'admin', 'super_admin'];

function isoDay(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - offset);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** "Wed 3 Dec" for a YYYY-MM-DD day. */
function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Owner, 6 Dec 2026: a teacher can fill an older register too ("custom date next to yesterday"): the last 60 days. */
const OTHER_DAYS = Array.from({ length: 59 }, (_, i) => isoDay(i + 2));

function classLabel(c: Record<string, unknown>): string {
  return (
    [c.name, c.section].filter((x) => x != null && String(x).trim()).join(' ').trim() ||
    String(c.short_form ?? c.class_name ?? 'Class')
  );
}

async function fetchRegister(date: string, classId: string): Promise<RegRow[]> {
  const page = (p: number) =>
    deskFetch<{ rows?: RegRow[]; total?: number } | null>(
      `/attendance/daily/students?${new URLSearchParams({ date, class_id: classId, limit: '100', page: String(p) })}`,
      { timeoutMs: 20_000 },
    );
  const first = await page(1);
  const rows = [...(first?.rows ?? [])];
  const total = Number(first?.total ?? rows.length);
  const pages = Math.min(10, Math.ceil(total / 100));
  if (pages > 1) {
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => page(i + 2)));
    for (const r of rest) rows.push(...(r?.rows ?? []));
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

export function ClassRegisterScreen({ navigation, route }: Props) {
  const { palette } = useAppTheme();
  const { deskUser, activeRoles, persona } = useDeskAuth();
  const bottomBar = useBottomBarSpace();
  const teacherId = String(deskUser?.id ?? deskUser?.user_id ?? '').trim();
  const office = persona === 'school_admin' || holdsAnyRole(activeRoles.map(String), OFFICE);

  const [classes, setClasses] = useState<ClassOpt[]>([]);
  const [classesState, setClassesState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [classId, setClassId] = useState<string | null>(route.params?.classId ?? null);
  const [day, setDay] = useState<'today' | 'yesterday' | 'other'>('today');
  const [otherDate, setOtherDate] = useState<string>(OTHER_DAYS[0]);
  const date = day === 'today' ? isoDay(0) : day === 'yesterday' ? isoDay(1) : otherDate;
  const otherDayOptions = useMemo(() => OTHER_DAYS.map((d) => ({ key: d, label: dayLabel(d), hint: d })), []);

  const [rows, setRows] = useState<RegRow[]>([]);
  const [rowsState, setRowsState] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle');
  const [rowsError, setRowsError] = useState<string | null>(null);
  const [marks, setMarks] = useState<Record<string, Status>>({});
  /** Learners ticked from a class photo, for the register's "how" column; a hand mark replaces it. */
  const [fromPhoto, setFromPhoto] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const reqId = useRef(0);

  // ── Classes ───────────────────────────────────────────────────────────────────────────────────
  const loadClasses = useCallback(async () => {
    setClassesState('loading');
    try {
      let list: ClassOpt[] = [];
      if (office) {
        const all = await fetchClasses(100);
        list = all.map((c) => ({ id: String(c.id ?? ''), name: classLabel(c), mine: 'school' as const }));
      }
      if (teacherId) {
        const [ct, wl] = await Promise.all([
          fetchClassTeacherClasses(teacherId).catch(() => [] as Array<Record<string, unknown>>),
          fetchMyTeacherWorkloadsCached(teacherId).catch(() => []),
        ]);
        const own: ClassOpt[] = [
          ...ct.map((c) => ({ id: String(c.id ?? ''), name: classLabel(c), mine: 'class_teacher' as const })),
          ...wl
            .filter((w) => w.class_id)
            .map((w) => ({ id: String(w.class_id), name: w.class_name || 'Class', mine: 'teaches' as const })),
        ];
        // Own classes first (class teacher, then taught), then the rest of the school for the office.
        const seen = new Set<string>();
        list = [...own, ...list].filter((c) => c.id && !seen.has(c.id) && (seen.add(c.id), true));
      }
      setClasses(list);
      setClassId((prev) => (prev && list.some((c) => c.id === prev) ? prev : list[0]?.id ?? null));
      setClassesState('ok');
    } catch (e) {
      log.warn('ClassRegister', `classes: ${String(e)}`);
      setClassesState('error');
    }
  }, [office, teacherId]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  // ── Register ──────────────────────────────────────────────────────────────────────────────────
  const loadRows = useCallback(async () => {
    if (!classId) return;
    const id = ++reqId.current;
    setRowsState('loading');
    setRowsError(null);
    setBanner(null);
    try {
      const list = await fetchRegister(date, classId);
      if (id !== reqId.current) return;
      setRows(list);
      setMarks({});
      setFromPhoto(new Set());
      setRowsState('ok');
    } catch (e) {
      if (id !== reqId.current) return;
      setRowsError(e instanceof Error ? e.message : String(e));
      setRowsState('error');
    } finally {
      if (id === reqId.current) setRefreshing(false);
    }
  }, [classId, date]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const statusOf = (r: RegRow): Status | null => marks[r.student_id] ?? (r.id ? (r.status as Status) : null);
  const changed = useMemo(() => Object.keys(marks), [marks]);

  const counts = useMemo(() => {
    const c = { present: 0, absent: 0, late: 0, excused: 0, none: 0 };
    for (const r of rows) {
      const s = marks[r.student_id] ?? (r.id ? (r.status as Status) : null);
      if (!s) c.none++;
      else if (s in c) c[s as Status]++;
    }
    return c;
  }, [rows, marks]);

  const setOne = (studentId: string, s: Status) => {
    setBanner(null);
    setMarks((m) => ({ ...m, [studentId]: s }));
    setFromPhoto((p) => {
      if (!p.has(studentId)) return p;
      const next = new Set(p);
      next.delete(studentId);
      return next;
    });
  };

  // Learners recognised in a class photo: present, unless the teacher already marked them otherwise.
  const seenInPhoto = useCallback(
    (ids: string[]) => {
      const marked = new Set(rows.filter((r) => r.id).map((r) => r.student_id));
      setMarks((m) => {
        const next = { ...m };
        for (const id of ids) if (!marked.has(id) && !next[id]) next[id] = 'present';
        return next;
      });
      setFromPhoto((p) => new Set([...p, ...ids]));
    },
    [rows],
  );

  const restAbsent = () => {
    setBanner(null);
    setMarks((m) => {
      const next = { ...m };
      for (const r of rows) if (!r.id && !next[r.student_id]) next[r.student_id] = 'absent';
      return next;
    });
  };

  const allPresent = () => {
    setBanner(null);
    setMarks((m) => {
      const next = { ...m };
      for (const r of rows) if (!r.id && !next[r.student_id]) next[r.student_id] = 'present';
      return next;
    });
  };

  // Optimistic save: the marks show as saved at once and the register stays usable; one request carries the
  // whole register (the API takes any number of rows). If it fails, the marks come back as "not saved".
  const [pending, setPending] = useState<Record<string, Status>>({});
  const save = async () => {
    if (saving || changed.length === 0 || !classId) return;
    const batch = { ...marks };
    const records = Object.keys(batch).map((sid) => ({ student_id: sid, status: batch[sid], method: batch[sid] === 'present' && fromPhoto.has(sid) ? 'face' : 'manual' }));
    const before = new Map(rows.filter((r) => batch[r.student_id]).map((r) => [r.student_id, r]));
    setSaving(true);
    setPending(batch);
    setBanner({ ok: true, text: `Saving ${records.length} learner${records.length === 1 ? '' : 's'}…` });
    setRows((list) => list.map((r) => (batch[r.student_id] ? { ...r, status: batch[r.student_id], id: r.id ?? 'saved' } : r)));
    setMarks({});
    try {
      await deskFetch('/attendance/daily/students', {
        method: 'POST',
        body: { attendance_date: date, records },
        timeoutMs: 60_000,
      });
      setBanner({ ok: true, text: `Register saved · ${records.length} learner${records.length === 1 ? '' : 's'}.` });
    } catch (e) {
      log.warn('ClassRegister', `save: ${String(e)}`);
      // Put the rows back and the marks back as unsaved (unless the user has changed them again since).
      setRows((list) => list.map((r) => before.get(r.student_id) ?? r));
      setMarks((m) => ({ ...batch, ...m }));
      setBanner({ ok: false, text: `${friendlyError(e instanceof Error ? e.message : String(e))} Tap Save to try again.` });
    } finally {
      setPending({});
      setSaving(false);
    }
  };

  // Leaving with unsaved marks asks first.
  const changedRef = useRef(0);
  changedRef.current = changed.length;
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (changedRef.current === 0) return;
        e.preventDefault();
        Alert.alert('Register not saved', 'Leave without saving the register?', [
          { text: 'Stay', style: 'cancel' },
          { text: 'Leave', style: 'destructive', onPress: () => navigation.dispatch(e.data.action) },
        ]);
      }),
    [navigation],
  );

  const classOptions = useMemo(
    () =>
      classes.map((c) => ({
        key: c.id,
        label: c.name,
        hint: c.mine === 'class_teacher' ? 'Your class' : c.mine === 'teaches' ? 'You teach here' : null,
      })),
    [classes],
  );

  let body: React.ReactNode;
  if (classesState === 'loading') body = <ListSkeleton rows={6} height={58} />;
  else if (classesState === 'error')
    body = <ErrorState title="Couldn’t load your classes" onRetry={() => void loadClasses()} />;
  else if (classes.length === 0)
    body = (
      <StateCard
        icon="people-outline"
        title="No class to mark"
        body="You are not a class teacher and have no classes on your workload yet. Ask the school office."
      />
    );
  else if (rowsState === 'loading' || rowsState === 'idle') body = <ListSkeleton rows={8} height={58} />;
  else if (rowsState === 'error')
    body = <ErrorState title="Couldn’t load the register" message={rowsError} onRetry={() => void loadRows()} />;
  else if (rows.length === 0)
    body = (
      <StateCard
        icon="person-outline"
        title="No learners in this class"
        body="Learners admitted to this class show here."
        actionLabel="Reload"
        onAction={() => void loadRows()}
      />
    );
  else
    body = (
      <>
        <View style={styles.stats}>
          <StatTile label="Present" value={String(counts.present + counts.late)} hint={counts.late ? `${counts.late} late` : undefined} />
          <StatTile label="Absent" value={String(counts.absent)} />
          <StatTile label="Not marked" value={String(counts.none)} />
        </View>
        {classId ? (
          <ClassPhotoPanel
            key={`${classId}-${date}`}
            classId={classId}
            learners={rows}
            isMarked={(id) => Boolean(marks[id]) || rows.some((r) => r.student_id === id && Boolean(r.id))}
            onPresent={seenInPhoto}
            disabled={saving}
          />
        ) : null}
        {counts.none > 0 ? (
          <Pressable
            onPress={fromPhoto.size ? restAbsent : allPresent}
            accessibilityRole="button"
            style={({ pressed }) => [styles.allBtn, { borderColor: rgba(palette.primary, 0.2) }, pressed && { opacity: 0.8 }]}>
            <Ionicons name="checkmark-done" size={18} color={palette.primary} />
            <Text style={[styles.allText, { color: palette.primary }]}>{fromPhoto.size ? `Mark the ${counts.none} not seen as absent` : `Mark the ${counts.none} not marked as present`}</Text>
          </Pressable>
        ) : null}
        <SurfaceCard style={{ paddingVertical: 4 }}>
          {rows.map((r, i) => {
            const s = statusOf(r);
            return (
              <View key={r.student_id} style={[styles.row, i > 0 && styles.divider]}>
                <PersonAvatar name={r.name} size={36} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.name} numberOfLines={1}>
                    {r.name}
                  </Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {[r.admission_number ? `Adm ${r.admission_number}` : null, s ? null : 'Not marked']
                      .filter(Boolean)
                      .join(' · ')}
                    {marks[r.student_id] ? ' · not saved' : pending[r.student_id] ? ' · saving…' : ''}
                  </Text>
                </View>
                <View style={styles.seg}>
                  {STATUSES.map((st) => {
                    const on = s === st.key;
                    return (
                      <Pressable
                        key={st.key}
                        onPress={() => setOne(r.student_id, st.key)}
                        disabled={saving}
                        hitSlop={4}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={`${st.label}: ${r.name}`}
                        style={[
                          styles.segBtn,
                          on ? { backgroundColor: st.color, borderColor: st.color } : { borderColor: '#D9DED9' },
                        ]}>
                        <Text style={[styles.segText, { color: on ? '#FFFFFF' : MUTED_INK }]}>{st.short}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </SurfaceCard>
        <Text style={styles.legend}>P present · A absent · L late · E excused</Text>
      </>
    );

  return (
    <View style={{ flex: 1 }}>
      <ModuleScrollPage
        title="Class register"
        description={office ? 'Attendance for any class, today or yesterday.' : 'Mark today’s register for your class.'}
        onBack={() => navigation.goBack()}
        refreshing={refreshing}
        onRefresh={() => {
          setRefreshing(true);
          void loadRows();
        }}
        contentStyle={{ paddingBottom: bottomBar + 96 }}>
        <ChipRow<'today' | 'yesterday' | 'other'>
          value={day}
          onChange={(d) => {
            if (changed.length) {
              Alert.alert('Register not saved', 'Save the register before changing the day?', [
                { text: 'Stay', style: 'cancel' },
                { text: 'Discard', style: 'destructive', onPress: () => setDay(d) },
              ]);
              return;
            }
            setDay(d);
          }}
          options={[
            { key: 'today', label: `Today · ${isoDay(0).slice(5)}` },
            { key: 'yesterday', label: `Yesterday · ${isoDay(1).slice(5)}` },
            { key: 'other', label: day === 'other' ? dayLabel(otherDate) : 'Another day' },
          ]}
        />
        {day === 'other' ? (
          <View style={{ marginBottom: 12, flexDirection: 'row' }}>
            <SelectField
              label="Register date"
              title="Pick the day"
              icon="calendar-outline"
              value={otherDate}
              options={otherDayOptions}
              onChange={(k) => {
                if (changed.length) {
                  Alert.alert('Register not saved', 'Save the register before changing the day?', [
                    { text: 'Stay', style: 'cancel' },
                    { text: 'Discard', style: 'destructive', onPress: () => setOtherDate(k) },
                  ]);
                  return;
                }
                setOtherDate(k);
              }}
            />
          </View>
        ) : null}
        {classes.length > 0 ? (
          <View style={{ marginBottom: 12, flexDirection: 'row' }}>
            <SelectField
              label="Class"
              title="Pick a class"
              icon="people-outline"
              value={classId}
              options={classOptions}
              onChange={(k) => {
                if (changed.length) {
                  Alert.alert('Register not saved', 'Save the register before changing class?', [
                    { text: 'Stay', style: 'cancel' },
                    { text: 'Discard', style: 'destructive', onPress: () => setClassId(k) },
                  ]);
                  return;
                }
                setClassId(k);
              }}
              disabled={saving}
            />
          </View>
        ) : null}
        {body}
      </ModuleScrollPage>

      {rows.length > 0 && rowsState === 'ok' ? (
        <View style={[styles.saveBar, { bottom: bottomBar + 8 }]}>
          <Text
            style={[styles.barText, banner && { color: banner.ok ? '#067647' : '#B42318' }]}
            numberOfLines={3}>
            {banner?.text ??
              (changed.length ? `${changed.length} change${changed.length === 1 ? '' : 's'} not saved` : 'Register up to date')}
          </Text>
          <BrandButton
            label={changed.length ? `Save ${changed.length}` : 'Save'}
            icon="save-outline"
            onPress={() => void save()}
            disabled={changed.length === 0}
            busy={saving}
            accessibilityLabel="Save register"
            style={styles.saveBtn}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  allBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    minHeight: 48,
    marginBottom: 10,
    paddingHorizontal: 12,
  },
  allText: { fontSize: 14, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E6ECE9' },
  name: { fontSize: 14.5, fontWeight: '700', color: INK },
  meta: { marginTop: 2, fontSize: 11.5, color: MUTED_INK },
  seg: { flexDirection: 'row', gap: 5 },
  segBtn: { width: 34, height: 34, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  segText: { fontSize: 13, fontWeight: '800' },
  legend: { fontSize: 11.5, color: MUTED_INK, textAlign: 'center', marginTop: 4, marginBottom: 8 },
  saveBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E6ECE9',
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 10,
  },
  barText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: INK },
  saveBtn: { paddingHorizontal: 20 },
});
