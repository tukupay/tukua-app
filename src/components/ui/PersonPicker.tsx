/**
 * One search-and-pick for people (learners, staff, parents) used everywhere the app searches for a person
 * (owner, 2026-12-05: "search dropdowns everywhere: better UI, each result with an avatar, and the selected item
 * stays as a card with avatar and details plus clear / change").
 *
 * - <PersonAvatar>   photo when there is one (private photos load with the sign-in), else initials on a flat tint.
 * - <PersonCard>     the picked person: avatar, name, details, and a Change / Remove action.
 * - <PersonPicker>   search box (debounced, min 2 letters, stale answers ignored), a results list with avatars,
 *                    loading / empty / error lines (with Retry). Single mode: picking hides the box and shows the
 *                    card with "Change". Multi mode: each pick adds a card; the box stays to add more.
 *
 * The caller gives `search(q)` returning PersonHit[]; nothing here knows any API.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../context/AppThemeContext';
import { SafeRemoteImage } from '../SafeRemoteImage';
import { INK } from '../theme/ThemedPage';
import { rgba } from '../../theme/color';
import { MUTED_INK, friendlyError } from './ModuleKit';

export type PersonHit = {
  id: string;
  name: string;
  /** One short line under the name: admission number · class, role, phone … */
  subtitle?: string | null;
  photoUrl?: string | null;
  /** Anything the caller needs back (admission number, raw row …). */
  data?: unknown;
};

/** Flat tints for initials (stable per name). */
const AVATAR_TINTS = ['#0F6B3E', '#2563EB', '#7C3AED', '#B45309', '#0E7490', '#BE123C', '#4D7C0F', '#9333EA'];

export function initialsOf(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? '' : '';
  return (first + last).toUpperCase();
}

function tintFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_TINTS[h % AVATAR_TINTS.length];
}

export function PersonAvatar({ name, photoUrl, size = 40 }: { name: string; photoUrl?: string | null; size?: number }) {
  const tint = tintFor(name || '?');
  const initials = (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: rgba(tint, 0.14) },
      ]}>
      <Text style={[styles.initials, { color: tint, fontSize: Math.round(size * 0.38) }]}>{initialsOf(name)}</Text>
    </View>
  );
  if (!photoUrl) return initials;
  return (
    <SafeRemoteImage
      uri={photoUrl}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#EEF1EE' }}
      fallback={initials}
      accessibilityLabel={name}
    />
  );
}

