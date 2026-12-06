/**
 * Teacher → Enter marks, step 2: the marks table for one exam (like Desk's "Mark entry grid").
 *
 * - Class & subject: one dropdown with only the class × subject pairs this teacher marks on this exam (the server's
 *   entry status, which is limited to the teacher's own mark rows, plus their workload), each with its progress.
 * - Out of: the paper's maximum marks (default 100, or the maximum already stored on the rows). Marks above it are
 *   refused before saving.
 * - Table: #, learner (name + admission number), an editable marks cell (numeric keyboard; Next moves to the next
 *   learner) and the grade when the screen is wide enough. The grade comes from the server, which works it out
 *   from the school's grading system when a mark is saved.
 * - Save: only changed rows are sent (PATCH /assessments/marks/:id), a few at a time; each row shows saved / not
 *   saved / failed, and the bar says how many were saved or failed. Leaving with unsaved marks asks first.
 *
 * Closed exams (owner, 2026-12-05): when marking is closed the table is view-only for a teacher (the server refuses
 * the change anyway), with a plain "This exam is closed" note; no mark rows are seeded for a closed exam. The school
 * office (school admin / principal), whom the server still lets change marks, keeps the editable table.
 *
 * Storage, as Desk stores it: marks are kept as a percentage (raw ÷ out of × 100) and the grade is derived from
 * that. A row saved by the scan flow keeps raw marks with its own max_marks; it is read correctly either way and
 * re-saved in the Desk form.
 */
