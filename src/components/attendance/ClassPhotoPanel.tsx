/**
 * Register from photos (owner, 20 Dec 2026). The teacher photographs the class and the learners recognised are
 * ticked present on the register above, still unsaved, for the teacher to check. A face that is not known shows
 * here: pick the learner once and the next photo knows them. A photo never marks anybody absent.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../context/AppThemeContext';
import { INK } from '../theme/ThemedPage';
import { BrandButton } from '../ui/BrandButton';
import { friendlyError, MUTED_INK, SelectField, SurfaceCard } from '../ui/ModuleKit';
import { log } from '../../lib/logger';
import {
  fetchClassPhotoStatus,
  readClassPhoto,
  saveClassFace,
  shrinkPhoto,
  switchClassPhoto,
  type ClassPhotoStatus,
} from '../../lib/classPhotoApi';

type Learner = { student_id: string; name: string; admission_number: string | null };
type ToName = { key: string; image: string; suggested: string[] };

const MAX_PHOTOS = 6;

export function ClassPhotoPanel({
  classId,
  learners,
  isMarked,
  onPresent,
  disabled,
}: {
  classId: string;
  learners: Learner[];
  isMarked: (studentId: string) => boolean;
  /** Tick these learners present (the register keeps any mark already made). */
  onPresent: (studentIds: string[]) => void;
  disabled?: boolean;
}) {
  const { palette } = useAppTheme();
  const [status, setStatus] = useState<ClassPhotoStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [toName, setToName] = useState<ToName[]>([]);
  const [withFace, setWithFace] = useState<Set<string>>(new Set());
  const seen = useRef(new Set<string>());
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    fetchClassPhotoStatus()
      .then((s) => alive.current && setStatus(s))
      .catch((e) => log.warn('ClassPhoto', String(e)));
    return () => {
      alive.current = false;
    };
  }, []);

  const nameOf = useMemo(() => new Map(learners.map((l) => [l.student_id, l.name])), [learners]);

  const switchOn = async () => {
    setBusy('Switching on…');
    setNote(null);
    try {
      await switchClassPhoto(true);
      setStatus((s) => (s ? { ...s, on: true } : s));
    } catch (e) {
      setNote({ ok: false, text: friendlyError(e instanceof Error ? e.message : String(e)) });
    } finally {
      setBusy(null);
    }
  };

  const read = useCallback(
    async (assets: ImagePicker.ImagePickerAsset[]) => {
      let small = 0;
      let others = 0;
      let read = 0;
      let failed: string | null = null;
      for (const [i, asset] of assets.entries()) {
        setBusy(assets.length > 1 ? `Reading photo ${i + 1} of ${assets.length}…` : 'Reading the photo…');
        try {
          const r = await readClassPhoto(classId, await shrinkPhoto(asset));
          if (!alive.current) return;
          read += 1;
          small += r.too_small;
          others += r.faces.filter((f) => f.status === 'other_class').length;
          r.present.forEach((id) => seen.current.add(id));
          onPresent(r.present);
          setWithFace((w) => new Set([...w, ...r.with_face]));
          const stamp = `${Date.now()}-${i}`;
          setToName((list) => [
            ...list.filter((t) => !t.suggested.length || t.suggested.some((id) => !seen.current.has(id))),
            ...r.faces
              .map((f, n) => ({ key: `${stamp}-${n}`, image: f.image_base64 ?? '', suggested: f.student_ids ?? [] }))
              // Someone already recognised in another photo needs no question.
              .filter((f) => f.image && (!f.suggested.length || f.suggested.some((id) => !seen.current.has(id)))),
          ]);
        } catch (e) {
          failed = friendlyError(e instanceof Error ? e.message : String(e));
          log.warn('ClassPhoto', String(e));
        }
      }
      if (!alive.current) return;
      const parts = read
        ? [
            `${seen.current.size} learner${seen.current.size === 1 ? '' : 's'} recognised and ticked present.`,
            others ? `${others} from another class left out.` : '',
            small ? `${small} face${small === 1 ? ' was' : 's were'} too far away: move closer and take another.` : '',
          ]
        : [];
      setNote({ ok: !failed, text: [...parts, failed ?? ''].filter(Boolean).join(' ') });
    },
    [classId, onPresent],
  );

  const pick = async (camera: boolean) => {
    setNote(null);
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        setNote({ ok: false, text: 'Allow the camera for Tukua in your phone settings, or choose photos from the gallery.' });
        return;
      }
      const res = camera
        ? await ImagePicker.launchCameraAsync({ quality: 1 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsMultipleSelection: true, selectionLimit: MAX_PHOTOS });
      if (res.canceled || !res.assets?.length) return;
      await read(res.assets.slice(0, MAX_PHOTOS));
    } catch (e) {
      setNote({ ok: false, text: friendlyError(e instanceof Error ? e.message : String(e)) });
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const drop = (key: string) => setToName((list) => list.filter((t) => t.key !== key));

  /** The teacher said who it is: ticked present, and the face kept when the learner has none yet. */
  const name = async (face: ToName, studentId: string) => {
    drop(face.key);
    seen.current.add(studentId);
    onPresent([studentId]);
    const who = nameOf.get(studentId) ?? 'The learner';
    if (withFace.has(studentId)) {
      setNote({ ok: true, text: `${who} ticked present.` });
      return;
    }
    setWithFace((w) => new Set(w).add(studentId));
    try {
      await saveClassFace(classId, studentId, face.image);
      if (alive.current) setNote({ ok: true, text: `${who} ticked present. The next photo will know this face.` });
    } catch (e) {
      log.warn('ClassPhoto', `face: ${String(e)}`);
      if (!alive.current) return;
      setWithFace((w) => {
        const next = new Set(w);
        next.delete(studentId);
        return next;
      });
      setNote({ ok: false, text: `${who} is ticked present, but this face is not clear enough to keep. Take a closer photo of them another time.` });
    }
  };

  if (!status || !status.ready) return null;

  if (!status.on) {
    return (
      <SurfaceCard>
        <Text style={styles.title}>Register from a photo</Text>
        <Text style={styles.body}>
          {status.may_switch
            ? 'Teachers photograph the class and learners are ticked present by their faces. Faces are kept for your school only, class photos are not kept. Switch it on once parents have agreed to this.'
            : 'It is switched off. The school office can switch it on here once parents have agreed.'}
        </Text>
        {status.may_switch ? (
          <BrandButton label="Parents have agreed, switch on" icon="checkmark" onPress={() => void switchOn()} busy={!!busy} style={styles.gap} />
        ) : null}
        {note ? <Text style={[styles.note, !note.ok && styles.bad]}>{note.text}</Text> : null}
      </SurfaceCard>
    );
  }

  const free = learners.filter((l) => !seen.current.has(l.student_id));
  const options = [...free.filter((l) => !isMarked(l.student_id)), ...free.filter((l) => isMarked(l.student_id))].map((l) => ({
    key: l.student_id,
    label: l.name,
    hint: l.admission_number ? `Adm ${l.admission_number}` : null,
  }));

  return (
    <SurfaceCard>
      <View style={styles.buttons}>
        <BrandButton
          label="Take photo"
          icon="camera-outline"
          onPress={() => void pick(true)}
          disabled={disabled}
          busy={!!busy}
          busyLabel={busy ?? undefined}
          style={{ flex: 1 }}
          accessibilityLabel="Take a photo of the class"
        />
        <Pressable
          onPress={() => void pick(false)}
          disabled={disabled || !!busy}
          accessibilityRole="button"
          accessibilityLabel="Choose class photos from the gallery"
          style={[styles.gallery, { borderColor: palette.primary }, (disabled || !!busy) && { opacity: 0.5 }]}>
          <Ionicons name="images-outline" size={20} color={palette.primary} />
        </Pressable>
      </View>
      <Text style={[styles.note, note && !note.ok && styles.bad]}>
        {note?.text ?? 'Faces forward, a few rows at a time. Check the ticks, then save.'}
      </Text>
      {toName.length ? <Text style={[styles.title, styles.gap]}>Who is this?</Text> : null}
      {toName.map((f) => {
        const guess = f.suggested.find((id) => !seen.current.has(id) && nameOf.has(id));
        return (
          <View key={f.key} style={styles.face}>
            <Image source={{ uri: `data:image/jpeg;base64,${f.image}` }} style={styles.faceImage} />
            <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
              {guess ? (
                <BrandButton label={`${nameOf.get(guess)}?`} icon="checkmark" onPress={() => void name(f, guess)} disabled={disabled} />
              ) : null}
              <View style={{ flexDirection: 'row' }}>
                <SelectField
                  label={guess ? 'Somebody else' : 'Learner'}
                  title="Who is this?"
                  value={null}
                  options={options}
                  onChange={(id) => void name(f, id)}
                  disabled={disabled}
                />
              </View>
            </View>
            <Pressable onPress={() => drop(f.key)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Skip this face">
              <Ionicons name="close" size={20} color={MUTED_INK} />
            </Pressable>
          </View>
        );
      })}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 14.5, fontWeight: '800', color: INK },
  body: { marginTop: 4, fontSize: 13, lineHeight: 19, color: MUTED_INK },
  gap: { marginTop: 12 },
  buttons: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  gallery: { width: 50, borderWidth: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  note: { marginTop: 8, fontSize: 12.5, lineHeight: 18, color: MUTED_INK },
  bad: { color: '#B42318', fontWeight: '700' },
  face: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  faceImage: { width: 72, height: 88, borderRadius: 12, backgroundColor: '#E6ECE9' },
});
