import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDeskAuth } from '../../context/DeskAuthContext';
import { useAuth } from '../../context/AuthContext';
import { getDeskWebBaseUrlOrNull, isDeskErpPath, isDeskWebLikelyWrongHost } from '../../lib/localHost';
import { Colors } from '../../theme/yana';
import { floatingHeaderInset } from '../../constants/layout';
import { DashboardStackParamList } from '../../navigation/types';
import { getWebViewMediaProps, WEBVIEW_MEDIA_INJECT_JS } from '../../lib/webViewMedia';
import { buildPreloadSessionScript } from '../../lib/webviewAuth';
import { log } from '../../lib/logger';
import { useAppTheme } from '../../context/AppThemeContext';
import { ModuleScreenHeader } from './ModuleChrome';
import { Loader } from '../../components/ui/Loader';
import { WEBVIEW_APP_NAME } from '../../lib/webviewUserAgent';

type Props = NativeStackScreenProps<DashboardStackParamList, 'DeskModule'>;

/** Inject desk JWT the same way desktop stores `auth_token` + session. */
function buildDeskSessionInject(token: string, userJson: string) {
  return `
    (function() {
      try {
        localStorage.setItem('auth_token', ${JSON.stringify(token)});
        var session = { token: ${JSON.stringify(token)}, user: ${userJson}, timestamp: Date.now() };
        localStorage.setItem('cbe_app_session', JSON.stringify(session));
        window.__CBE_AUTH_TOKEN__ = ${JSON.stringify(token)};
      } catch (e) {}
      true;
    })();
  `;
}

