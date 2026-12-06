/**
 * Record a discipline case (teachers, staff and the office).
 *
 * POST /discipline/cases/analyze takes admission numbers + one narrative (+ notify_parent, use_ai) and
 * works out category / severity / steps itself. The phone puts the date, category, severity, action
 * taken and witnesses into that narrative so the record keeps them; office roles (who may PATCH) then
 * set category / severity / action taken on the saved case to exactly what was picked.
 * (The old form posted student_id / category / narrative, which the API's whitelist refused.)
 *
 * Owner, 2026-12-05:
 * - Saving must be fast. The case is saved WITHOUT AI (use_ai: false, the server's quick summary, ~1 s); the AI
 *   write-up, when wanted, runs after the save in the background (POST /discipline/cases/:caseNumber/analyze) with
 *   a visible progress card on the result screen. Before, the save waited for two model calls on the server.
 * - A teacher only records: no "notify parent" option (notify_parent: false is sent, because the server notifies
 *   by default). The school office / discipline master decides in Desk; on the phone they keep the switch, off.
 * - Learners are picked with the shared PersonPicker (avatars, picked learners stay as cards).
 * - "Record case" is the one major button: brand yellow, large.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../context/AppThemeContext';
import { useDeskAuth } from '../../context/DeskAuthContext';
import { useDialog } from '../../context/DialogContext';
import { DashboardStackParamList } from '../../navigation/types';
import { KeyboardAwareScroll } from '../../components/auth/KeyboardAwareScroll';
import { INK, ThemedPage } from '../../components/theme/ThemedPage';
import { rgba } from '../../theme/color';
import {
  MUTED_INK,
  ModuleHeading,
  SelectField,
  StatusPill,
  SurfaceCard,
  friendlyError,
  useModulePadding,
} from '../../components/ui/ModuleKit';
import { FieldLabel, FormInput, OptionPills, PrimaryButton, ReportText } from '../../components/discipline/DisciplineParts';
import {
  COMMON_DISCIPLINE_CATEGORIES,
  DISCIPLINE_SEVERITIES,
  cap,
  fetchDisciplineCategoryNames,
  isDisciplineOffice,
  recordDisciplineCase,
  searchDisciplineStudentHits,
  todayIso,
  updateDisciplineIncident,
  writeDisciplineCaseReport,
  type RecordCaseResult,
  type StudentHit,
} from '../../lib/disciplineApi';
import { PersonPicker, type PersonHit } from '../../components/ui/PersonPicker';
import { log } from '../../lib/logger';

type Props = NativeStackScreenProps<DashboardStackParamList, 'RecordDiscipline'>;

type DateChoice = 'today' | 'yesterday' | 'other';

function validIsoDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const [y, mo, da] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(y, mo - 1, da);
  return d.getFullYear() === y && d.getMonth() === mo - 1 && d.getDate() === da && y > 2000 && v <= todayIso();
}

export function RecordDisciplineScreen({ navigation, route }: Props) {
  const { palette } = useAppTheme();
  const { showDialog } = useDialog();
  const { persona, activeRoles } = useDeskAuth();
  const office = isDisciplineOffice(activeRoles, persona);
  const pad = useModulePadding();

  const preset: PersonHit[] = route.params?.admissionNumber
    ? [
        {
          id: route.params.admissionNumber,
          name: route.params.name || route.params.admissionNumber,
          subtitle: [`Adm ${route.params.admissionNumber}`, route.params.classLabel].filter(Boolean).join(' · '),
          data: {
            id: route.params.admissionNumber,
            admission_number: route.params.admissionNumber,
            name: route.params.name || route.params.admissionNumber,
            class_label: route.params.classLabel,
          } as StudentHit,
        },
      ]
    : [];

  const [selected, setSelected] = useState<PersonHit[]>(preset);
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState('');
  const [severity, setSeverity] = useState<string>('');
  const [dateChoice, setDateChoice] = useState<DateChoice>('today');
  const [otherDate, setOtherDate] = useState('');
  const [narrative, setNarrative] = useState('');
  const [action, setAction] = useState('');
  const [witnesses, setWitnesses] = useState('');
  // Only the office may notify parents from the phone, and it starts off; a teacher never does.
  const [notifyParent, setNotifyParent] = useState(false);
  const [useAi, setUseAi] = useState(true);
  // Background AI write-up after the save.
  const [aiState, setAiState] = useState<'idle' | 'running' | 'done' | 'failed'>('idle');
  const [aiReport, setAiReport] = useState<string | null>(null);
  const [aiSeconds, setAiSeconds] = useState(0);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  useEffect(() => {
    if (aiState !== 'running') return undefined;
    const t = setInterval(() => setAiSeconds((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [aiState]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<(RecordCaseResult & { adjusted: boolean }) | null>(null);

  const isCommendationCase = /commend|merit|award|praise/i.test(category);

  useEffect(() => {
    void fetchDisciplineCategoryNames().then(setCategories);
  }, []);

  const categoryOptions = useMemo(
    () => [...new Set([...categories, ...COMMON_DISCIPLINE_CATEGORIES])].map((n) => ({ key: n, label: n })),
    [categories],
  );

  const clearError = (k: string) =>
    setErrors((e) => {
      if (!e[k]) return e;
      const next = { ...e };
      delete next[k];
      return next;
    });

  const incidentDate = dateChoice === 'today' ? todayIso() : dateChoice === 'yesterday' ? todayIso(1) : otherDate.trim();

  const reset = () => {
    setSelected([]);
    setCategory('');
    setSeverity('');
    setDateChoice('today');
    setOtherDate('');
    setNarrative('');
    setAction('');
    setWitnesses('');
    setNotifyParent(false);
    setErrors({});
    setResult(null);
    setAiState('idle');
    setAiReport(null);
    setAiSeconds(0);
  };

  const startAiReport = (caseNumber: string) => {
    setAiState('running');
    setAiSeconds(0);
    writeDisciplineCaseReport(caseNumber)
      .then((md) => {
        if (!mounted.current) return;
        setAiReport(md);
        setAiState(md ? 'done' : 'failed');
      })
      .catch((e) => {
        log.warn('RecordDiscipline', `AI write-up: ${String(e)}`);
        if (mounted.current) setAiState('failed');
      });
  };

  const submit = async () => {
    const errs: Record<string, string> = {};
    if (!selected.length) errs.students = 'Pick at least one learner.';
    if (!category) errs.category = 'Choose a category.';
    if (!isCommendationCase && !severity) errs.severity = 'Choose how serious it was.';
    if (!validIsoDate(incidentDate)) errs.date = 'Use a date like 2026-11-08 (not in the future).';
    if (narrative.trim().length < 10) errs.narrative = 'Describe what happened (at least a sentence).';
    setErrors(errs);
    if (Object.keys(errs).length) {
      showDialog({ title: 'Check the form', message: Object.values(errs)[0], variant: 'warning' });
      return;
    }

    const lines = [
      `Date of incident: ${incidentDate}`,
      `Category: ${category}`,
      !isCommendationCase && severity ? `Severity (recorder's assessment): ${cap(severity)}` : null,
      '',
      `What happened: ${narrative.trim()}`,
      action.trim() ? `Action taken: ${action.trim()}` : null,
      witnesses.trim() ? `Witnesses: ${witnesses.trim()}` : null,
    ].filter((l) => l !== null) as string[];
    const caseNarrative = lines.join('\n').slice(0, 12000);

    setSubmitting(true);
    try {
      // Saved without AI: fast. The AI write-up (if wanted) runs after, in the background.
      const res = await recordDisciplineCase({
        admission_numbers: selected.map((s) => (s.data as StudentHit | undefined)?.admission_number ?? s.id),
        case_narrative: caseNarrative,
        notify_parent: office ? notifyParent : false,
        use_ai: false,
      });
      // Office roles may correct the server's classification to what was picked.
      let adjusted = false;
      if (office && res.incident_id) {
        try {
          const actionLines = action
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
          await updateDisciplineIncident(res.incident_id, {
            category_label: category,
            ...(isCommendationCase ? { sentiment: 'positive', severity: 'low' } : { severity }),
            ...(actionLines.length ? { steps_taken: JSON.stringify(actionLines) } : {}),
          });
          adjusted = true;
        } catch {
          /* the case is saved; the server's own classification stays */
        }
      }
      setResult({ ...res, adjusted });
      if (useAi && res.case_number) startAiReport(res.case_number);
    } catch (e) {
      showDialog({
        title: 'Could not save the case',
        message: friendlyError(e instanceof Error ? e.message : String(e)),
        variant: 'warning',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    return (
      <ThemedPage>
        <KeyboardAwareScroll
          contentContainerStyle={{ paddingTop: pad.top, paddingBottom: pad.bottom, paddingHorizontal: 16, gap: 12 }}
          showsVerticalScrollIndicator={false}>
          <ModuleHeading title="Case recorded" onBack={() => navigation.goBack()} />
          <SurfaceCard>
            <View style={styles.successHead}>
              <View style={[styles.successIcon, { backgroundColor: 'rgba(6,118,71,0.10)' }]}>
                <Ionicons name="checkmark-circle" size={30} color="#067647" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.successTitle}>Saved{result.case_number ? ` as ${result.case_number}` : ''}</Text>
                <Text style={styles.successMeta}>
                  {selected.map((s) => s.name).join(', ')}
                  {office && notifyParent ? ' · parent will be notified' : ''}
                </Text>
              </View>
            </View>
            <View style={styles.pills}>
              <StatusPill label={result.adjusted ? category : cap(result.category) || category} tone="primary" />
              {result.adjusted && !isCommendationCase && severity ? (
                <StatusPill label={`${cap(severity)} severity`} tone="warning" />
              ) : result.severity ? (
                <StatusPill label={`${cap(result.severity)} severity`} tone="warning" />
              ) : null}
            </View>
            {!office ? (
              <Text style={styles.hint}>
                The school office / discipline master reviews the case, decides what happens next and whether parents
                are told.
              </Text>
            ) : null}
          </SurfaceCard>
          {aiState === 'running' ? (
            <SurfaceCard>
              <View style={styles.aiRow}>
                <ActivityIndicator color={palette.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.reportTitle}>Tukua AI is writing the report…</Text>
                  <Text style={styles.hint}>
                    The case is already saved. This can take up to a minute ({aiSeconds}s); you can leave this page.
                  </Text>
                </View>
              </View>
              <View style={[styles.aiBar, { backgroundColor: rgba(palette.primary, 0.08) }]}>
                <View
                  style={[
                    styles.aiBarFill,
                    { backgroundColor: palette.secondary, width: `${Math.min(95, Math.round((aiSeconds / 45) * 100))}%` },
                  ]}
                />
              </View>
            </SurfaceCard>
          ) : aiState === 'failed' ? (
            <SurfaceCard>
              <Text style={styles.reportTitle}>AI report not ready</Text>
              <Text style={styles.hint}>The case is saved. The AI write-up didn’t finish; try again.</Text>
              {result.case_number ? (
                <View style={{ marginTop: 10 }}>
                  <PrimaryButton
                    label="Try the AI report again"
                    icon="sparkles-outline"
                    tone="outline"
                    onPress={() => startAiReport(result.case_number as string)}
                  />
                </View>
              ) : null}
            </SurfaceCard>
          ) : null}
          {aiReport || result.report_md ? (
            <SurfaceCard>
              <Text style={styles.reportTitle}>{aiReport ? 'AI case report' : 'Case summary'}</Text>
              <ReportText text={(aiReport || result.report_md) as string} />
            </SurfaceCard>
          ) : null}
          {result.incident_id ? (
            <PrimaryButton
              label="View case"
              icon="document-text-outline"
              onPress={() => navigation.replace('DisciplineDetail', { id: result.incident_id ?? undefined })}
            />
          ) : null}
          <PrimaryButton label="Record another case" icon="add" tone="outline" onPress={reset} />
        </KeyboardAwareScroll>
      </ThemedPage>
    );
  }

  return (
    <ThemedPage>
      <KeyboardAwareScroll
        contentContainerStyle={{ paddingTop: pad.top, paddingBottom: pad.bottom, paddingHorizontal: 16 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        revealMargin={40}>
        <ModuleHeading
          title="Record case"
          description="Log a conduct incident or a commendation for one or more learners."
          onBack={() => navigation.goBack()}
        />

        <SurfaceCard style={{ marginTop: 12 }}>
          <FieldLabel required>Learner(s)</FieldLabel>
          <PersonPicker
            multiple
            noun="learner"
            value={selected}
            onChange={(list) => {
              setSelected(list);
              clearError('students');
            }}
            search={(q) => searchDisciplineStudentHits(q, 12)}
            helper="Type a name or admission number. You can add more than one learner."
            error={errors.students}
          />

          <FieldLabel required>Date of incident</FieldLabel>
          <OptionPills<DateChoice>
            options={['today', 'yesterday', 'other']}
            labels={{ today: 'Today', yesterday: 'Yesterday', other: 'Another day' }}
            value={dateChoice}
            onChange={(v) => {
              setDateChoice(v);
              clearError('date');
            }}
          />
          {dateChoice === 'other' ? (
            <View style={{ marginTop: 8 }}>
              <FormInput
                value={otherDate}
                onChangeText={(t) => {
                  setOtherDate(t);
                  clearError('date');
                }}
                placeholder="YYYY-MM-DD"
                keyboardType="numbers-and-punctuation"
                maxLength={10}
                error={errors.date}
              />
            </View>
          ) : null}

          <FieldLabel required>Category / offence</FieldLabel>
          <SelectField
            label="Category"
            icon="pricetag-outline"
            value={category}
            placeholder="Choose a category"
            onChange={(v) => {
              setCategory(v);
              clearError('category');
            }}
            options={categoryOptions}
          />
          {errors.category ? <Text style={styles.errorText}>{errors.category}</Text> : null}

          {!isCommendationCase ? (
            <>
              <FieldLabel required>Severity</FieldLabel>
              <OptionPills
                options={DISCIPLINE_SEVERITIES}
                value={severity as (typeof DISCIPLINE_SEVERITIES)[number] | ''}
                onChange={(v) => {
                  setSeverity(v);
                  clearError('severity');
                }}
              />
              {errors.severity ? <Text style={styles.errorText}>{errors.severity}</Text> : null}
            </>
          ) : null}

          <FieldLabel required>What happened</FieldLabel>
          <FormInput
            value={narrative}
            onChangeText={(t) => {
              setNarrative(t);
              clearError('narrative');
            }}
            multiline
            placeholder={isCommendationCase ? 'What the learner did well…' : 'Where, when and what happened…'}
            maxLength={9000}
            error={errors.narrative}
          />

          <FieldLabel>Action taken</FieldLabel>
          <FormInput
            value={action}
            onChangeText={setAction}
            multiline
            placeholder={'e.g. Spoken to by class teacher\nParent called'}
            maxLength={2000}
          />

          <FieldLabel>Witnesses</FieldLabel>
          <FormInput value={witnesses} onChangeText={setWitnesses} placeholder="Names (optional)" maxLength={500} />

          {office ? (
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchTitle}>Notify parent</Text>
                <Text style={styles.switchHint}>Sends the parent an SMS / email about this case.</Text>
              </View>
              <Switch
                value={notifyParent}
                onValueChange={setNotifyParent}
                trackColor={{ true: palette.primary, false: '#D0D5DD' }}
                thumbColor="#FFFFFF"
              />
            </View>
          ) : null}
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.switchTitle}>AI write-up</Text>
              <Text style={styles.switchHint}>
                The case saves at once; Tukua AI then writes a full report in the background (uses tokens).
              </Text>
            </View>
            <Switch
              value={useAi}
              onValueChange={setUseAi}
              trackColor={{ true: palette.primary, false: '#D0D5DD' }}
              thumbColor="#FFFFFF"
            />
          </View>
        </SurfaceCard>

        <View style={{ marginTop: 14 }}>
          <PrimaryButton
            label="Record case"
            busyLabel="Saving case…"
            icon="shield-checkmark-outline"
            tone="accent"
            size="lg"
            busy={submitting}
            onPress={() => void submit()}
          />
        </View>
      </KeyboardAwareScroll>
    </ThemedPage>
  );
}

