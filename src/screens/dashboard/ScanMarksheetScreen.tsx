/**
 * Teacher → Scan marks (owner, 2026-12-05: "select exam, next step you take photo, with class dropdown").
 *
 * Step 1 · Choose: exam (open ones), class and subject from dropdowns (only the teacher's own class × subject
 *          pairs on that exam), and the paper's maximum marks.
 * Step 2 · Photo:  take a photo of the paper mark sheet (or pick one), check it, then "Read marks". That calls
 *          POST /assessments/marks/scan-analyze, which charges the marksheet_scan tokens on the server (unchanged).
 * Step 3 · Review: the marks read from the sheet in a table (admission number, name, editable marks); rows that
 *          match no learner are flagged and not saved. Save → POST /assessments/marks/scan-save (overwrites).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useDeskAuth } from '../../context/DeskAuthContext';
import { useAppTheme } from '../../context/AppThemeContext';
import { DashboardStackParamList } from '../../navigation/types';
import { log } from '../../lib/logger';
import {
  examDisplayName,
  fetchMyExamSlots,
  fetchTeacherExams,
  isExamClosed,
  isExamCurrent,
  pickDefaultExam,
  scanMarksheetAnalyze,
  scanMarksheetSave,
  sortExamsForMarking,
  type DeskExam,
  type ExamSlot,
  type ScanMarkRow,
} from '../../lib/teacherPortalApi';
import { CARD_SURFACE, INK, ThemedPage } from '../../components/theme/ThemedPage';
import { rgba } from '../../theme/color';
import { Loader } from '../../components/ui/Loader';
import { KeyboardAwareScroll } from '../../components/auth/KeyboardAwareScroll';
import {
  ErrorState,
  ListSkeleton,
  ModuleHeading,
  MUTED_INK,
  SectionLabel,
  SelectField,
  StateCard,
  StatTile,
  SurfaceCard,
  friendlyError,
  useModulePadding,
} from '../../components/ui/ModuleKit';

type Props = NativeStackScreenProps<DashboardStackParamList, 'ScanMarksheet'>;
type Step = 1 | 2 | 3;
type PreviewRow = ScanMarkRow & { key: string; text: string };

const DANGER = '#B42318';
const SUCCESS = '#067647';
const WARNING = '#B54708';

export function ScanMarksheetScreen({ navigation, route }: Props) {
  const { palette } = useAppTheme();
  const { deskUser } = useDeskAuth();
  const teacherId = String(deskUser?.id ?? deskUser?.user_id ?? '').trim();
  const pad = useModulePadding();
  const want = route.params ?? {};

  const [step, setStep] = useState<Step>(1);
  const [exams, setExams] = useState<DeskExam[]>([]);
  const [examId, setExamId] = useState<string | null>(want.examId ?? null);
  const [slots, setSlots] = useState<ExamSlot[]>([]);
  const [classId, setClassId] = useState<string | null>(want.classId ?? null);
  const [subjectId, setSubjectId] = useState<string | null>(want.subjectId ?? null);
  const [outOfText, setOutOfText] = useState('100');
  const outOf = Math.min(1000, Math.max(1, Number(outOfText) || 100));

  const [loading, setLoading] = useState(true);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [imageUri, setImageUri] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [readInfo, setReadInfo] = useState<{ parsed: number; matched: number; subject: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ added: number; updated: number; failed: number; errors: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // ── Exams ───────────────────────────────────────────────────────────────────────────────────────
  const boot = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const open = sortExamsForMarking(await fetchTeacherExams(40)).filter((e) => !isExamClosed(e));
      setExams(open);
      setExamId((prev) => (prev && open.some((e) => e.id === prev) ? prev : pickDefaultExam(open)?.id ?? null));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      log.warn('ScanMarksheet', msg);
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void boot();
  }, [boot]);

  // ── The teacher's classes × subjects on the chosen exam ─────────────────────────────────────────
  useEffect(() => {
    if (!examId) {
      setSlots([]);
      return;
    }
    let cancelled = false;
    setSlotsLoading(true);
    void fetchMyExamSlots(examId, teacherId)
      .then((list) => {
        if (cancelled) return;
        setSlots(list);
        setClassId((prev) => (prev && list.some((s) => s.classId === prev) ? prev : list[0]?.classId ?? null));
      })
      .catch((e) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setSlotsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [examId, teacherId]);

  const classOptions = useMemo(() => {
    const map = new Map<string, { name: string; n: number }>();
    for (const s of slots) {
      const cur = map.get(s.classId);
      map.set(s.classId, { name: s.className, n: (cur?.n ?? 0) + 1 });
    }
    return [...map.entries()].map(([key, v]) => ({
      key,
      label: v.name,
      hint: `${v.n} subject${v.n === 1 ? '' : 's'} you teach`,
    }));
  }, [slots]);

  const subjectOptions = useMemo(
    () =>
      slots
        .filter((s) => s.classId === classId)
        .map((s) => ({
          key: s.subjectId,
          label: s.subjectName,
          hint: s.seeded && s.total > 0 ? `${s.entered} of ${s.total} entered` : 'Not started',
        })),
    [slots, classId],
  );

  useEffect(() => {
    if (!subjectOptions.length) {
      setSubjectId(null);
      return;
    }
    setSubjectId((prev) => (prev && subjectOptions.some((o) => o.key === prev) ? prev : subjectOptions[0].key));
  }, [subjectOptions]);

  const exam = exams.find((e) => e.id === examId) ?? null;
  const className = classOptions.find((o) => o.key === classId)?.label ?? '';
  const subjectName = subjectOptions.find((o) => o.key === subjectId)?.label ?? '';
  const ready = Boolean(examId && classId && subjectId);

  // ── Photo ───────────────────────────────────────────────────────────────────────────────────────
  const pickImage = async (fromCamera: boolean) => {
    setError(null);
    try {
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setError('Allow the camera for Tukua in your phone settings, or choose a photo from the gallery.');
          return;
        }
      }
      const opts: ImagePicker.ImagePickerOptions = { quality: 0.7, base64: true, allowsEditing: false };
      const result = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      if (!asset.base64) {
        setError('That photo could not be read. Try taking it again.');
        return;
      }
      setImageUri(asset.uri);
      setImageBase64(asset.base64);
      setRows([]);
      setReadInfo(null);
      setSaved(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const analyze = async () => {
    if (!examId || !classId || !subjectId || !imageBase64) return;
    setAnalyzing(true);
    setError(null);
    try {
      const data = await scanMarksheetAnalyze({
        exam_id: examId,
        class_id: classId,
        subject_id: subjectId,
        image_base64: imageBase64,
        max_marks: outOf,
      });
      const list = Array.isArray(data?.rows) ? data.rows : [];
      setRows(
        list.map((r, i) => ({
          ...r,
          key: `${r.admission_number || 'row'}-${i}`,
          text: r.marks == null ? '' : String(r.marks),
        })),
      );
      setReadInfo({
        parsed: Number(data?.parsed_count ?? list.length),
        matched: Number(data?.matched_count ?? list.filter((r) => r.student_user_id).length),
        subject: String(data?.subject_name || subjectName),
      });
      setSaved(null);
      setStep(3);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      log.warn('ScanMarksheet', msg);
      setError(
        /token|balance|insufficient|402/i.test(msg)
          ? `Not enough Tukua tokens to read this sheet. Add tokens in Profile → Tokens, then try again. (${msg})`
          : /vision|openrouter|configured|api.?key/i.test(msg)
            ? 'Reading photos is not set up on this server yet. Ask the school office or Tukua support.'
            : friendlyError(msg) || 'Could not read the photo. Try a clearer, flatter photo.',
      );
    } finally {
      setAnalyzing(false);
    }
  };

  // ── Review + save ───────────────────────────────────────────────────────────────────────────────
  const rowProblem = (r: PreviewRow): string | null => {
    const t = r.text.trim();
    if (!t) return null;
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0) return 'Not a number';
    if (n > outOf) return `Above ${outOf}`;
    return null;
  };
  const matchedRows = rows.filter((r) => r.student_user_id);
  const unmatched = rows.length - matchedRows.length;
  const invalid = matchedRows.filter((r) => rowProblem(r) != null).length;
  const toSave = matchedRows.filter((r) => r.text.trim() !== '' && rowProblem(r) == null).length;

  const save = async () => {
    if (!examId || !subjectId || saving) return;
    if (invalid) {
      setError(`${invalid} mark${invalid === 1 ? ' is' : 's are'} not valid (0 to ${outOf}). Fix the red cells first.`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const data = await scanMarksheetSave({
        exam_id: examId,
        subject_id: subjectId,
        max_marks: outOf,
        rows: rows.map(({ key: _k, text, ...r }) => ({ ...r, marks: text.trim() === '' ? null : Number(text) })),
      });
      setSaved({
        added: Number(data?.added ?? 0),
        updated: Number(data?.updated ?? 0),
        failed: Number(data?.failed ?? 0),
        errors: Array.isArray(data?.errors) ? data.errors.slice(0, 3) : [],
      });
    } catch (e) {
      setError(friendlyError(e instanceof Error ? e.message : String(e)));
    } finally {
      setSaving(false);
    }
  };

  const restart = () => {
    setImageUri(null);
    setImageBase64(null);
    setRows([]);
    setReadInfo(null);
    setSaved(null);
    setError(null);
    setStep(2);
  };

  // ── Render ──────────────────────────────────────────────────────────────────────────────────────
  const selectionSummary = (
    <SurfaceCard style={styles.summary} onPress={() => setStep(1)} accessibilityLabel="Change exam, class or subject">
      <View style={[styles.iconBox, { backgroundColor: rgba(palette.primary, 0.08) }]}>
        <Ionicons name="document-text-outline" size={18} color={palette.primary} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.summaryTitle} numberOfLines={1}>
          {className} · {subjectName}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {exam ? examDisplayName(exam) : 'Exam'} · out of {outOf}
        </Text>
      </View>
      <Text style={[styles.link, { color: palette.primary }]}>Change</Text>
    </SurfaceCard>
  );

  let content: React.ReactNode;
  if (loading) {
    content = <ListSkeleton rows={3} height={56} />;
  } else if (loadError && exams.length === 0) {
    content = <ErrorState title="Couldn’t load exams" message={loadError} onRetry={() => void boot()} />;
  } else if (exams.length === 0) {
    content = (
      <StateCard
        icon="lock-closed-outline"
        title="No exam is open for marking"
        body="Marks can be scanned only into an exam that is open. Ask the school office to open it."
      />
    );
  } else if (step === 1) {
    content = (
      <>
        <SectionLabel>1 · What are you scanning?</SectionLabel>
        <View style={styles.fields}>
          <SelectField
            label="Exam"
            title="Open exams"
            icon="clipboard-outline"
            value={examId}
            onChange={(id) => {
              setExamId(id);
              setClassId(null);
            }}
            options={exams.map((e) => ({
              key: e.id,
              label: examDisplayName(e),
              hint: [e.term, e.academic_year ?? e.academicyear].filter(Boolean).join(' · ') || null,
              badge: isExamCurrent(e) ? 'Current' : null,
            }))}
          />
          <SelectField
            label="Class"
            title="Your classes on this exam"
            icon="people-outline"
            value={classId}
            onChange={setClassId}
            options={classOptions}
            placeholder={slotsLoading ? 'Loading…' : classOptions.length ? 'Select class' : 'None of your classes'}
            disabled={slotsLoading}
          />
          <View style={styles.inline}>
            <SelectField
              label="Subject"
              title={`Your subjects in ${className || 'this class'}`}
              icon="book-outline"
              value={subjectId}
              onChange={setSubjectId}
              options={subjectOptions}
              placeholder={classId ? 'Select subject' : 'Pick a class first'}
              disabled={slotsLoading || !classId}
            />
            <View style={[styles.outOf, { borderColor: rgba(palette.primary, 0.16) }]}>
              <Text style={[styles.outOfLabel, { color: palette.primary }]}>Out of</Text>
              <TextInput
                value={outOfText}
                onChangeText={(t) => setOutOfText(t.replace(/[^0-9]/g, '').slice(0, 4))}
                onBlur={() => setOutOfText(String(outOf))}
                keyboardType="number-pad"
                selectTextOnFocus
                style={styles.outOfInput}
                accessibilityLabel="Paper maximum marks"
              />
            </View>
          </View>
        </View>
        {!slotsLoading && examId && classOptions.length === 0 ? (
          <StateCard
            icon="people-outline"
            title="None of your classes on this exam"
            body="Pick another exam, or ask the school office to add your subjects to your workload."
          />
        ) : null}
        <PrimaryButton label="Next: take photo" icon="arrow-forward" disabled={!ready} onPress={() => setStep(2)} />
      </>
    );
  } else if (step === 2) {
    content = (
      <>
        {selectionSummary}
        <SectionLabel>2 · Photo of the mark sheet</SectionLabel>
        {imageUri ? (
          <SurfaceCard>
            <Image source={{ uri: imageUri }} style={styles.preview} resizeMode="contain" />
            {analyzing ? (
              <View style={styles.reading}>
                <Loader size={44} label="Reading the marks…" />
              </View>
            ) : (
              <View style={styles.btnRow}>
                <SecondaryButton label="Retake" icon="camera-reverse-outline" onPress={() => void pickImage(true)} />
                <PrimaryButton label="Read marks" icon="scan-outline" onPress={() => void analyze()} flex />
              </View>
            )}
            <Text style={styles.tokenNote}>Reading a sheet uses Tukua tokens.</Text>
          </SurfaceCard>
        ) : (
          <SurfaceCard style={styles.cameraCard} onPress={() => void pickImage(true)} accessibilityLabel="Take a photo">
            <View style={[styles.cameraIcon, { backgroundColor: palette.primary }]}>
              <Ionicons name="camera" size={30} color="#FFFFFF" />
            </View>
            <Text style={styles.cameraTitle}>Take photo</Text>
            <Text style={styles.cameraBody}>
              Lay the sheet flat in good light with the whole table in the frame. Admission numbers and marks must be
              readable.
            </Text>
          </SurfaceCard>
        )}
        {!imageUri ? <SecondaryButton label="Choose from gallery" icon="images-outline" onPress={() => void pickImage(false)} /> : null}
      </>
    );
  } else {
    content = (
      <>
        {selectionSummary}
        <SectionLabel>3 · Check the marks, then save</SectionLabel>
        <View style={styles.stats}>
          <StatTile label="Read" value={String(readInfo?.parsed ?? rows.length)} />
          <StatTile label="Matched" value={String(readInfo?.matched ?? matchedRows.length)} />
          <StatTile label="To save" value={String(toSave)} />
        </View>
        {unmatched > 0 ? (
          <Text style={[styles.note, { color: WARNING }]}>
            {unmatched} row{unmatched === 1 ? '' : 's'} matched no learner in {className} (shown in orange) and will not be saved.
          </Text>
        ) : null}
        {rows.length === 0 ? (
          <StateCard
            icon="scan-outline"
            title="No marks found on the photo"
            body="Try again with a flatter, clearer photo of the whole sheet."
            actionLabel="Retake photo"
            onAction={restart}
          />
        ) : (
          <View style={styles.table}>
            <View style={[styles.tr, styles.thRow, { backgroundColor: rgba(palette.primary, 0.06) }]}>
              <Text style={[styles.th, { width: 70 }]}>Adm</Text>
              <Text style={[styles.th, { flex: 1 }]}>Learner</Text>
              <Text style={[styles.th, { width: 76, textAlign: 'center' }]}>{`/${outOf}`}</Text>
            </View>
            {rows.map((r, i) => {
              const problem = rowProblem(r);
              const noMatch = !r.student_user_id;
              return (
                <View key={r.key} style={[styles.tr, styles.td, i % 2 === 1 && { backgroundColor: rgba(palette.primary, 0.025) }]}>
                  <Text style={[styles.adm, { width: 70 }]} numberOfLines={1}>
                    {r.admission_number || '—'}
                  </Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.name, noMatch && { color: WARNING }]} numberOfLines={1}>
                      {r.student_name || 'Not matched'}
                    </Text>
                    {noMatch || problem ? (
                      <Text style={[styles.small, { color: noMatch ? WARNING : DANGER }]} numberOfLines={1}>
                        {noMatch ? 'No learner with this number' : problem}
                      </Text>
                    ) : null}
                  </View>
                  <TextInput
                    value={r.text}
                    onChangeText={(t) => {
                      const cleaned = t.replace(',', '.').replace(/[^0-9.]/g, '');
                      setRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, text: cleaned } : x)));
                      setSaved(null);
                    }}
                    keyboardType="decimal-pad"
                    selectTextOnFocus
                    editable={!noMatch}
                    style={[
                      styles.cell,
                      { borderColor: problem ? DANGER : '#D9DED9' },
                      problem && { backgroundColor: 'rgba(180,35,24,0.06)' },
                      noMatch && { opacity: 0.5 },
                    ]}
                    accessibilityLabel={`Marks for ${r.student_name ?? r.admission_number ?? 'row'}`}
                  />
                </View>
              );
            })}
          </View>
        )}

        {saved ? (
          <SurfaceCard style={styles.result}>
            <Ionicons
              name={saved.failed ? 'alert-circle' : 'checkmark-circle'}
              size={22}
              color={saved.failed ? DANGER : SUCCESS}
            />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.summaryTitle}>
                {saved.failed ? `${saved.failed} not saved` : 'Marks saved'}
              </Text>
              <Text style={styles.meta}>
                {saved.added} new · {saved.updated} updated{saved.failed ? ` · ${saved.failed} failed` : ''}
                {saved.errors.length ? `\n${saved.errors.join('\n')}` : ''}
              </Text>
            </View>
          </SurfaceCard>
        ) : null}

        {saved && !saved.failed ? (
          <View style={styles.btnRow}>
            <SecondaryButton label="Scan another" icon="camera-outline" onPress={restart} />
            <PrimaryButton
              label="Open marks table"
              icon="grid-outline"
              flex
              onPress={() =>
                examId &&
                navigation.navigate('EnterMarksEntry', {
                  examId,
                  title: exam ? examDisplayName(exam) : 'Enter marks',
                  classId: classId ?? undefined,
                  subjectId: subjectId ?? undefined,
                })
              }
            />
          </View>
        ) : rows.length ? (
          <View style={styles.btnRow}>
            <SecondaryButton label="Retake" icon="camera-reverse-outline" onPress={restart} />
            <PrimaryButton
              label={saving ? 'Saving…' : `Save ${toSave} mark${toSave === 1 ? '' : 's'}`}
              icon="save-outline"
              flex
              busy={saving}
              disabled={saving || toSave === 0}
              onPress={() => void save()}
            />
          </View>
        ) : null}
      </>
    );
  }

  return (
    <ThemedPage>
      <KeyboardAwareScroll
        contentContainerStyle={[styles.content, { paddingTop: pad.top, paddingBottom: pad.bottom + 12 }]}
        showsVerticalScrollIndicator={false}>
        <ModuleHeading
          title="Scan marks"
          description="Choose the exam and class, photograph the paper mark sheet, check the marks, then save."
          onBack={() => (step > 1 && !loading ? setStep((s) => (s - 1) as Step) : navigation.goBack())}
          backLabel={step > 1 ? 'Back' : undefined}
        />
        {!loading && exams.length > 0 ? <Stepper step={step} /> : null}
        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={16} color={DANGER} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        {content}
      </KeyboardAwareScroll>
    </ThemedPage>
  );
}

function Stepper({ step }: { step: Step }) {
  const { palette } = useAppTheme();
  const labels = ['Choose', 'Photo', 'Review'];
  return (
    <View style={styles.stepper}>
      {labels.map((l, i) => {
        const n = (i + 1) as Step;
        const done = n < step;
        const on = n === step;
        return (
          <React.Fragment key={l}>
            {i > 0 ? <View style={[styles.stepLine, { backgroundColor: n <= step ? palette.primary : '#D9DED9' }]} /> : null}
            <View style={styles.stepItem}>
              <View
                style={[
                  styles.stepDot,
                  on || done
                    ? { backgroundColor: palette.primary, borderColor: palette.primary }
                    : { backgroundColor: '#FFFFFF', borderColor: '#D9DED9' },
                ]}>
                {done ? (
                  <Ionicons name="checkmark" size={13} color="#FFFFFF" />
                ) : (
                  <Text style={[styles.stepNo, { color: on ? '#FFFFFF' : MUTED_INK }]}>{n}</Text>
                )}
              </View>
              <Text style={[styles.stepLabel, on && { color: palette.primary }]}>{l}</Text>
            </View>
          </React.Fragment>
        );
      })}
    </View>
  );
}

function PrimaryButton({
  label,
  icon,
  onPress,
  disabled,
  busy,
  flex,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  flex?: boolean;
}) {
  const { palette } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: palette.primary },
        flex && { flex: 1 },
        disabled && { opacity: 0.5 },
        pressed && { opacity: 0.85 },
      ]}>
      {busy ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Ionicons name={icon} size={17} color="#FFFFFF" />}
      <Text style={styles.btnText}>{label}</Text>
    </Pressable>
  );
}

function SecondaryButton({ label, icon, onPress }: { label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void }) {
  const { palette } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.btn,
        styles.btnSecondary,
        { borderColor: rgba(palette.primary, 0.2) },
        pressed && { opacity: 0.85 },
      ]}>
      <Ionicons name={icon} size={17} color={palette.primary} />
      <Text style={[styles.btnText, { color: palette.primary }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16 },
  stepper: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, paddingHorizontal: 4 },
  stepItem: { alignItems: 'center', gap: 4 },
  stepDot: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  stepNo: { fontSize: 12, fontWeight: '800' },
  stepLabel: { fontSize: 11, fontWeight: '700', color: MUTED_INK },
  stepLine: { flex: 1, height: 2, borderRadius: 1, marginHorizontal: 6, marginBottom: 16 },
  fields: { gap: 10, marginBottom: 12 },
  inline: { flexDirection: 'row', gap: 10 },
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
  summary: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBox: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  summaryTitle: { fontSize: 14.5, fontWeight: '800', color: INK },
  meta: { marginTop: 2, fontSize: 12, color: MUTED_INK },
  link: { fontSize: 13, fontWeight: '800' },
  cameraCard: { alignItems: 'center', paddingVertical: 28, paddingHorizontal: 20 },
  cameraIcon: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  cameraTitle: { fontSize: 17, fontWeight: '800', color: INK },
  cameraBody: { marginTop: 6, fontSize: 13, lineHeight: 19, color: MUTED_INK, textAlign: 'center' },
  preview: { width: '100%', height: 300, borderRadius: 12, backgroundColor: '#F2F3F0', marginBottom: 12 },
  reading: { alignItems: 'center', paddingVertical: 8 },
  tokenNote: { marginTop: 8, fontSize: 11.5, color: MUTED_INK, textAlign: 'center' },
  btnRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    paddingVertical: 13,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  btnSecondary: { backgroundColor: '#FFFFFF', borderWidth: 1 },
  btnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14.5 },
  stats: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  note: { fontSize: 12.5, fontWeight: '600', marginBottom: 10 },
  table: { ...CARD_SURFACE, overflow: 'hidden', marginBottom: 12 },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  thRow: { paddingVertical: 10 },
  td: { minHeight: 56, paddingVertical: 7, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E6ECE9' },
  th: { fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, color: MUTED_INK },
  adm: { fontSize: 12.5, fontWeight: '700', color: INK },
  name: { fontSize: 14, fontWeight: '700', color: INK },
  small: { marginTop: 2, fontSize: 11 },
  cell: {
    width: 76,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    backgroundColor: '#FFFFFF',
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '800',
    color: INK,
    paddingVertical: 0,
  },
  result: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(180,35,24,0.07)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  errorText: { flex: 1, fontSize: 13, lineHeight: 18, color: DANGER, fontWeight: '600' },
});
