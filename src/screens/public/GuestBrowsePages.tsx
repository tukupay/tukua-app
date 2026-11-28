/**
 * Signed-out pages a visitor can browse with no account (owner, 2026-11-29: public tabs like TukuPay):
 * - Explore: free courses (the Tukua AI course first), the video library, and what Tukua does for parents, with a
 *   clear Create account / Sign in path;
 * - Schools: the school directory with search (a school's site opens in the browser; online-fee schools link to
 *   Pay fees).
 * Same look as the other front-door pages: flat green wave, the maths pattern, Poppins/Inter, no gradients.
 * Nothing here sends a token; links open public pages only.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TopWave, TukuaPatternLayer, topWaveHeight } from '../../components/auth/TopWave';
import { AuthButton } from '../../components/auth/AuthButton';
import { useAuthScale } from '../../components/auth/useAuthScale';
import { useDialog } from '../../context/DialogContext';
import { Colors } from '../../theme/yana';
import { getWebBaseUrl } from '../../lib/localHost';
import {
  fetchFeaturedCourses,
  fetchPublicVideos,
  searchSchoolDirectory,
  type PublicCourse,
  type PublicSchool,
  type PublicVideo,
} from './publicBrowseApi';

type Nav = { onSignIn: () => void; onCreateAccount: () => void; onPayFees: () => void; bottomSpace: number };

const PARENT_FEATURES: ReadonlyArray<{ icon: keyof typeof Ionicons.glyphMap; title: string; text: string }> = [
  { icon: 'card-outline', title: 'School fees', text: 'Balances, invoices and M-Pesa receipts for each child. Pay in seconds.' },
  { icon: 'clipboard-outline', title: 'Exams & report cards', text: 'Results the moment the school releases them, with class analysis.' },
  { icon: 'checkbox-outline', title: 'Attendance', text: 'See every day at school, and get told when your child is marked absent.' },
  { icon: 'shield-outline', title: 'Discipline', text: 'Conduct records and follow-ups from the school, kept private to you.' },
  { icon: 'navigate-outline', title: 'School bus', text: 'Track the bus live and know when your child boards.' },
  { icon: 'people-outline', title: 'Every child, one app', text: 'Switch between your children; each has their own termly or yearly plan.' },
];

function openWeb(path: string) {
  const url = `${getWebBaseUrl().replace(/\/$/, '')}${path}`;
  void Linking.openURL(url).catch(() => {});
}

/**
 * The page top: a flat green band holding the kicker and title (so the text never runs onto the page colour),
 * ending in the front door's wave. It scrolls with the page.
 */
function GreenTop({ kicker, title }: { kicker: string; title: string }) {
  const layout = useAuthScale(0.88);
  const { s, font } = layout;
  const insets = useSafeAreaInsets();
  const waveH = topWaveHeight(layout.width);
  return (
    <View>
      <View style={{ backgroundColor: Colors.primary, paddingTop: insets.top + s(14), paddingHorizontal: layout.padH }}>
        <Text style={[styles.waveKicker, { fontSize: font(12) }]}>{kicker}</Text>
        <Text style={[styles.waveTitle, { fontSize: font(22) }]}>{title}</Text>
      </View>
      <View style={{ height: waveH, overflow: 'hidden' }}>
        <TopWave />
      </View>
    </View>
  );
}

function SectionHead({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={styles.sectionHead}>
      <View style={styles.titleRow}>
        <View style={styles.marker} />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {sub ? <Text style={styles.sectionSub}>{sub}</Text> : null}
    </View>
  );
}