const styles = StyleSheet.create({
  selectedWrap: { gap: 8, marginBottom: 8 },
  selectedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  selectedName: { fontSize: 14.5, fontWeight: '800' },
  selectedMeta: { marginTop: 2, fontSize: 12, color: MUTED_INK },
  hitList: { marginTop: 8, borderRadius: 12, overflow: 'hidden', borderWidth: 1, backgroundColor: '#FFFFFF' },
  hitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(0,0,0,0.08)',
  },
  hitName: { fontWeight: '700', color: INK, fontSize: 14.5 },
  hint: { marginTop: 6, fontSize: 12, color: MUTED_INK, lineHeight: 17 },
  errorText: { marginTop: 4, fontSize: 12, color: '#B42318', fontWeight: '600' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 },
  switchTitle: { fontSize: 14.5, fontWeight: '700', color: INK },
  switchHint: { marginTop: 2, fontSize: 12, color: MUTED_INK },
  successHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  successIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  successTitle: { fontSize: 17, fontWeight: '800', color: INK },
  successMeta: { marginTop: 3, fontSize: 12.5, color: MUTED_INK },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  reportTitle: { fontSize: 15, fontWeight: '800', color: INK, marginBottom: 6 },
  aiRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  aiBar: { height: 6, borderRadius: 3, marginTop: 12, overflow: 'hidden' },
  aiBarFill: { height: 6, borderRadius: 3 },
});
