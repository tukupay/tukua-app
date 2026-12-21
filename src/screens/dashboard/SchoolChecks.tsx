import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { deskFetch } from '../../lib/deskApi';

const titles: Record<string, string> = {
  procurement: 'Procurement',
  hr: 'HRM & payroll',
  readiness: 'Payment setup',
  exams: 'Exam completion',
  support: 'Learner follow-up',
  workload: 'Workload',
  cover: 'Lesson cover',
  data: 'Learner records',
  tasks: 'My day',
};
type Result = {
  items: number;
  attention: number;
  notes: Array<{ title: string; detail: string; action: string; priority: boolean }>;
  choices?: Array<{ name: string; id: string }>;
};
export function SchoolChecks({ mode }: { mode: 'teacher' | 'school_admin' | 'finance' }) {
  const [topics, setTopics] = useState<string[]>([]);
  const [topic, setTopic] = useState('');
  const [result, setResult] = useState<Result>();
  const [limit, more] = useState(10);
  const [failed, fail] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    let live = true;
    deskFetch<{ topics: string[] }>('/school-operations')
      .then((r) => {
        if (live)
          setTopics(
            r.topics.filter((t) =>
              (mode === 'finance'
                ? ['procurement', 'hr', 'readiness']
                : mode === 'teacher'
                  ? ['tasks']
                  : ['exams', 'support', 'workload', 'cover', 'data']
              ).includes(t),
            ),
          );
      })
      .catch(() => {});
    return () => {
      live = false;
      seq.current++;
    };
  }, [mode]);
  async function load(k: string, exam = '') {
    const n = ++seq.current;
    setTopic(k);
    setResult(undefined);
    fail(false);
    more(10);
    if (!k) return;
    try {
      const data = await deskFetch<Result>(
        '/school-operations/' + k + (exam ? '?exam=' + encodeURIComponent(exam) : ''),
      );
      if (n === seq.current) setResult(data);
    } catch {
      if (n === seq.current) fail(true);
    }
  }
  if (!topics.length) return null;
  return (
    <View style={s.box}>
      <View style={s.wrap}>
        {topics.map((k) => (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: topic === k }}
            key={k}
            style={[s.tile, topic === k && s.active]}
            onPress={() => void load(topic === k ? '' : k)}
          >
            <Text style={[s.title, topic === k && s.white]}>{titles[k]}</Text>
          </Pressable>
        ))}
      </View>
      {topic ? (
        failed ? (
          <Pressable onPress={() => void load(topic)}>
            <Text style={s.title}>Check unavailable · Try again</Text>
          </Pressable>
        ) : !result ? (
          <ActivityIndicator />
        ) : (
          <View>
            {result.choices?.length ? (
              <View style={s.wrap}>
                {result.choices.map((e) => (
                  <Pressable key={e.id} onPress={() => void load(topic, e.id)} style={s.tile}>
                    <Text style={s.title}>{e.name}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <Text style={s.title}>
              {result.attention} to review · {result.items} checks
            </Text>
            <Text style={s.muted}>Review suggestions in Desk before taking action.</Text>
            {result.notes.slice(0, limit).map((r, i) => (
              <View key={i} style={s.row}>
                <Text style={s.title}>{r.title}</Text>
                <Text style={s.muted}>{r.detail}</Text>
                <Text style={{ color: r.priority ? '#944519' : '#14634d' }}>{r.action}</Text>
              </View>
            ))}
            {limit < result.items ? (
              <Pressable style={s.tile} onPress={() => more(limit + 10)}>
                <Text style={s.title}>Show more</Text>
              </Pressable>
            ) : null}
          </View>
        )
      ) : null}
    </View>
  );
}
const s = StyleSheet.create({
  box: { backgroundColor: '#fff', padding: 14, borderRadius: 18, gap: 10, marginVertical: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
  tile: {
    backgroundColor: '#edf6f0',
    borderRadius: 12,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  active: { backgroundColor: '#10634e' },
  white: { color: '#fff' },
  title: { fontWeight: '700', color: '#123d32', fontSize: 14 },
  muted: { color: '#526962', marginVertical: 4 },
  row: { paddingVertical: 10, borderTopColor: '#dfebe7', borderTopWidth: 1 },
});