import React, { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { DashboardStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../context/AppThemeContext';
import { useDeskAuth } from '../../context/DeskAuthContext';
import { log } from '../../lib/logger';
import { holdsAnyRole } from '../../lib/deskRoles';
import {
  examSlotKey,
  fetchExam,
  fetchMyExamSlots,
  isExamClosed,
  generateExamMarks,
  listAssessmentMarks,
  patchAssessmentMark,
  type AssessmentMarkRow,
  type ExamSlot,
} from '../../lib/teacherPortalApi';
import { CARD_SURFACE, INK, ThemedPage } from '../../components/theme/ThemedPage';
import { rgba } from '../../theme/color';
import { Skeleton } from '../../components/ui/Skeleton';
import { KeyboardAwareScroll, useKeyboardReveal } from '../../components/auth/KeyboardAwareScroll';
import { useBottomBarSpace } from '../../components/navigation/useBottomBarSpace';
import {
  ErrorState,
  ModuleHeading,
  MUTED_INK,
  SelectField,
  StateCard,
  StatTile,
  friendlyError,
  num,
  useModulePadding,
} from '../../components/ui/ModuleKit';

type Props = NativeStackScreenProps<DashboardStackParamList, 'EnterMarksEntry'>;

type RowState = 'saved' | 'failed';

const DANGER = '#B42318';
const SUCCESS = '#067647';
/** Rows saved at the same time. */
const SAVE_CONCURRENCY = 4;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clampOutOf(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 100;
  return Math.min(1000, Math.max(1, Math.round(n)));
}

/** Stored mark → what the teacher sees "out of" `outOf`. Rows with their own max_marks hold raw marks. */
function displayFor(row: AssessmentMarkRow, outOf: number): string {
  const stored = num(row.marks);
  if (stored == null) return '';
  const rowMax = num(row.max_marks);
  const pct = rowMax && rowMax > 0 ? (stored / rowMax) * 100 : stored;
  return String(round2((pct / 100) * outOf));
}

/** null = fine ('' clears the mark); otherwise the reason the value cannot be saved. */
function invalidReason(v: string, outOf: number): string | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  if (!Number.isFinite(n)) return 'Not a number';
  if (n < 0) return 'Below 0';
  if (n > outOf) return `Above ${outOf}`;
  return null;
}

/** Admission numbers in natural order (2 before 10), then names. */
function compareRows(a: AssessmentMarkRow, b: AssessmentMarkRow): number {
  const an = String(a.admission_number ?? '');
  const bn = String(b.admission_number ?? '');
  const c = an.localeCompare(bn, undefined, { numeric: true, sensitivity: 'base' });
  return c || String(a.student_name ?? '').localeCompare(String(b.student_name ?? ''));
}

/** Most common max_marks among rows that hold one (scan rows); null when none do. */
function commonMax(rows: AssessmentMarkRow[]): number | null {
  const counts = new Map<number, number>();
  for (const r of rows) {
    const m = num(r.max_marks);
    if (m && m > 0 && num(r.marks) != null) counts.set(m, (counts.get(m) ?? 0) + 1);
  }
  let best: number | null = null;
  let bestN = 0;
  for (const [m, n] of counts) {
    if (n > bestN) {
      best = m;
      bestN = n;
    }
  }
  return best;
}

export function EnterMarksEntryScreen({ route, navigation }: Props) {
  const { examId, title, classId: wantClass, subjectId: wantSubject, closed: closedParam } = route.params;
  const { palette } = useAppTheme();
  const { deskUser, activeRoles, persona } = useDeskAuth();
  const teacherId = String(deskUser?.id ?? deskUser?.user_id ?? '').trim();
  // The school office may still change marks on a closed exam (as on Desk); a teacher only views them.
  const isOffice = useMemo(
    () => holdsAnyRole(activeRoles.map(String), ['school_admin', 'principal', 'admin', 'super_admin']),
    [activeRoles],
  );
  // Closed comes with the route when the exam list knew it; otherwise it is read from the exam itself.
  const [closed, setClosed] = useState<boolean>(Boolean(closedParam));
  useEffect(() => {
    if (closedParam !== undefined) return;
    let gone = false;
    void fetchExam(examId).then((e) => {
      if (!gone && e) setClosed(isExamClosed(e));
    });
    return () => {
      gone = true;
    };
  }, [examId, closedParam]);
  const readOnly = closed && !isOffice;
  const pad = useModulePadding();
  const bottomBar = useBottomBarSpace();
  const { width } = useWindowDimensions();
  const showGrade = width >= 360;

  const [slots, setSlots] = useState<ExamSlot[]>([]);
  const [slotKey, setSlotKey] = useState<string | null>(null);
  const [slotsLoading, setSlotsLoading] = useState(true);
  const [slotsError, setSlotsError] = useState<string | null>(null);

  const [rows, setRows] = useState<AssessmentMarkRow[]>([]);
  const [rowsLoading, setRowsLoading] = useState(false);
  const [rowsError, setRowsError] = useState<string | null>(null);

  const [outOfText, setOutOfText] = useState('100');
  const outOfTouched = useRef(false);
  const outOf = clampOutOf(Number(outOfText));
  const outOfRef = useRef(outOf);
  outOfRef.current = outOf;

  const [values, setValues] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const [rowState, setRowState] = useState<Record<string, RowState>>({});
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);

  const inputs = useRef<Array<TextInput | null>>([]);
  const closedRef = useRef(closed);
  closedRef.current = closed;
  const reqId = useRef(0);

  const dirtyIds = useMemo(() => Object.keys(dirty).filter((id) => dirty[id]), [dirty]);
  const dirtyRef = useRef(0);
  dirtyRef.current = dirtyIds.length;

  const slot = slots.find((s) => s.key === slotKey) ?? null;

  // ── Load the teacher's class × subject slots for this exam ──────────────────────────────────────
  const loadSlots = useCallback(async () => {
    setSlotsLoading(true);
    setSlotsError(null);
    try {
      const list = await fetchMyExamSlots(examId, teacherId, { onlyMine: persona === 'teacher' });
      setSlots(list);
      const exact = wantClass && wantSubject ? list.find((s) => s.key === examSlotKey(wantClass, wantSubject)) : undefined;
      const inClass = wantClass ? list.filter((s) => s.classId === wantClass) : [];
      const pick =
        exact ??
        inClass.find((s) => s.pending > 0) ??
        inClass[0] ??
        list.find((s) => s.pending > 0) ??
        list[0] ??
        null;
      setSlotKey((prev) => (prev && list.some((s) => s.key === prev) ? prev : pick?.key ?? null));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      log.warn('EnterMarksEntry', msg);
      setSlotsError(msg);
    } finally {
      setSlotsLoading(false);
    }
  }, [examId, teacherId, wantClass, wantSubject, persona]);

  useEffect(() => {
    void loadSlots();
  }, [loadSlots]);

  // ── Load the mark rows of the chosen slot ───────────────────────────────────────────────────────
  const loadRows = useCallback(
    async (s: ExamSlot) => {
      const rid = ++reqId.current;
      setRowsLoading(true);
      setRowsError(null);
      setBanner(null);
      try {
        let list = await listAssessmentMarks(examId, s.classId, s.subjectId);
        if (list.length === 0 && !closedRef.current) {
          // Mark rows are seeded per exam (as Desk does when an exam is opened for entry); never for a closed exam.
          await generateExamMarks(examId);
          list = await listAssessmentMarks(examId, s.classId, s.subjectId);
        }
        if (rid !== reqId.current) return;
        list = [...list].sort(compareRows);
        let max = outOfRef.current;
        if (!outOfTouched.current) {
          max = commonMax(list) ?? 100;
          setOutOfText(String(max));
        }
        setRows(list);
        setValues(Object.fromEntries(list.map((r) => [r.id, displayFor(r, max)])));
        setDirty({});
        setRowState({});
        inputs.current = [];
      } catch (e) {
        if (rid !== reqId.current) return;
        const msg = e instanceof Error ? e.message : String(e);
        log.warn('EnterMarksEntry', msg);
        setRowsError(msg);
        setRows([]);
      } finally {
        if (rid === reqId.current) setRowsLoading(false);
      }
    },
    [examId],
  );

  useEffect(() => {
    if (slot) void loadRows(slot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotKey]);

  // Changing "out of" re-reads the stored marks of rows not being edited.
  useEffect(() => {
    setValues((prev) => {
      const next = { ...prev };
      for (const r of rows) if (!dirty[r.id]) next[r.id] = displayFor(r, outOf);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outOf]);

  // Leaving with unsaved marks asks first.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (dirtyRef.current === 0) return;
        e.preventDefault();
        Alert.alert('Unsaved marks', `${dirtyRef.current} mark${dirtyRef.current === 1 ? ' is' : 's are'} not saved yet.`, [
          { text: 'Stay', style: 'cancel' },
          { text: 'Leave without saving', style: 'destructive', onPress: () => navigation.dispatch(e.data.action) },
        ]);
      }),
    [navigation],
  );

  const chooseSlot = (key: string) => {
    if (key === slotKey) return;
    if (dirtyIds.length === 0) {
      setSlotKey(key);
      return;
    }
    Alert.alert('Unsaved marks', 'Save your changes before switching class or subject?', [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          setDirty({});
          setSlotKey(key);
        },
      },
    ]);
  };

  const onChange = (id: string, text: string) => {
    const cleaned = text.replace(',', '.').replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
    setValues((v) => ({ ...v, [id]: cleaned }));
    setDirty((d) => ({ ...d, [id]: true }));
    setRowState((s) => {
      if (!s[id]) return s;
      const { [id]: _drop, ...rest } = s;
      return rest;
    });
    if (banner?.tone !== 'error') setBanner(null);
  };

  const focusNext = (index: number) => {
    const next = inputs.current[index + 1];
    if (next) next.focus();
    else Keyboard.dismiss();
  };

  const invalidIds = useMemo(
    () => dirtyIds.filter((id) => invalidReason(values[id] ?? '', outOf) != null),
    [dirtyIds, values, outOf],
  );

  // ── Save the changed rows ───────────────────────────────────────────────────────────────────────
  const save = async () => {
    if (saving || readOnly) return;
    Keyboard.dismiss();
    if (dirtyIds.length === 0) {
      setBanner({ tone: 'info', text: 'Nothing to save yet: type a mark first.' });
      return;
    }
    if (invalidIds.length) {
      setBanner({
        tone: 'error',
        text: `${invalidIds.length} mark${invalidIds.length === 1 ? ' is' : 's are'} not valid (0 to ${outOf}). Fix the red cells, then save.`,
      });
      return;
    }
    setSaving(true);
    setBanner(null);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const queue = [...dirtyIds];
    let saved = 0;
    let failed = 0;
    let firstError = '';
    const updated = new Map<string, AssessmentMarkRow>();
    const nextState: Record<string, RowState> = {};

    const worker = async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        const row = byId.get(id);
        const raw = (values[id] ?? '').trim();
        const pct = raw === '' ? null : round2((Number(raw) / outOf) * 100);
        const body: { marks: number | null; max_marks?: null } = { marks: pct };
        // A scan row keeps raw marks with its own maximum; this form stores percentages like Desk.
        if (row && num(row.max_marks) != null) body.max_marks = null;
        try {
          const res = await patchAssessmentMark(id, body);
          const mark = (res as { mark?: AssessmentMarkRow } | null)?.mark;
          updated.set(id, { ...(row as AssessmentMarkRow), ...(mark ?? {}), marks: pct, max_marks: null });
          nextState[id] = 'saved';
          saved++;
        } catch (e) {
          nextState[id] = 'failed';
          failed++;
          if (!firstError) firstError = e instanceof Error ? e.message : String(e);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(SAVE_CONCURRENCY, queue.length) }, worker));

    const merged = rows.map((r) => updated.get(r.id) ?? r);
    setRows(merged);
    setDirty((d) => {
      const next = { ...d };
      for (const id of updated.keys()) delete next[id];
      return next;
    });
    setRowState((s) => ({ ...s, ...nextState }));
    // Keep the slot's progress in step with what is now stored.
    if (slot) {
      const entered = merged.filter((r) => num(r.marks) != null).length;
      setSlots((list) =>
        list.map((s) =>
          s.key === slot.key ? { ...s, seeded: true, total: merged.length, entered, pending: Math.max(0, merged.length - entered) } : s,
        ),
      );
    }
    if (failed === 0) {
      setBanner({ tone: 'ok', text: `Saved ${saved} mark${saved === 1 ? '' : 's'}.` });
    } else {
      log.warn('EnterMarksEntry', `save: ${saved} ok, ${failed} failed: ${firstError}`);
      setBanner({
        tone: 'error',
        text: `${saved ? `Saved ${saved}. ` : ''}${failed} could not be saved: ${friendlyError(firstError)} Tap Save to try again.`,
      });
    }
    setSaving(false);
  };

  // ── Figures ─────────────────────────────────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    let entered = 0;
    let sum = 0;
    for (const r of rows) {
      const t = (values[r.id] ?? '').trim();
      if (!t) continue;
      const n = Number(t);
      if (!Number.isFinite(n)) continue;
      entered++;
      sum += n;
    }
    return { entered, total: rows.length, mean: entered ? round2(sum / entered) : null };
  }, [rows, values]);

  const slotOptions = useMemo(
    () =>
      slots.map((s) => ({
        key: s.key,
        label: `${s.className} · ${s.subjectName}`,
        hint: s.seeded && s.total > 0 ? `${s.entered} of ${s.total} entered` : 'Not started',
        badge: s.pending > 0 ? `${s.pending} to enter` : s.seeded && s.total > 0 ? 'Done' : null,
      })),
    [slots],
  );

  // ── Render ──────────────────────────────────────────────────────────────────────────────────────
  const tableHeader = (
    <View style={[styles.tr, styles.thRow, { backgroundColor: rgba(palette.primary, 0.06) }]}>
      <Text style={[styles.th, styles.colNo]}>#</Text>
      <Text style={[styles.th, styles.colName]}>Learner</Text>
      <Text style={[styles.th, styles.colMark]}>{`Marks /${outOf}`}</Text>
      {showGrade ? <Text style={[styles.th, styles.colGrade]}>Grade</Text> : null}
    </View>
  );

  let body: React.ReactNode;
  if (slotsLoading) {
    body = <TableSkeleton />;
  } else if (slotsError) {
    body = <ErrorState title="Couldn’t load your classes" message={slotsError} onRetry={() => void loadSlots()} />;
  } else if (slots.length === 0) {
    body = (
      <StateCard
        icon="people-outline"
        title="None of your classes on this exam"
        body="This exam has no class and subject that you teach. Ask the school office to add your subjects to your workload or to this exam."
      />
    );
  } else if (rowsLoading) {
    body = <TableSkeleton />;
  } else if (rowsError) {
    body = <ErrorState title="Couldn’t load the learners" message={rowsError} onRetry={() => slot && void loadRows(slot)} />;
  } else if (rows.length === 0) {
    body = (
      <StateCard
        icon="person-outline"
        title="No learners in this class"
        body="No mark rows for this class and subject yet. Ask the school office to enrol the learners."
        actionLabel="Reload"
        onAction={() => slot && void loadRows(slot)}
      />
    );
  } else {
    body = (
      <>
        <View style={styles.stats}>
          <StatTile label="Entered" value={`${stats.entered}/${stats.total}`} />
          <StatTile label="To enter" value={String(stats.total - stats.entered)} />
          <StatTile label="Average" value={stats.mean != null ? String(stats.mean) : '—'} hint={`out of ${outOf}`} />
        </View>
        <View style={styles.table}>
          {tableHeader}
          {rows.map((r, i) => {
            const v = values[r.id] ?? '';
            const bad = invalidReason(v, outOf);
            const isDirty = !!dirty[r.id];
            const st = rowState[r.id];
            const grade = !isDirty && v.trim() ? String(r.grade ?? '').trim() : '';
            return (
              <View
                key={r.id}
                style={[styles.tr, styles.td, i % 2 === 1 && { backgroundColor: rgba(palette.primary, 0.025) }]}>
                <View style={styles.colNo}>
                  {st === 'failed' ? (
                    <Ionicons name="alert-circle" size={16} color={DANGER} />
                  ) : (
                    <Text style={styles.no}>{i + 1}</Text>
                  )}
                </View>
                <View style={styles.colName}>
                  <Text style={styles.name} numberOfLines={1}>
                    {r.student_name || 'Learner'}
                  </Text>
                  <Text style={[styles.adm, bad ? { color: DANGER } : null]} numberOfLines={1}>
                    {bad ? bad : r.admission_number ? `Adm ${r.admission_number}` : '—'}
                  </Text>
                </View>
                <View style={styles.colMark}>
                  {readOnly ? (
                    <View style={[styles.cell, styles.cellRead]}>
                      <Text style={styles.cellReadText}>{v || '—'}</Text>
                    </View>
                  ) : (
                  <MarkCell
                    ref={(el) => {
                      inputs.current[i] = el;
                    }}
                    value={v}
                    placeholder="—"
                    tone={bad || st === 'failed' ? 'error' : isDirty ? 'dirty' : st === 'saved' ? 'saved' : 'idle'}
                    last={i === rows.length - 1}
                    onChangeText={(t) => onChange(r.id, t)}
                    onSubmit={() => focusNext(i)}
                    accessibilityLabel={`Marks for ${r.student_name ?? 'learner'}, out of ${outOf}`}
                  />
                  )}
                </View>
                {showGrade ? (
                  <View style={styles.colGrade}>
                    {st === 'saved' && !grade ? (
                      <Ionicons name="checkmark-circle" size={16} color={SUCCESS} />
                    ) : (
                      <Text style={[styles.grade, { color: palette.primary }]} numberOfLines={1}>
                        {grade || '—'}
                      </Text>
                    )}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
        {readOnly ? null : <View style={styles.legend}>
          <View style={[styles.legendDot, { borderColor: palette.secondary, backgroundColor: rgba(palette.secondary, 0.14) }]} />
          <Text style={styles.legendText}>not saved yet</Text>
          <View style={[styles.legendDot, { borderColor: DANGER, backgroundColor: 'rgba(180,35,24,0.06)' }]} />
          <Text style={styles.legendText}>check this mark</Text>
        </View>}
      </>
    );
  }

  const barText =
    banner?.text ??
    (saving
      ? 'Saving…'
      : dirtyIds.length
        ? `${dirtyIds.length} unsaved change${dirtyIds.length === 1 ? '' : 's'}`
        : rows.length
          ? 'All marks saved'
          : '');
  const barTone = banner?.tone ?? (dirtyIds.length ? 'info' : 'ok');

  return (
    <ThemedPage>
      <KeyboardAwareScroll
        contentContainerStyle={[styles.content, { paddingTop: pad.top, paddingBottom: pad.bottom + 84 }]}
        revealMargin={96}
        showsVerticalScrollIndicator={false}>
        <ModuleHeading
          title={title || 'Enter marks'}
          description={
            readOnly
              ? 'Marking for this exam is closed: you can view the marks, not change them.'
              : 'Pick your class and subject, type each learner’s marks, then Save.'
          }
          onBack={() => navigation.goBack()}
        />

        {closed ? (
          <View style={[styles.closedNote, { borderColor: rgba(palette.primary, 0.16) }]}>
            <View style={[styles.closedIcon, { backgroundColor: rgba(palette.secondary, 0.22) }]}>
              <Ionicons name="lock-closed" size={16} color={palette.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.closedTitle}>This exam is closed</Text>
              <Text style={styles.closedBody}>
                {readOnly
                  ? 'Marks are view-only. Ask the school office to open the exam again if a mark must change.'
                  : 'Teachers can only view these marks. As school office you can still change them.'}
              </Text>
            </View>
          </View>
        ) : null}

        {slots.length > 0 ? (
          <View style={styles.pickers}>
            <SelectField
              label="Class & subject"
              title="Your classes on this exam"
              icon="people-outline"
              value={slotKey}
              options={slotOptions}
              onChange={chooseSlot}
              disabled={saving}
            />
            <View style={[styles.outOf, { borderColor: rgba(palette.primary, 0.16) }]}>
              <Text style={[styles.outOfLabel, { color: palette.primary }]}>Out of</Text>
              <TextInput
                value={outOfText}
                onChangeText={(t) => {
                  outOfTouched.current = true;
                  setOutOfText(t.replace(/[^0-9]/g, '').slice(0, 4));
                }}
                onBlur={() => setOutOfText(String(outOf))}
                editable={!readOnly}
                keyboardType="number-pad"
                maxLength={4}
                selectTextOnFocus
                style={styles.outOfInput}
                accessibilityLabel="Paper maximum marks"
              />
            </View>
          </View>
        ) : null}

        {body}
      </KeyboardAwareScroll>

      {rows.length > 0 && !readOnly ? (
        <View style={[styles.saveBar, { bottom: bottomBar + 8 }]}>
          <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons
              name={barTone === 'error' ? 'alert-circle' : barTone === 'ok' ? 'checkmark-circle' : 'ellipse'}
              size={barTone === 'info' ? 10 : 16}
              color={barTone === 'error' ? DANGER : barTone === 'ok' ? SUCCESS : palette.secondary}
            />
            <Text
              style={[styles.barText, barTone === 'error' && { color: DANGER }, barTone === 'ok' && { color: SUCCESS }]}
              numberOfLines={3}>
              {barText}
            </Text>
          </View>
          <Pressable
            onPress={() => void save()}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Save marks"
            style={({ pressed }) => [
              styles.saveBtn,
              { backgroundColor: palette.primary },
              (saving || dirtyIds.length === 0) && { opacity: 0.6 },
              pressed && { opacity: 0.85 },
            ]}>
            {saving ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Ionicons name="save-outline" size={16} color="#FFFFFF" />}
            <Text style={styles.saveText}>{dirtyIds.length ? `Save ${dirtyIds.length}` : 'Save'}</Text>
          </Pressable>
        </View>
      ) : null}
    </ThemedPage>
  );
}

type CellTone = 'idle' | 'dirty' | 'saved' | 'error';

/** Boxed marks cell: numeric keyboard, Next to the following learner, kept above the keyboard. */
const MarkCell = forwardRef<
  TextInput,
  {
    value: string;
    placeholder: string;
    tone: CellTone;
    last: boolean;
    onChangeText: (t: string) => void;
    onSubmit: () => void;
    accessibilityLabel: string;
  }
>(function MarkCell({ value, placeholder, tone, last, onChangeText, onSubmit, accessibilityLabel }, ref) {
  const { palette } = useAppTheme();
  const reveal = useKeyboardReveal();
  const box = useRef<View>(null);
  const [focused, setFocused] = useState(false);
  const border =
    tone === 'error'
      ? DANGER
      : focused
        ? palette.primary
        : tone === 'dirty'
          ? palette.secondary
          : tone === 'saved'
            ? rgba(SUCCESS, 0.45)
            : '#D9DED9';
  const bg = tone === 'error' ? 'rgba(180,35,24,0.06)' : tone === 'dirty' ? rgba(palette.secondary, 0.14) : '#FFFFFF';
  return (
    <View ref={box} collapsable={false} style={[styles.cell, { borderColor: border, backgroundColor: bg, borderWidth: focused ? 2 : 1 }]}>
      <TextInput
        ref={ref}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#A3A8A1"
        keyboardType="decimal-pad"
        returnKeyType={last ? 'done' : 'next'}
        blurOnSubmit={last}
        onSubmitEditing={onSubmit}
        selectTextOnFocus
        maxLength={7}
        onFocus={() => {
          setFocused(true);
          reveal?.focused(box.current);
        }}
        onBlur={() => {
          setFocused(false);
          reveal?.blurred(box.current);
        }}
        style={styles.cellInput}
        accessibilityLabel={accessibilityLabel}
      />
    </View>
  );
});

function TableSkeleton() {
  return (
    <View style={styles.table}>
      {Array.from({ length: 8 }, (_, i) => (
        <View key={i} style={[styles.tr, styles.td]}>
          <View style={styles.colNo}>
            <Skeleton width={14} height={10} />
          </View>
          <View style={[styles.colName, { gap: 6 }]}>
            <Skeleton height={12} width="75%" />
            <Skeleton height={9} width="40%" />
          </View>
          <View style={styles.colMark}>
            <Skeleton height={40} radius={10} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16 },
  pickers: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  outOf: {
    width: 84,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingTop: 7,
    paddingBottom: 2,
    minHeight: 52,
  },
  outOfLabel: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  outOfInput: { fontSize: 16, fontWeight: '800', color: INK, paddingVertical: 2, paddingHorizontal: 0 },
  stats: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  table: { ...CARD_SURFACE, overflow: 'hidden', marginBottom: 10 },
  tr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 8 },
  thRow: { paddingVertical: 10 },
  td: { minHeight: 60, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E6ECE9' },
  th: { fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, color: MUTED_INK },
  colNo: { width: 24, alignItems: 'center' },
  colName: { flex: 1, minWidth: 0 },
  colMark: { width: 82 },
  colGrade: { width: 42, alignItems: 'center', textAlign: 'center' },
  no: { fontSize: 12, fontWeight: '700', color: MUTED_INK },
  name: { fontSize: 14, fontWeight: '700', color: INK },
  adm: { marginTop: 2, fontSize: 11.5, color: MUTED_INK },
  grade: { fontSize: 14, fontWeight: '800' },
  cell: { borderRadius: 10, height: 44, justifyContent: 'center' },
  cellInput: { fontSize: 17, fontWeight: '800', color: INK, textAlign: 'center', paddingVertical: 0, paddingHorizontal: 6 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8, paddingHorizontal: 4 },
  legendDot: { width: 14, height: 14, borderRadius: 4, borderWidth: 1.5 },
  legendText: { fontSize: 11.5, color: MUTED_INK, marginRight: 8 },
  saveBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    ...CARD_SURFACE,
    backgroundColor: '#FFFFFF',
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 10,
  },
  barText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: INK },
  saveBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 16 },
  saveText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  closedNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  closedIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  closedTitle: { fontSize: 14.5, fontWeight: '800', color: INK },
  closedBody: { marginTop: 2, fontSize: 12.5, lineHeight: 17, color: MUTED_INK },
  cellRead: { borderWidth: 1, borderColor: '#E6ECE9', backgroundColor: '#F7F8F6' },
  cellReadText: { fontSize: 16, fontWeight: '800', color: INK, textAlign: 'center' },
});
