import React, { useState, useRef, useEffect } from 'react';
import { requireOptionalNativeModule } from 'expo';
import * as Picker from 'expo-image-picker';
import { Text, View, Pressable, StyleSheet } from 'react-native';
import { documentDraft } from '../../lib/documentDraft';
const reader = requireOptionalNativeModule<{ read: (uri: string) => Promise<string> }>('TukuaDocumentReader');
type Props = { uri: string; apply?: never } | { apply: (d: Record<string, string>) => void; uri?: never };
export function DocumentReader({ uri, apply }: Props) {
  const [status, set] = useState('');
  const [busy, start] = useState(false);
  const [draft, fill] = useState<Record<string, string>>({});
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  if (!reader) return null;
  async function read(camera = false) {
    const current = ++generation.current;
    start(true);
    set('');
    fill({});
    try {
      let source = uri;
      if (!source) {
        if (camera && !(await Picker.requestCameraPermissionsAsync()).granted) {
          set('Enable camera access or select a photo.');
          return;
        }
        const opts: Picker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.9 };
        const result = camera ? await Picker.launchCameraAsync(opts) : await Picker.launchImageLibraryAsync(opts);
        if (result.canceled) return;
        source = result.assets[0].uri;
      }
      const text = await reader!.read(source);
      if (current !== generation.current) return;
      const values = Object.fromEntries(
        Object.entries(documentDraft(text, uri ? 'bank' : 'admission')).filter(([, v]) => !!v),
      );
      fill(values);
      set(
        Object.keys(values).length
          ? uri
            ? 'Check these details against your slip. The bursar verifies the original.'
            : 'Check the details before filling empty fields.'
          : 'No clear labelled fields found. Try another photo or proceed manually.',
      );
    } catch {
      if (current === generation.current) set('Could not read the photo. You can continue manually.');
    } finally {
      if (current === generation.current) start(false);
    }
  }
  return (
    <View style={s.box}>
      <Text style={s.bold}>{uri ? 'Check slip on this phone' : 'Read admission form on this phone'}</Text>
      <View style={s.row}>
        {!uri && (
          <Pressable disabled={busy} onPress={() => void read(true)} style={s.button}>
            <Text style={s.bold}>Take photo</Text>
          </Pressable>
        )}
        <Pressable disabled={busy} onPress={() => void read()} style={s.button}>
          <Text style={s.bold}>{busy ? 'Reading…' : uri ? 'Read slip' : 'Choose photo'}</Text>
        </Pressable>
      </View>
      {!!status && <Text style={s.body}>{status}</Text>}
      {Object.entries(draft).map(([k, v]) => (
        <Text style={s.body} key={k}>
          {
            (
              {
                amount: 'Amount (KES)',
                reference: 'Reference',
                fullName: 'Name',
                studentNumber: 'Admission number',
              } as Record<string, string>
            )[k]
          }{' '}
          · {v}
        </Text>
      ))}
      {apply && Object.keys(draft).length > 0 && (
        <Pressable
          style={s.button}
          onPress={() => {
            apply(draft);
            fill({});
            set('Check the form before saving.');
          }}
        >
          <Text style={s.bold}>Fill empty fields</Text>
        </Pressable>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  box: { padding: 12, borderRadius: 12, backgroundColor: '#eff8f4', gap: 8, marginVertical: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { padding: 12, minHeight: 44, borderRadius: 10, backgroundColor: 'white' },
  bold: { color: '#115344', fontWeight: '700' },
  body: { color: '#294c43' },
});
