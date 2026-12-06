/**
 * Profile → Security → Connected AI assistants: Tukua's copy of TukuPay's "Apps with access" (owner, 6 Dec 2026).
 *  - Every AI assistant (Claude, ChatGPT…) signed in to the person's Tukua, the school and role it works as, when it
 *    was last used, and what it may do (each permission in words). A permission can be switched off (it never gains
 *    one here: that needs the approval page again); Remove disconnects it; Remove all disconnects every one.
 *  - Connect an AI assistant: Tukua's MCP address to copy into the assistant's connector settings.
 *  - School admins: the school's "AI assistants" switch (Admin → Settings on Desk); off ends every session at once.
 * API: src/lib/aiAssistantsApi.ts.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../theme/yana';
import { floatingHeaderInset, moduleScrollBottomPad } from '../../constants/layout';
import { useDialog } from '../../context/DialogContext';
import { useDeskAuth } from '../../context/DeskAuthContext';
import {
  getSchoolAssistantsSwitch,
  limitAssistant,
  listMyAssistants,
  removeAllAssistants,
  removeAssistant,
  setSchoolAssistantsSwitch,
  type ConnectedAssistant,
  type SchoolAssistantsSwitch,
} from '../../lib/aiAssistantsApi';

const GROUP_WORDS: Record<string, string> = { read: 'Read', change: 'Change', send: 'Send', money: 'Money' };
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' }) : 'never');
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function ConnectedAssistantsScreen() {
  const insets = useSafeAreaInsets();
  const { showDialog } = useDialog();
  const { selectedSchoolId } = useDeskAuth();
  const [items, setItems] = useState<ConnectedAssistant[]>([]);
  const [mcpUrl, setMcpUrl] = useState<string | null>(null);
  const [school, setSchool] = useState<SchoolAssistantsSwitch | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const mine = await listMyAssistants();
      setItems(mine.items);
      setMcpUrl(mine.mcp_url);
    } catch (e) {
      showDialog({ title: 'Could not load', message: errText(e), variant: 'warning' });
    }
    // Only a school admin gets an answer here; anyone else is refused and sees no switch.
    if (selectedSchoolId) {
      try {
        setSchool(await getSchoolAssistantsSwitch(selectedSchoolId));
      } catch {
        setSchool(null);
      }
    }
    setLoading(false);
  }, [selectedSchoolId, showDialog]);

  useEffect(() => {
    void load();
  }, [load]);

  const active = items.filter((a) => a.status === 'active');
  const past = items.filter((a) => a.status !== 'active');

  const run = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await work();
      await load();
    } catch (e) {
      showDialog({ title: 'That did not go through', message: errText(e), variant: 'warning' });
    } finally {
      setBusy(null);
    }
  };

  const dropPermission = (a: ConnectedAssistant, scope: string, title: string) => {
    const keep = a.scopes.filter((s) => s !== scope);
    if (!keep.length) {
      showDialog({ title: 'Keep at least one', message: 'To take every permission away, remove the assistant.', variant: 'info' });
      return;
    }
    showDialog({
      title: `Turn off "${title}"?`,
      message: `${a.assistant.label} will no longer be able to do this. To give it back later, connect the assistant again.`,
      buttons: [
        { text: 'Keep it', style: 'cancel' },
        { text: 'Turn off', style: 'destructive', onPress: () => void run(`${a.id}:${scope}`, () => limitAssistant(a.id, keep)) },
      ],
    });
  };

  const remove = (a: ConnectedAssistant) =>
    showDialog({
      title: `Remove ${a.assistant.label}?`,
      message: `${a.assistant.label} can no longer reach your Tukua.`,
      variant: 'danger',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => void run(a.id, () => removeAssistant(a.id)) },
      ],
    });

  const removeAll = () =>
    showDialog({
      title: 'Remove every assistant?',
      message: 'Every AI assistant connected to your Tukua is disconnected now.',
      variant: 'danger',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove all', style: 'destructive', onPress: () => void run('all', () => removeAllAssistants()) },
      ],
    });

  const toggleSchool = (on: boolean) => {
    if (!school || !selectedSchoolId) return;
    showDialog({
      title: on ? 'Turn AI assistants on?' : 'Turn AI assistants off?',
      message: on ? school.terms : `Every assistant connected at ${school.school.name} is disconnected now.`,
      variant: on ? 'info' : 'danger',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        {
          text: on ? 'Accept and turn on' : 'Turn off',
          style: on ? 'default' : 'destructive',
          onPress: () => void run('school', () => setSchoolAssistantsSwitch(selectedSchoolId, on)),
        },
      ],
    });
  };

  const copy = async () => {
    if (!mcpUrl) return;
    await Clipboard.setStringAsync(mcpUrl);
    showDialog({ title: 'Address copied', message: 'Paste it as a custom connector in Claude, ChatGPT or another assistant, then sign in to Tukua there.', variant: 'success' });
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingTop: floatingHeaderInset(insets.top) + 8, paddingBottom: moduleScrollBottomPad(insets.bottom), paddingHorizontal: 16 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} />}
    >
      <Text style={styles.title}>Connected AI assistants</Text>
      <Text style={styles.sub}>
        Assistants work only as you, with what your role sees. They never see your password, and changes are shown to you
        first.
      </Text>

      {loading ? <ActivityIndicator color={Colors.primary} style={{ marginTop: 24 }} /> : null}

      {!loading && active.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.body}>No AI assistant is connected to your Tukua.</Text>
        </View>
      ) : null}

      {active.map((a) => (
        <View key={a.id} style={styles.card}>
          <View style={styles.row}>
            <Ionicons name="sparkles-outline" size={22} color={Colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{a.assistant.label}</Text>
              <Text style={styles.meta}>
                {a.school_name || 'School'} · as {a.role}
              </Text>
              <Text style={styles.meta}>
                Last used {when(a.last_used_at)} · {a.uses} call(s)
              </Text>
            </View>
          </View>
          <Text style={styles.label}>What it may do</Text>
          {a.permissions.map((p) => (
            <View key={p.scope} style={styles.permission}>
              <View style={{ flex: 1 }}>
                <Text style={styles.permTitle}>
                  {p.title} <Text style={styles.group}>· {GROUP_WORDS[p.group] ?? p.group}</Text>
                </Text>
                <Text style={styles.meta}>{p.words}</Text>
              </View>
              <Switch
                value
                disabled={busy !== null || a.permissions.length <= 1}
                onValueChange={(v) => {
                  if (!v) dropPermission(a, p.scope, p.title);
                }}
                trackColor={{ true: Colors.primary, false: Colors.border }}
              />
            </View>
          ))}
          <Pressable style={[styles.button, styles.buttonOutlineDanger]} disabled={busy !== null} onPress={() => remove(a)}>
            <Text style={[styles.buttonText, { color: Colors.destructive }]}>{busy === a.id ? 'Removing…' : 'Remove'}</Text>
          </Pressable>
        </View>
      ))}

      {active.length > 1 ? (
        <Pressable style={[styles.button, styles.buttonDanger]} disabled={busy !== null} onPress={removeAll}>
          <Text style={styles.buttonText}>{busy === 'all' ? 'Removing…' : 'Remove all'}</Text>
        </Pressable>
      ) : null}

      {mcpUrl ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Connect an AI assistant</Text>
          <Text style={styles.body}>In Claude or ChatGPT, add a custom connector with this address, then sign in to Tukua and pick what it may do.</Text>
          <Pressable style={styles.copyRow} onPress={() => void copy()}>
            <Text style={styles.mono} numberOfLines={1}>
              {mcpUrl}
            </Text>
            <Ionicons name="copy-outline" size={18} color={Colors.primary} />
          </Pressable>
        </View>
      ) : null}

      {school ? (
        <View style={styles.card}>
          <View style={styles.permission}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>AI assistants at {school.school.name}</Text>
              <Text style={styles.meta}>
                {school.mcp.enabled ? `On · ${school.active_sessions} connected` : 'Off: nobody at the school can connect an assistant'}
              </Text>
            </View>
            <Switch
              value={school.mcp.enabled}
              disabled={busy !== null}
              onValueChange={toggleSchool}
              trackColor={{ true: Colors.primary, false: Colors.border }}
            />
          </View>
        </View>
      ) : null}

      {past.length ? (
        <>
          <Text style={[styles.label, { marginTop: 16 }]}>Ended (last 30 days)</Text>
          {past.map((a) => (
            <View key={a.id} style={styles.card}>
              <Text style={styles.permTitle}>{a.assistant.label}</Text>
              <Text style={styles.meta}>
                {a.school_name || 'School'} · {a.status === 'expired' ? 'expired' : 'removed'} · connected {when(a.created_at)}
              </Text>
            </View>
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  title: { fontSize: 22, fontWeight: '700', color: Colors.foreground },
  sub: { fontSize: 14, color: Colors.mutedForeground, marginTop: 4, marginBottom: 8, lineHeight: 20 },
  card: { backgroundColor: Colors.white, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, padding: 14, marginTop: 10, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTitle: { fontSize: 16, fontWeight: '600', color: Colors.foreground },
  label: { fontSize: 13, fontWeight: '600', color: Colors.mutedForeground },
  body: { fontSize: 14, color: Colors.foreground, lineHeight: 20 },
  meta: { fontSize: 12, color: Colors.mutedForeground, lineHeight: 17 },
  permission: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  permTitle: { fontSize: 14, fontWeight: '600', color: Colors.foreground },
  group: { fontSize: 12, fontWeight: '400', color: Colors.mutedForeground },
  copyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: Colors.border, borderRadius: 10, padding: 10 },
  mono: { flex: 1, fontSize: 13, color: Colors.foreground, fontFamily: 'monospace' },
  button: { borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 10 },
  buttonDanger: { backgroundColor: Colors.destructive },
  buttonOutlineDanger: { borderWidth: 1, borderColor: Colors.destructive, marginTop: 4 },
  buttonText: { color: Colors.white, fontWeight: '600', fontSize: 15 },
});