export function DeskModuleWebScreen({ route, navigation }: Props) {
  const { title, deskPath, description } = route.params;
  const { deskToken, deskUser, deskApiUrl, selectedStudentId, selectedSchoolId, selectedStudent } =
    useDeskAuth();
  const { session } = useAuth();
  const { palette } = useAppTheme();
  const insets = useSafeAreaInsets();
  const webRef = useRef<WebView>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const bearer = deskToken || session?.access_token || null;
  const deskWebBase = getDeskWebBaseUrlOrNull();
  const base = deskWebBase ?? '';
  const path = deskPath.startsWith('/') ? deskPath : `/${deskPath}`;
  const uri = base ? `${base.replace(/\/$/, '')}${path}` : path;
  const wrongHost =
    isDeskErpPath(path) && (!deskWebBase || isDeskWebLikelyWrongHost(base));

  const userJson = useMemo(() => {
    const user = {
      ...(deskUser ?? {}),
      school_id: selectedSchoolId ?? deskUser?.school_id ?? null,
      selected_student_id: selectedStudentId,
      selected_student_name: selectedStudent?.name ?? null,
    };
    return JSON.stringify(user);
  }, [deskUser, selectedSchoolId, selectedStudentId, selectedStudent?.name]);

  const preload = useMemo(() => {
    const parts: string[] = [];
    if (bearer) {
      parts.push(buildDeskSessionInject(bearer, userJson));
      parts.push(`
        (function() {
          try {
            if (${JSON.stringify(selectedSchoolId)}) {
              localStorage.setItem('cbe_selected_school_id', ${JSON.stringify(selectedSchoolId)});
            }
            if (${JSON.stringify(selectedStudentId)}) {
              localStorage.setItem('cbe_selected_student_id', ${JSON.stringify(selectedStudentId)});
            }
          } catch (e) {}
          true;
        })();
      `);
    }
    if (session) {
      parts.push(buildPreloadSessionScript(session));
    }
    if (!parts.length) return 'true;';
    // Tokens only on the Desk web host itself, never on a page the WebView was sent on to.
    let deskOrigin = '';
    try {
      deskOrigin = base ? new URL(base).origin : '';
    } catch {
      deskOrigin = '';
    }
    return `if (${JSON.stringify(deskOrigin)} && window.location.origin === ${JSON.stringify(deskOrigin)}) {\n${parts.join('\n')}\n}\ntrue;`;
  }, [bearer, userJson, session, path, selectedSchoolId, selectedStudentId, base]);

  const onError = useCallback(
    (e: { nativeEvent: { description?: string } }) => {
      log.warn('DeskModule', 'webview error', e.nativeEvent.description);
      setError(
        __DEV__
          ? `Could not load Desk UI at ${uri}. Start Desk Vite (npm run dev:desk → :3250) or set EXPO_PUBLIC_DESK_WEB_URL. API: ${deskApiUrl}`
          : 'This page could not open. Check your connection and try again, or open it on Tukua Desk.',
      );
    },
    [deskApiUrl, uri],
  );

  // Never an endless spinner: a page that has not loaded in 20 s gets a message with Retry (owner, 2026-12-05).
  useEffect(() => {
    if (!loading) return undefined;
    const t = setTimeout(() => {
      setLoading(false);
      setError(
        __DEV__
          ? `Desk UI at ${uri} did not answer in 20 s. Start Desk Vite (npm run dev:desk → :3250) or set EXPO_PUBLIC_DESK_WEB_URL.`
          : 'This page is taking too long to open. Check your connection and tap Retry, or open it on Tukua Desk.',
      );
    }, 20_000);
    return () => clearTimeout(t);
  }, [loading, uri, reloadKey]);

  if (!bearer && !session) {
    return (
      <View style={[styles.centered, { paddingTop: floatingHeaderInset(insets.top) }]}>
        <Pressable style={styles.back} onPress={() => navigation.goBack()} hitSlop={10}>
          <Ionicons name="chevron-back" size={22} color={palette.primary} />
          <Text style={[styles.backText, { color: palette.primary }]}>Dashboard</Text>
        </Pressable>
        <ModuleScreenHeader title={title} description={description || 'Open this Desk module.'} />
        <Text style={styles.msg}>Sign in to open this module.</Text>
      </View>
    );
  }

  if (wrongHost) {
    return (
      <View style={[styles.centered, { paddingTop: floatingHeaderInset(insets.top) }]}>
        <Pressable style={styles.back} onPress={() => navigation.goBack()} hitSlop={10}>
          <Ionicons name="chevron-back" size={22} color={palette.primary} />
          <Text style={[styles.backText, { color: palette.primary }]}>Dashboard</Text>
        </Pressable>
        <ModuleScreenHeader
          title={title}
          description="This page is not on the phone yet."
        />
        <Text style={styles.msg}>
          Open it on Tukua Desk or on tukua.ai on a computer.
        </Text>
        {__DEV__ ? (
          <Text style={[styles.msg, { marginTop: 12, opacity: 0.7 }]}>
            Dev: run Desk Vite (npm run dev:desk → :3250) or set EXPO_PUBLIC_DESK_WEB_URL. Tried: {uri}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={[styles.topBar, { paddingTop: floatingHeaderInset(insets.top) - 6 }]}>
        <Pressable style={styles.back} onPress={() => navigation.goBack()} hitSlop={10}>
          <Ionicons name="chevron-back" size={22} color={palette.primary} />
          <Text style={[styles.backText, { color: palette.primary }]} numberOfLines={1}>
            {title}
          </Text>
        </Pressable>
      </View>
      {description ? (
        <View style={styles.descWrap}>
          <Text style={styles.moduleDesc}>{description}</Text>
        </View>
      ) : null}
      {loading ? (
        <View style={styles.loader}>
          <Loader />
        </View>
      ) : null}
      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.msg}>{error}</Text>
          <View style={styles.errorActions}>
            <Pressable
              onPress={() => {
                setError(null);
                setLoading(true);
                setReloadKey((k) => k + 1);
              }}
              accessibilityRole="button"
              style={[styles.errorBtn, { backgroundColor: palette.primary }]}>
              <Text style={styles.errorBtnText}>Retry</Text>
            </Pressable>
            <Pressable
              onPress={() => navigation.goBack()}
              accessibilityRole="button"
              style={[styles.errorBtn, { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: Colors.border }]}>
              <Text style={[styles.errorBtnText, { color: palette.primary }]}>Back</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      <WebView
        key={reloadKey}
        ref={webRef}
        source={{ uri }}
        applicationNameForUserAgent={WEBVIEW_APP_NAME}
        style={styles.web}
        onLoadStart={() => {
          setLoading(true);
          setError(null);
        }}
        onLoadEnd={() => setLoading(false)}
        onError={onError}
        injectedJavaScriptBeforeContentLoaded={preload}
        injectedJavaScript={`${preload}\n${WEBVIEW_MEDIA_INJECT_JS}`}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        {...getWebViewMediaProps()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  topBar: {
    paddingHorizontal: 12,
    paddingBottom: 8,
    backgroundColor: Colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  backText: { color: Colors.foreground, fontWeight: '600', fontSize: 16, flexShrink: 1 },
  web: { flex: 1 },
  loader: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
    backgroundColor: 'rgba(247,250,248,0.7)',
  },
  centered: { flex: 1, padding: 24, justifyContent: 'center', backgroundColor: Colors.background },
  title: { fontSize: 20, fontWeight: '700', color: Colors.foreground, marginBottom: 10 },
  msg: { fontSize: 14, color: Colors.mutedForeground, lineHeight: 20 },
  errorBox: { padding: 12, backgroundColor: '#FFF7ED' },
  errorActions: { flexDirection: 'row', gap: 10, marginTop: 10 },
  errorBtn: { borderRadius: 12, minHeight: 44, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  errorBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  descWrap: { paddingHorizontal: 16, paddingBottom: 6 },
  moduleDesc: { fontSize: 11, lineHeight: 15, color: Colors.mutedForeground },
});