function CourseCard({ course, onPress }: { course: PublicCourse; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${course.title}${course.is_free ? ', free' : ''}`}
      style={({ pressed }) => [styles.courseCard, pressed && { opacity: 0.85 }]}>
      <View style={styles.courseThumbWrap}>
        {course.thumbnail_url ? (
          <Image source={{ uri: course.thumbnail_url }} style={styles.courseThumb} resizeMode="cover" />
        ) : (
          <View style={[styles.courseThumb, styles.thumbFallback]}>
            <Ionicons name="book-outline" size={28} color={Colors.orange} />
          </View>
        )}
        {course.is_free ? (
          <View style={styles.freeBadge}>
            <Text style={styles.freeBadgeText}>FREE</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.courseBody}>
        <Text style={styles.courseTitle} numberOfLines={2}>
          {course.title}
        </Text>
        <Text style={styles.courseMeta} numberOfLines={1}>
          {course.certifying_agency_name || course.organization_name || 'Tukua'}
        </Text>
      </View>
    </Pressable>
  );
}

/** Explore: free courses, videos, what Tukua does for parents, and the way in. */
export function ExplorePage({ onSignIn, onCreateAccount, onPayFees, bottomSpace }: Nav) {
  const layout = useAuthScale(0.88);
  const { s, font } = layout;
  const insets = useSafeAreaInsets();
  const waveH = topWaveHeight(layout.width);
  const { showDialog } = useDialog();
  const [courses, setCourses] = useState<PublicCourse[] | null>(null);
  const [videos, setVideos] = useState<PublicVideo[]>([]);

  useEffect(() => {
    let stop = false;
    void fetchFeaturedCourses(10).then((c) => !stop && setCourses(c));
    void fetchPublicVideos(8).then((v) => !stop && setVideos(v));
    return () => {
      stop = true;
    };
  }, []);

  const askToJoin = useCallback(
    (what: string, webPath?: string) =>
      showDialog({
        title: 'Free account needed',
        message: `Create a free Tukua account to start ${what}. It takes about two minutes.`,
        variant: 'info',
        icon: 'school-outline',
        buttons: [
          ...(webPath ? [{ text: 'View on tukua.ai', style: 'cancel' as const, onPress: () => openWeb(webPath) }] : []),
          { text: 'Sign in', style: 'cancel' as const, onPress: onSignIn },
          { text: 'Create account', style: 'default' as const, onPress: onCreateAccount },
        ],
      }),
    [onCreateAccount, onSignIn, showDialog],
  );

  return (
    <View style={styles.root}>
      <TukuaPatternLayer />
      <ScrollView
        contentContainerStyle={{ paddingBottom: bottomSpace + insets.bottom + s(24) }}
        showsVerticalScrollIndicator={false}>
        <GreenTop kicker="TUKUA" title={"Your child's school,\nin your pocket"} />

        <View style={{ paddingHorizontal: layout.padH, marginTop: -Math.round(waveH * 0.45) }}>
          <View style={styles.ctaCard}>
            <Text style={[styles.ctaTitle, { fontSize: font(15) }]}>Fees, results and attendance for every child</Text>
            <Text style={[styles.ctaText, { fontSize: font(12.5) }]}>
              Free to join. Learn with free courses and Tukua AI while you are here.
            </Text>
            <View style={{ flexDirection: 'row', marginTop: s(12) }}>
              <AuthButton text="Create account" onPress={onCreateAccount} />
            </View>
            <Pressable onPress={onSignIn} hitSlop={8} accessibilityRole="link" style={{ alignSelf: 'center', marginTop: s(10) }}>
              <Text style={[styles.ctaText, { fontSize: font(13) }]}>
                Already on Tukua? <Text style={styles.linkEm}>Sign in</Text>
              </Text>
            </Pressable>
          </View>
        </View>

        <SectionHead title="Free courses" sub="Start learning today, the Tukua AI course included." />
        {courses == null ? (
          <ActivityIndicator color={Colors.primary} style={{ marginVertical: 24 }} />
        ) : courses.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hList}>
            {courses.map((c) => (
              <CourseCard key={c.id} course={c} onPress={() => askToJoin(`"${c.title}"`, `/courses/${c.id}`)} />
            ))}
          </ScrollView>
        ) : (
          <Text style={[styles.empty, { marginHorizontal: layout.padH }]}>Courses could not load. Pull down later.</Text>
        )}

        <SectionHead title="Video library" sub="Short lessons for every subject and class." />
        {videos.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hList}>
            {videos.map((v) => (
              <Pressable
                key={v.id}
                onPress={() => askToJoin('watching the video library')}
                accessibilityRole="button"
                accessibilityLabel={v.title}
                style={({ pressed }) => [styles.videoCard, pressed && { opacity: 0.85 }]}>
                {v.thumbnail_url ? (
                  <Image source={{ uri: v.thumbnail_url }} style={styles.videoThumb} resizeMode="cover" />
                ) : (
                  <View style={[styles.videoThumb, styles.thumbFallback]} />
                )}
                <View style={styles.playDot}>
                  <Ionicons name="play" size={16} color={Colors.primary} />
                </View>
                <Text style={styles.videoTitle} numberOfLines={2}>
                  {v.title}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          <Pressable
            onPress={() => askToJoin('watching the video library')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.videoTeaser, { marginHorizontal: layout.padH }, pressed && { opacity: 0.9 }]}>
            <View style={styles.videoTeaserIcon}>
              <Ionicons name="play-circle" size={30} color={Colors.orange} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.featureTitle}>Lesson videos, free with an account</Text>
              <Text style={styles.featureText}>Hundreds of short videos by subject and class, picked for Kenyan learners.</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.primary} />
          </Pressable>
        )}

        <SectionHead title="For parents" sub="Everything the school shares, for each of your children." />
        <View style={{ paddingHorizontal: layout.padH, gap: 8 }}>
          {PARENT_FEATURES.map((f) => (
            <View key={f.title} style={styles.featureRow}>
              <View style={styles.featureIcon}>
                <Ionicons name={f.icon} size={18} color={Colors.orange} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.featureTitle}>{f.title}</Text>
                <Text style={styles.featureText}>{f.text}</Text>
              </View>
            </View>
          ))}
          <Pressable onPress={onPayFees} hitSlop={8} accessibilityRole="link" style={{ alignSelf: 'center', marginTop: 8 }}>
            <Text style={styles.ctaText}>
              Only paying fees? <Text style={styles.linkGold}>No account needed</Text>
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

/** Schools: the public directory with search. */
export function SchoolsPage({ onPayFees, bottomSpace }: Nav) {
  const layout = useAuthScale(0.88);
  const { s, font } = layout;
  const insets = useSafeAreaInsets();
  const waveH = topWaveHeight(layout.width);
  const [q, setQ] = useState('');
  const [schools, setSchools] = useState<PublicSchool[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const run = useCallback(async (query: string) => {
    const my = ++seq.current;
    setError(null);
    try {
      const list = await searchSchoolDirectory(query, 40);
      if (my === seq.current) setSchools(list);
    } catch (e) {
      if (my === seq.current) {
        setSchools([]);
        setError(e instanceof Error ? e.message : 'Could not load schools.');
      }
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void run(q), q ? 350 : 0);
    return () => clearTimeout(t);
  }, [q, run]);

  return (
    <View style={styles.root}>
      <TukuaPatternLayer />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: bottomSpace + insets.bottom + s(24) }}
        showsVerticalScrollIndicator={false}>
        <GreenTop kicker="SCHOOLS ON TUKUA" title="Find your child's school" />
        <View style={{ paddingHorizontal: layout.padH, marginTop: -Math.round(waveH * 0.45) }}>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color={Colors.mutedForeground} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder="School name or county"
              placeholderTextColor={Colors.mutedForeground}
              style={styles.searchInput}
              returnKeyType="search"
              autoCorrect={false}
              accessibilityLabel="Search schools"
            />
            {q ? (
              <Pressable onPress={() => setQ('')} hitSlop={8} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={18} color={Colors.mutedForeground} />
              </Pressable>
            ) : null}
          </View>
        </View>
        <View style={{ paddingHorizontal: layout.padH, marginTop: 12, gap: 8 }}>
          {schools == null ? (
            <ActivityIndicator color={Colors.primary} style={{ marginVertical: 24 }} />
          ) : error ? (
            <Text style={styles.empty}>{error}</Text>
          ) : schools.length === 0 ? (
            <Text style={styles.empty}>No school matches "{q}". Try another name.</Text>
          ) : (
            schools.map((sch) => (
              // The row and its Pay fees chip are siblings (a button inside a button breaks on web).
              <View key={sch.slug} style={styles.schoolRow}>
              <Pressable
                onPress={() => (sch.url ? void Linking.openURL(sch.url).catch(() => {}) : undefined)}
                accessibilityRole="button"
                accessibilityLabel={`${sch.name}${sch.county ? `, ${sch.county}` : ''}`}
                style={({ pressed }) => [styles.schoolMain, pressed && { opacity: 0.88 }]}>
                {sch.logo ? (
                  <Image source={{ uri: sch.logo }} style={styles.schoolLogo} resizeMode="cover" />
                ) : (
                  <View style={[styles.schoolLogo, styles.thumbFallback]}>
                    <Ionicons name="school-outline" size={20} color={Colors.orange} />
                  </View>
                )}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.schoolName} numberOfLines={1}>
                    {sch.name}
                  </Text>
                  <Text style={styles.schoolMeta} numberOfLines={1}>
                    {[sch.kind, sch.county].filter(Boolean).join(' · ')}
                  </Text>
                  {sch.tagline ? (
                    <Text style={styles.schoolTag} numberOfLines={1}>
                      {sch.tagline}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
                {sch.published ? (
                  <Pressable onPress={onPayFees} hitSlop={6} accessibilityRole="button" style={styles.payChip}>
                    <Text style={styles.payChipText}>Pay fees</Text>
                  </Pressable>
                ) : (
                  <Ionicons name="open-outline" size={16} color={Colors.mutedForeground} />
                )}
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  waveKicker: { color: Colors.orange, fontFamily: 'Inter_700Bold', letterSpacing: 1 },
  waveTitle: { color: Colors.white, fontFamily: 'Poppins_700Bold', marginTop: 2, lineHeight: 28 },
  ctaCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.white,
    padding: 16,
  },
  ctaTitle: { color: Colors.primary, fontFamily: 'Poppins_600SemiBold', textAlign: 'center' },
  ctaText: { color: Colors.mutedForeground, fontFamily: 'Inter_400Regular', textAlign: 'center', marginTop: 4 },
  linkEm: { color: Colors.primary, fontFamily: 'Poppins_600SemiBold' },
  linkGold: { color: Colors.brandGreenMid, fontFamily: 'Poppins_600SemiBold' },
  sectionHead: { paddingHorizontal: 20, marginTop: 22, marginBottom: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  marker: { width: 3, height: 14, borderRadius: 2, marginRight: 8, backgroundColor: Colors.orange },
  sectionTitle: { fontFamily: 'Poppins_600SemiBold', fontSize: 16, color: Colors.ink },
  sectionSub: { fontFamily: 'Inter_400Regular', fontSize: 12, color: Colors.mutedForeground, marginTop: 2, marginLeft: 11 },
  hList: { paddingHorizontal: 16, gap: 10 },
  courseCard: {
    width: 200,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.white,
    overflow: 'hidden',
  },
  courseThumbWrap: { width: '100%', aspectRatio: 16 / 9 },
  courseThumb: { width: '100%', height: '100%' },
  thumbFallback: { backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  freeBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: Colors.orange,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  freeBadgeText: { fontFamily: 'Inter_700Bold', fontSize: 10, color: Colors.primary, letterSpacing: 0.5 },
  courseBody: { padding: 10, gap: 2 },
  courseTitle: { fontFamily: 'Poppins_600SemiBold', fontSize: 13, color: Colors.ink, lineHeight: 18 },
  courseMeta: { fontFamily: 'Inter_400Regular', fontSize: 11, color: Colors.mutedForeground },
  empty: { fontFamily: 'Inter_400Regular', fontSize: 13, color: Colors.mutedForeground, textAlign: 'center', marginVertical: 16 },
  videoCard: { width: 168 },
  videoThumb: { width: 168, height: 96, borderRadius: 14 },
  playDot: {
    position: 'absolute',
    top: 32,
    left: 68,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoTitle: { marginTop: 6, fontFamily: 'Inter_600SemiBold', fontSize: 12, color: Colors.ink },
  videoTeaser: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.white,
  },
  videoTeaserIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  featureIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTitle: { fontFamily: 'Poppins_600SemiBold', fontSize: 13.5, color: Colors.ink },
  featureText: { fontFamily: 'Inter_400Regular', fontSize: 12, color: Colors.mutedForeground, marginTop: 1 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.white,
    paddingHorizontal: 14,
  },
  searchInput: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 15, color: Colors.foreground },
  schoolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.white,
  },
  schoolMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  schoolLogo: { width: 46, height: 46, borderRadius: 12 },
  schoolName: { fontFamily: 'Poppins_600SemiBold', fontSize: 14, color: Colors.ink },
  schoolMeta: { fontFamily: 'Inter_500Medium', fontSize: 11.5, color: Colors.mutedForeground },
  schoolTag: { fontFamily: 'Inter_400Regular', fontSize: 11, color: Colors.mutedForeground, marginTop: 1 },
  payChip: { backgroundColor: Colors.primary, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  payChipText: { fontFamily: 'Inter_700Bold', fontSize: 11.5, color: Colors.orange },
});