export function PersonCard({
  person,
  onClear,
  actionLabel = 'Change',
  actionIcon = 'swap-horizontal',
  disabled = false,
  style,
}: {
  person: PersonHit;
  onClear?: () => void;
  actionLabel?: string;
  actionIcon?: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { palette } = useAppTheme();
  return (
    <View style={[styles.card, { borderColor: rgba(palette.primary, 0.22), backgroundColor: rgba(palette.primary, 0.04) }, style]}>
      <PersonAvatar name={person.name} photoUrl={person.photoUrl} size={44} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.cardName} numberOfLines={1}>
          {person.name}
        </Text>
        {person.subtitle ? (
          <Text style={styles.sub} numberOfLines={2}>
            {person.subtitle}
          </Text>
        ) : null}
      </View>
      {onClear ? (
        <Pressable
          onPress={onClear}
          disabled={disabled}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`${actionLabel} ${person.name}`}
          style={({ pressed }) => [
            styles.cardBtn,
            { borderColor: rgba(palette.primary, 0.2) },
            pressed && { opacity: 0.75 },
            disabled && { opacity: 0.5 },
          ]}>
          <Ionicons name={actionIcon} size={14} color={palette.primary} />
          <Text style={[styles.cardBtnText, { color: palette.primary }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

type CommonProps = {
  search: (q: string) => Promise<PersonHit[]>;
  placeholder?: string;
  /** Shown under the box when nothing is typed yet. */
  helper?: string;
  minChars?: number;
  disabled?: boolean;
  error?: string | null;
  /** Called when the text changes (e.g. to clear a form error). */
  onQueryChange?: (q: string) => void;
  noun?: string;
};

type SingleProps = CommonProps & {
  multiple?: false;
  value: PersonHit | null;
  onChange: (p: PersonHit | null) => void;
};

type MultiProps = CommonProps & {
  multiple: true;
  value: PersonHit[];
  onChange: (list: PersonHit[]) => void;
};

export function PersonPicker(props: SingleProps | MultiProps) {
  const { palette } = useAppTheme();
  const { search, placeholder, helper, minChars = 2, disabled, error, onQueryChange, noun = 'person' } = props;
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<PersonHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const reqId = useRef(0);
  const searchRef = useRef(search);
  searchRef.current = search;

  const selectedList: PersonHit[] = props.multiple ? props.value : props.value ? [props.value] : [];
  const showBox = props.multiple || !props.value;

  const run = useCallback(
    (q: string) => {
      const id = ++reqId.current;
      setBusy(true);
      setSearchError(null);
      searchRef
        .current(q)
        .then((list) => {
          if (id !== reqId.current) return;
          setHits(list);
        })
        .catch((e) => {
          if (id !== reqId.current) return;
          setHits([]);
          setSearchError(friendlyError(e instanceof Error ? e.message : String(e)));
        })
        .finally(() => {
          if (id === reqId.current) setBusy(false);
        });
    },
    [],
  );

  useEffect(() => {
    const q = query.trim();
    if (q.length < minChars) {
      reqId.current++;
      setHits([]);
      setBusy(false);
      setSearchError(null);
      return undefined;
    }
    const t = setTimeout(() => run(q), 300);
    return () => clearTimeout(t);
  }, [query, minChars, run]);

  const pick = (p: PersonHit) => {
    setQuery('');
    setHits([]);
    if (props.multiple) {
      if (!props.value.some((x) => x.id === p.id)) props.onChange([...props.value, p]);
    } else {
      props.onChange(p);
    }
  };

  const remove = (p: PersonHit) => {
    if (props.multiple) props.onChange(props.value.filter((x) => x.id !== p.id));
    else props.onChange(null);
  };

  const q = query.trim();
  const borderColor = error ? '#B42318' : focused ? palette.primary : rgba(palette.primary, 0.18);

  return (
    <View>
      {selectedList.map((p) => (
        <PersonCard
          key={p.id}
          person={p}
          disabled={disabled}
          onClear={() => remove(p)}
          actionLabel={props.multiple ? 'Remove' : 'Change'}
          actionIcon={props.multiple ? 'close' : 'swap-horizontal'}
          style={{ marginBottom: 8 }}
        />
      ))}

      {showBox ? (
        <>
          <View style={[styles.box, { borderColor, borderWidth: focused ? 2 : 1 }, disabled && { opacity: 0.6 }]}>
            <Ionicons name="search" size={18} color={focused ? palette.primary : MUTED_INK} />
            <TextInput
              value={query}
              onChangeText={(t) => {
                setQuery(t);
                onQueryChange?.(t);
              }}
              editable={!disabled}
              placeholder={placeholder ?? (selectedList.length ? `Add another ${noun}…` : `Search ${noun} by name or number`)}
              placeholderTextColor="#8A8F87"
              autoCorrect={false}
              autoCapitalize="none"
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              style={styles.input}
              accessibilityLabel={placeholder ?? `Search ${noun}`}
            />
            {busy ? (
              <ActivityIndicator size="small" color={palette.primary} />
            ) : query ? (
              <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={18} color={MUTED_INK} />
              </Pressable>
            ) : null}
          </View>
          {error ? <Text style={styles.err}>{error}</Text> : null}

          {q.length > 0 && q.length < minChars ? (
            <Text style={styles.hint}>Type at least {minChars} letters.</Text>
          ) : searchError ? (
            <View style={styles.errRow}>
              <Text style={[styles.err, { flex: 1, marginTop: 0 }]}>{searchError}</Text>
              <Pressable onPress={() => run(q)} hitSlop={8} accessibilityRole="button">
                <Text style={[styles.retry, { color: palette.primary }]}>Retry</Text>
              </Pressable>
            </View>
          ) : !busy && q.length >= minChars && hits.length === 0 ? (
            <Text style={styles.hint}>No {noun} matches “{q}”.</Text>
          ) : !q && helper && !selectedList.length ? (
            <Text style={styles.hint}>{helper}</Text>
          ) : null}

          {hits.length > 0 ? (
            <View style={[styles.list, { borderColor: rgba(palette.primary, 0.14) }]}>
              {hits.map((h, i) => {
                const already = selectedList.some((s) => s.id === h.id);
                return (
                  <Pressable
                    key={h.id}
                    disabled={already}
                    onPress={() => pick(h)}
                    accessibilityRole="button"
                    accessibilityLabel={`Pick ${h.name}`}
                    style={({ pressed }) => [
                      styles.row,
                      i > 0 && styles.rowDivider,
                      pressed && { backgroundColor: rgba(palette.primary, 0.06) },
                      already && { opacity: 0.5 },
                    ]}>
                    <PersonAvatar name={h.name} photoUrl={h.photoUrl} size={38} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.rowName} numberOfLines={1}>
                        {h.name}
                      </Text>
                      {h.subtitle ? (
                        <Text style={styles.sub} numberOfLines={1}>
                          {h.subtitle}
                        </Text>
                      ) : null}
                    </View>
                    <Ionicons
                      name={already ? 'checkmark-circle' : props.multiple ? 'add-circle-outline' : 'chevron-forward'}
                      size={20}
                      color={palette.primary}
                    />
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { alignItems: 'center', justifyContent: 'center' },
  initials: { fontWeight: '800' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  cardName: { fontSize: 15, fontWeight: '800', color: INK },
  sub: { marginTop: 2, fontSize: 12, color: MUTED_INK },
  cardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: '#FFFFFF',
  },
  cardBtnText: { fontSize: 12.5, fontWeight: '800' },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingHorizontal: 12,
    minHeight: 50,
  },
  input: { flex: 1, fontSize: 15, color: INK, paddingVertical: 10 },
  hint: { marginTop: 6, fontSize: 12, color: MUTED_INK },
  err: { marginTop: 6, fontSize: 12, color: '#B42318', fontWeight: '600' },
  errRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  retry: { fontSize: 13, fontWeight: '800' },
  list: { marginTop: 8, borderWidth: 1, borderRadius: 14, overflow: 'hidden', backgroundColor: '#FFFFFF' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10, minHeight: 58 },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E6ECE9' },
  rowName: { fontSize: 14.5, fontWeight: '700', color: INK },
});
