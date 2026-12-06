/**
 * Bulk SMS (school office). Same routes and rules as Desk's Bulk SMS page (lib/commsApi.ts):
 * pick recipients → write (counter, optional AI draft) → Preview (count, SMS parts, tokens; sends nothing)
 * → Send with a confirm → result with delivery progress. Send unlocks only for the exact message and
 * recipients that were previewed.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { DashboardStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../context/AppThemeContext';
import { useDeskAuth } from '../../context/DeskAuthContext';
import { holdsAnyRole } from '../../lib/deskRoles';
import { log } from '../../lib/logger';
import { fetchClasses } from '../../lib/teacherPortalApi';
import {
  COMMS_ROLES,
  draftSmsWithAi,
  fetchSmsDispatch,
  fetchSmsTokenBalance,
  previewSms,
  searchSmsPeople,
  sendSms,
  smsParts,
  type SmsDispatchProgress,
  type SmsPreview,
  type SmsRecipientMode,
  type SmsRequest,
  type SmsSendResult,
} from '../../lib/commsApi';
import { INK } from '../../components/theme/ThemedPage';
import { rgba } from '../../theme/color';
import { PersonPicker, type PersonHit } from '../../components/ui/PersonPicker';
import { PrimaryButton } from '../../components/discipline/DisciplineParts';
import {
  ChipRow,
  ModuleScrollPage,
  MUTED_INK,
  SectionLabel,
  SelectField,
  StateCard,
  StatTile,
  SurfaceCard,
  friendlyError,
} from '../../components/ui/ModuleKit';

type Props = NativeStackScreenProps<DashboardStackParamList, 'BulkSms'>;

type Mode = 'all-parents' | 'parents-by-class' | 'all-teachers' | 'all-staff' | 'picked';
const MODES: Array<{ key: Mode; label: string }> = [
  { key: 'all-parents', label: 'All parents' },
  { key: 'parents-by-class', label: 'A class' },
  { key: 'all-teachers', label: 'Teachers' },
  { key: 'all-staff', label: 'All staff' },
  { key: 'picked', label: 'Pick people' },
];

export function BulkSmsScreen({ navigation }: Props) {
  const { palette } = useAppTheme();
  const { activeRoles, persona } = useDeskAuth();
  const allowed = persona === 'school_admin' || persona === 'super_admin' || holdsAnyRole(activeRoles.map(String), COMMS_ROLES);

  const [mode, setMode] = useState<Mode>('all-parents');
  const [classes, setClasses] = useState<Array<{ key: string; label: string }>>([]);
  const [classId, setClassId] = useState<string | null>(null);
  const [picked, setPicked] = useState<PersonHit[]>([]);
  const [message, setMessage] = useState('');
  const [balance, setBalance] = useState<number | null>(null);

  const [aiOpen, setAiOpen] = useState(false);
  const [aiIntent, setAiIntent] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [preview, setPreview] = useState<{ key: string; data: SmsPreview } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [result, setResult] = useState<SmsSendResult | null>(null);
  const [progress, setProgress] = useState<SmsDispatchProgress | null>(null);
  const [progressBusy, setProgressBusy] = useState(false);

  useEffect(() => {
    void fetchSmsTokenBalance().then(setBalance);
  }, []);

  useEffect(() => {
    if (mode !== 'parents-by-class' || classes.length) return;
    fetchClasses(100)
      .then((list) => {
        const opts = list
          .map((c) => ({ key: String(c.id ?? ''), label: String(c.name ?? c.class_name ?? 'Class') }))
          .filter((c) => c.key);
        setClasses(opts);
        setClassId((prev) => prev ?? opts[0]?.key ?? null);
      })
      .catch((e) => log.warn('BulkSms', `classes: ${String(e)}`));
  }, [mode, classes.length]);

  const request = useMemo<SmsRequest | null>(() => {
    const text = message.trim();
    if (!text) return null;
    if (mode === 'picked') {
      const phones = picked.map((p) => String((p.data as { phone?: string } | undefined)?.phone ?? '')).filter(Boolean);
      if (!phones.length) return null;
      return { recipient_mode: 'manual', manual_phones: [...new Set(phones)].join(','), message: text };
    }
    if (mode === 'parents-by-class') {
      if (!classId) return null;
      return { recipient_mode: 'parents-by-class', class_id: classId, message: text };
    }
    return { recipient_mode: mode as SmsRecipientMode, message: text };
  }, [mode, picked, classId, message]);
  const requestKey = request ? JSON.stringify(request) : '';
  const previewFresh = !!preview && preview.key === requestKey;

  const counter = smsParts(message);

  const runPreview = useCallback(async () => {
    if (!request) return;
    setPreviewBusy(true);
    setPreviewError(null);
    setSendError(null);
    try {
      const data = await previewSms(request);
      setPreview({ key: JSON.stringify(request), data });
    } catch (e) {
      setPreviewError(friendlyError(e instanceof Error ? e.message : String(e)));
    } finally {
      setPreviewBusy(false);
    }
  }, [request]);

  const runAi = async () => {
    const intent = aiIntent.trim();
    if (!intent || aiBusy) return;
    setAiBusy(true);
    setAiError(null);
    try {
      const d = await draftSmsWithAi(intent, mode === 'parents-by-class' ? classId ?? undefined : undefined);
      if (!d.message.trim()) throw new Error('The AI gave an empty draft. Try again with more detail.');
      setMessage(d.message);
      setAiOpen(false);
      void fetchSmsTokenBalance().then(setBalance);
    } catch (e) {
      setAiError(friendlyError(e instanceof Error ? e.message : String(e)));
    } finally {
      setAiBusy(false);
    }
  };

  const doSend = async () => {
    if (!request || !previewFresh || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const r = await sendSms(request);
      setResult(r);
      setProgress(null);
      void fetchSmsTokenBalance().then(setBalance);
    } catch (e) {
      setSendError(friendlyError(e instanceof Error ? e.message : String(e)));
    } finally {
      setSending(false);
    }
  };

  const confirmSend = () => {
    if (!preview || !previewFresh) return;
    const n = preview.data.recipient_count;
    Alert.alert(
      'Send this SMS?',
      `${n} recipient${n === 1 ? '' : 's'} · ${preview.data.segments} SMS each · about ${preview.data.token_estimate} tokens. This can’t be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Send', onPress: () => void doSend() },
      ],
    );
  };

  const checkProgress = async () => {
    if (!result?.dispatch_id) return;
    setProgressBusy(true);
    try {
      setProgress(await fetchSmsDispatch(result.dispatch_id));
    } catch (e) {
      log.warn('BulkSms', `dispatch: ${String(e)}`);
    } finally {
      setProgressBusy(false);
    }
  };

  const startOver = () => {
    setResult(null);
    setProgress(null);
    setPreview(null);
    setMessage('');
    setPicked([]);
  };

  if (!allowed) {
    return (
      <ModuleScrollPage title="Bulk SMS" onBack={() => navigation.goBack()}>
        <StateCard icon="lock-closed-outline" title="Not for your role" body="Bulk SMS is for the school office. Ask the school admin if you need to send messages." />
      </ModuleScrollPage>
    );
  }

  if (result) {
    return (
      <ModuleScrollPage title="Bulk SMS" description="Your message is on its way." onBack={() => navigation.goBack()}>
        <SurfaceCard>
          <View style={styles.row}>
            <Ionicons name="checkmark-circle" size={26} color="#067647" />
            <Text style={styles.title}>Sending started</Text>
          </View>
          <View style={styles.stats}>
            <StatTile label="Recipients" value={String(result.total)} style={styles.stat} />
            <StatTile label="Tokens used" value={String(result.tokens_used)} style={styles.stat} />
          </View>
          {progress ? (
            <Text style={styles.body}>
              {progress.delivered} of {progress.total} sent · {progress.pending} waiting · status {progress.status}
            </Text>
          ) : null}
          {result.phone_errors.length ? (
            <Text style={styles.warn}>{result.phone_errors.length} number(s) skipped (not valid phones).</Text>
          ) : null}
        </SurfaceCard>
        {result.dispatch_id ? (
          <PrimaryButton label="Check delivery" icon="refresh" tone="outline" busy={progressBusy} onPress={() => void checkProgress()} />
        ) : null}
        <View style={{ height: 10 }} />
        <PrimaryButton label="New message" icon="create-outline" tone="accent" size="lg" onPress={startOver} />
      </ModuleScrollPage>
    );
  }

  return (
    <ModuleScrollPage
      title="Bulk SMS"
      description={balance != null ? `Your tokens: ${balance.toLocaleString()}` : 'Text parents and staff. You pay in tokens.'}
      onBack={() => navigation.goBack()}>
      <SectionLabel>Who gets it</SectionLabel>
      <ChipRow options={MODES} value={mode} onChange={setMode} />
      {mode === 'parents-by-class' ? (
        <SelectField label="Class" value={classId} options={classes} onChange={setClassId} placeholder={classes.length ? 'Choose a class' : 'Loading classes…'} />
      ) : null}
      {mode === 'picked' ? (
        <PersonPicker
          multiple
          noun="person"
          value={picked}
          onChange={setPicked}
          search={searchSmsPeople}
          helper="Type a parent’s or staff member’s name or phone. Only people with a phone show."
        />
      ) : null}

      <SectionLabel
        right={
          <Pressable onPress={() => setAiOpen((v) => !v)} accessibilityRole="button" hitSlop={8}>
            <Text style={[styles.link, { color: palette.primary }]}>{aiOpen ? 'Close AI' : 'Write with AI'}</Text>
          </Pressable>
        }>
        Message
      </SectionLabel>
      {aiOpen ? (
        <SurfaceCard style={{ backgroundColor: rgba(palette.primary, 0.05) }}>
          <Text style={styles.body}>Say what the message is about. The AI drafts it (uses a few tokens).</Text>
          <TextInput
            value={aiIntent}
            onChangeText={setAiIntent}
            placeholder="e.g. Remind parents school opens Monday 8am"
            placeholderTextColor="#9AA09A"
            style={[styles.input, { marginTop: 8 }]}
            multiline
          />
          {aiError ? <Text style={styles.warn}>{aiError}</Text> : null}
          <View style={{ height: 8 }} />
          <PrimaryButton label="Draft message" icon="sparkles-outline" busy={aiBusy} busyLabel="Drafting…" disabled={!aiIntent.trim()} onPress={() => void runAi()} />
        </SurfaceCard>
      ) : null}
      <TextInput
        value={message}
        onChangeText={setMessage}
        placeholder="Dear parent, …"
        placeholderTextColor="#9AA09A"
        style={[styles.input, styles.area]}
        multiline
        maxLength={1000}
        textAlignVertical="top"
      />
      <Text style={styles.counter}>
        {counter.chars} characters · {counter.parts} SMS{counter.parts > 1 ? ` (${counter.perPart} per part)` : ''}
        {counter.unicode ? ' · special characters make parts shorter' : ''}
      </Text>

      <PrimaryButton
        label={previewFresh ? 'Preview again' : 'Preview'}
        icon="eye-outline"
        tone="outline"
        busy={previewBusy}
        busyLabel="Checking recipients…"
        disabled={!request}
        onPress={() => void runPreview()}
      />
      {previewError ? <Text style={styles.warn}>{previewError}</Text> : null}

      {preview ? (
        <SurfaceCard style={{ marginTop: 12, opacity: previewFresh ? 1 : 0.55 }}>
          {!previewFresh ? <Text style={styles.warn}>You changed something. Preview again before sending.</Text> : null}
          <View style={styles.stats}>
            <StatTile label="Recipients" value={String(preview.data.recipient_count)} style={styles.stat} />
            <StatTile label="SMS each" value={String(preview.data.segments)} style={styles.stat} />
            <StatTile label="Tokens" value={String(preview.data.token_estimate)} style={styles.stat} />
          </View>
          {balance != null && preview.data.token_estimate > balance ? (
            <Text style={styles.warn}>You have {balance} tokens; this needs about {preview.data.token_estimate}. Add tokens in Profile → Tokens.</Text>
          ) : null}
          {preview.data.phone_errors.length ? (
            <Text style={styles.warn}>{preview.data.phone_errors.length} number(s) will be skipped (not valid phones).</Text>
          ) : null}
          {preview.data.demo_recipients ? (
            <Text style={styles.body}>{preview.data.demo_recipients} demo recipient(s) go to your own phone instead.</Text>
          ) : null}
          <Text style={[styles.label, { marginTop: 10 }]}>First message as sent</Text>
          <Text style={styles.sample}>{preview.data.sample_merged_message}</Text>
          {preview.data.sample.length ? (
            <Text style={[styles.body, { marginTop: 8 }]} numberOfLines={3}>
              To: {preview.data.sample.slice(0, 4).map((r) => r.name || r.address).join(', ')}
              {preview.data.recipient_count > 4 ? ` and ${preview.data.recipient_count - 4} more` : ''}
            </Text>
          ) : null}
        </SurfaceCard>
      ) : null}

      {sendError ? <Text style={styles.warn}>{sendError}</Text> : null}
      <View style={{ height: 12 }} />
      <PrimaryButton
        label={previewFresh ? `Send to ${preview!.data.recipient_count}` : 'Send'}
        icon="send"
        tone="accent"
        size="lg"
        busy={sending}
        busyLabel="Sending…"
        disabled={!previewFresh || !preview || preview.data.recipient_count < 1}
        onPress={confirmSend}
      />
      {!previewFresh ? <Text style={styles.counter}>Preview first: you see who gets it and the cost before sending.</Text> : null}
      {sending ? <ActivityIndicator style={{ marginTop: 8 }} color={palette.primary} /> : null}
    </ModuleScrollPage>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  title: { fontSize: 17, fontWeight: '800', color: INK },
  body: { fontSize: 14, lineHeight: 20, color: MUTED_INK },
  label: { fontSize: 12, fontWeight: '700', color: MUTED_INK, textTransform: 'uppercase' },
  sample: { fontSize: 15, lineHeight: 21, color: INK, marginTop: 4 },
  warn: { fontSize: 13, lineHeight: 18, color: '#B42318', marginTop: 6 },
  link: { fontSize: 14, fontWeight: '700' },
  input: {
    borderWidth: 1,
    borderColor: '#D9DDD6',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: INK,
    backgroundColor: '#FFFFFF',
  },
  area: { minHeight: 130 },
  counter: { fontSize: 12, color: MUTED_INK, marginTop: 6, marginBottom: 12 },
  stats: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  stat: { flex: 1 },
});
