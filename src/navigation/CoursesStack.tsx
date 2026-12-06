import React, { useEffect, useState } from 'react';
import { Share, StyleSheet, TouchableOpacity, View } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CoursesScreen } from '../screens/CoursesScreen';
import { WebAppScreen } from '../screens/WebAppScreen';
import { Colors } from '../theme/yana';
import { useAppTheme } from '../context/AppThemeContext';
import { floatingHeaderInset } from '../constants/layout';
import { deskFetch } from '../lib/deskApi';

export type CoursesStackParamList = {
  CoursesHome: undefined;
  CourseWeb: { path: string; title?: string };
};

const Stack = createNativeStackNavigator<CoursesStackParamList>();

const COURSE_SITE = 'https://tukua.ai';
const COURSE_PATH_RE = /^\/courses\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

/** The signed-in person's own course promotion code (the course page reads ?code=; they earn the referral share). */
async function myPromotionCode(): Promise<string | null> {
  try {
    const r = await deskFetch<unknown>('/platform/db', {
      method: 'POST',
      body: { action: 'rpc', rpc: 'ensure_profile_promotion_code', rpcArgs: {} },
      timeoutMs: 8000,
    });
    let v: unknown = r;
    for (let i = 0; i < 3 && v && typeof v === 'object'; i += 1) v = (v as { data?: unknown }).data;
    const code = typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\D/g, '') : '';
    return code.length >= 6 ? code : null;
  } catch {
    return null;
  }
}

/** "Share with another student" (owner, 5 Dec 2026): the phone's share sheet with the course link and the message. */
function ShareCourseButton({ courseId, title, top }: { courseId: string; title: string; top: number }) {
  const { palette } = useAppTheme();
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void myPromotionCode().then((c) => {
      if (live) setCode(c);
    });
    return () => {
      live = false;
    };
  }, []);
  const share = () => {
    const url = `${COURSE_SITE}/courses/${courseId}${code ? `?code=${code}` : ''}`;
    const message = `I'm learning ${title} on Tukua (JKUAT Industrial Park × Tukua AI). Join with my link: ${url}`;
    void Share.share({ title, message }).catch(() => undefined);
  };
  return (
    <TouchableOpacity
      style={[courseWebStyles.shareBtn, { top, borderColor: `${palette.primary}99` }]}
      onPress={share}
      accessibilityLabel="Share with another student"
      accessibilityRole="button"
      hitSlop={8}
    >
      <Ionicons name="share-social-outline" size={22} color={palette.primary} />
    </TouchableOpacity>
  );
}

function CourseWebScreen({
  route,
}: {
  route: { params: CoursesStackParamList['CourseWeb'] };
}) {
  const path = route.params?.path || '/courses';
  const navigation = useNavigation<NativeStackNavigationProp<CoursesStackParamList>>();
  const insets = useSafeAreaInsets();
  const { palette } = useAppTheme();
  const shareCourseId = COURSE_PATH_RE.exec(path)?.[1] ?? null;

  return (
    <View style={{ flex: 1 }}>
      <WebAppScreen path={path} label={route.params?.title || 'Course'} />
      {navigation.canGoBack() ? (
        <TouchableOpacity
          style={[
            courseWebStyles.backBtn,
            // Top of the WebView (it is padded by floatingHeaderInset). In-app course pages keep a 52px empty band at
            // the top (APP_SHELL_TOP_INSET) — the 44px button sits inside it, clear of the hero buttons and the sticky
            // tabs bar (pinned at 68px).
            { top: floatingHeaderInset(insets.top), borderColor: `${palette.primary}99` },
          ]}
          onPress={() => navigation.goBack()}
          accessibilityLabel="Back to courses"
          accessibilityRole="button"
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={24} color={palette.primary} />
        </TouchableOpacity>
      ) : null}
      {shareCourseId ? (
        <ShareCourseButton courseId={shareCourseId} title={route.params?.title || 'this course'} top={floatingHeaderInset(insets.top)} />
      ) : null}
    </View>
  );
}

const courseWebStyles = StyleSheet.create({
  backBtn: {
    position: 'absolute',
    left: 12,
    zIndex: 60,
    elevation: 60,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(10,61,46,0.55)',
    backgroundColor: 'rgba(255,255,255,0.96)',
    shadowColor: Colors.primaryDark,
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  shareBtn: {
    position: 'absolute',
    right: 12,
    zIndex: 60,
    elevation: 60,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    backgroundColor: 'rgba(255,255,255,0.96)',
    shadowColor: Colors.primaryDark,
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
});

/** Native course list + in-app WebView for full course features (lessons, pay, quizzes). */
export function CoursesStack() {
  const { palette } = useAppTheme();
  return (
    <Stack.Navigator
      screenOptions={({ navigation }) => ({
        animation: 'slide_from_right',
        animationDuration: 220,
        headerStyle: { backgroundColor: Colors.white },
        headerTintColor: Colors.foreground,
        headerTitleStyle: { fontWeight: '700', fontSize: 17 },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: palette.muted },
        headerLeft: navigation.canGoBack()
          ? () => (
              <TouchableOpacity
                onPress={() => navigation.goBack()}
                hitSlop={10}
                style={styles.back}
              >
                <Ionicons name="chevron-back" size={24} color={palette.primary} />
              </TouchableOpacity>
            )
          : undefined,
      })}
    >
      <Stack.Screen
        name="CoursesHome"
        component={CoursesScreen}
        options={{ headerShown: false, title: 'Courses' }}
      />
      <Stack.Screen
        name="CourseWeb"
        component={CourseWebScreen}
        options={({ route }) => ({
          title: route.params?.title || 'Course',
          // Floating NativeAppHeader already clears the top — no second stack header (was a big gap).
          headerShown: false,
        })}
      />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  back: { marginLeft: 4, padding: 4 },
});
