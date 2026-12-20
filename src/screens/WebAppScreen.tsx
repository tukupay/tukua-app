import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { WebView, WebViewNavigation } from 'react-native-webview';
import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { hideSystemStatusBar } from '../components/ImmersiveSystemBars';
import { Colors, TukuaWeb } from '../theme/yana';
import { floatingHeaderInset } from '../constants/layout';
import { floatingTabBarSpace } from '../components/navigation/FloatingTabBar';
import {
  buildFastTabNavigateScript,
  buildMobileChatTabBarStylesScript,
  buildMobileInPageBackScript,
  buildPreloadSessionScript,
  buildSessionResyncScript,
  buildSpaNavigateScript,
  buildNestRefreshAndNavigateScript,
  buildThemeChromeInjectScript,
  buildFontChromeInjectScript,
  applyWebSessionTokens,
  getActiveSessionScript,
  isMainFrameWebViewRequest,
  shouldAllowWebViewNavigation,
  tukuaSpaShellUrl,
} from '../lib/webviewAuth';
import { useRegisterTabJumper } from '../hooks/useRegisterTabJumper';
import { historyKeyFromUrl, TabHistoryStack } from '../lib/webviewHistory';
import { isAppWebHost } from '../lib/localHost';
import { useAuth } from '../context/AuthContext';
import { useDeskAuth } from '../context/DeskAuthContext';
import { useAppTheme } from '../context/AppThemeContext';
import { useFontPreference } from '../context/FontPreferenceContext';
import { useWebViewControl } from '../context/WebViewControlContext';
import { log } from '../lib/logger';
import { getWebViewMediaProps, WEBVIEW_MEDIA_INJECT_JS } from '../lib/webViewMedia';
import { resolveNestAccessTokenForWebView } from '../lib/platformNestAuth';
import { ensureWebViewUploadPermissions, getWebViewUploadProps } from '../lib/webViewUploads';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hslToCssVar, SCHOOL_THEME_HSL } from '../theme/schoolThemes';
import { WEBVIEW_APP_NAME } from '../lib/webviewUserAgent';

const TAB_FOCUS_AUTH_CHECK_MS = 60_000;
let lastTabFocusAuthCheckAt = 0;

/** Files the web page hands over (exam PDFs / Word docs) — refuse anything bigger. */
const WEB_FILE_MAX_BYTES = 25 * 1024 * 1024;

function sanitizeFileName(raw: unknown, fallbackExt: string): string {
  let name = String(typeof raw === 'string' ? raw : '')
    .replace(/[^A-Za-z0-9._() -]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 100);
  if (!name) name = `tukua_${Date.now()}`;
  if (!/\.[a-z0-9]{2,5}$/i.test(name)) name = `${name}.${fallbackExt}`;
  return name;
}

function extForMime(mime: string): string {
  if (mime === 'application/pdf') return 'pdf';
  if (mime.includes('wordprocessingml')) return 'docx';
  if (mime.includes('spreadsheetml')) return 'xlsx';
  if (mime.startsWith('image/')) return mime.slice(6).replace('jpeg', 'jpg') || 'png';
  return 'bin';
}

/** One share sheet at a time — the exam export sends the paper and the marking scheme back to back. */
let fileShareQueue: Promise<void> = Promise.resolve();
function enqueueFileShare(task: () => Promise<void>) {
  fileShareQueue = fileShareQueue.then(task).catch((e) => {
    log.warn('WebApp', 'file share failed', String(e));
    Alert.alert('Could not save the file', 'Please try again.');
  });
}

async function shareLocalFile(uri: string, mimeType: string, title: string) {
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType,
      dialogTitle: title,
      UTI: mimeType === 'application/pdf' ? 'com.adobe.pdf' : undefined,
    });
  } else {
    Alert.alert('File saved', `${title} was saved in the app, but sharing is not available on this device.`);
  }
}

/** TUKUA_SAVE_FILE: write the base64 bytes to the cache folder, then open the share sheet (save / open with). */
function saveWebFile(msg: { name?: unknown; mime?: unknown; base64?: unknown }) {
  const base64 = typeof msg.base64 === 'string' ? msg.base64 : '';
  const mime = typeof msg.mime === 'string' && msg.mime ? msg.mime : 'application/octet-stream';
  const name = sanitizeFileName(msg.name, extForMime(mime));
  if (!base64) return;
  if (Math.floor((base64.length * 3) / 4) > WEB_FILE_MAX_BYTES) {
    Alert.alert('File too large', `${name} is larger than 25 MB and cannot be saved in the app. Use tukua.ai on a computer.`);
    return;
  }
  enqueueFileShare(async () => {
    const dir = FileSystem.cacheDirectory || '';
    const uri = `${dir}${name}`;
    await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
    log.info('WebApp', 'web file saved', { name, mime, bytes: Math.floor((base64.length * 3) / 4) });
    await shareLocalFile(uri, mime, name);
  });
}

/** TUKUA_PRINT_HTML: render the page to a PDF natively (expo-print), then share it. */
function printWebHtml(msg: { html?: unknown; name?: unknown }) {
  const html = typeof msg.html === 'string' ? msg.html : '';
  if (!html) return;
  if (html.length > WEB_FILE_MAX_BYTES) {
    Alert.alert('Page too large', 'This paper is too large to print in the app.');
    return;
  }
  const name = sanitizeFileName(msg.name || 'tukua_paper.pdf', 'pdf');
  enqueueFileShare(async () => {
    const { uri } = await Print.printToFileAsync({ html, base64: false });
    let target = uri;
    try {
      // Cache root, not a sub-folder: Expo Go's share provider refuses files in cache sub-folders.
      target = `${FileSystem.cacheDirectory || ''}${name}`;
      await FileSystem.deleteAsync(target, { idempotent: true });
      await FileSystem.copyAsync({ from: uri, to: target });
    } catch {
      target = uri;
    }
    try {
      await shareLocalFile(target, 'application/pdf', name);
    } catch (e) {
      if (target === uri) throw e;
      log.warn('WebApp', 'share renamed pdf failed, sharing the printed file', String(e));
      await shareLocalFile(uri, 'application/pdf', name);
    }
  });
}

type Props = {
  path: string;
  label?: string;
};

const isChatPath = (path: string) => path === '/chat';

function isAtTabRoot(pathname: string, tabPath: string) {
  if (pathname === tabPath) return true;
  if (tabPath === '/chat' && (pathname === '/' || pathname === '/chat')) return true;
  if (tabPath === '/courses' && pathname === '/courses') return true;
  if (tabPath === '/profile' && pathname === '/profile') return true;
  return false;
}

function matchesTabPath(pathname: string, tabPath: string) {
  if (tabPath === '/chat') {
    // Chat shell also hosts platform superadmin (same SPA, Overview-style nav from Dashboard).
    return (
      pathname === '/' ||
      pathname === '/chat' ||
      pathname.startsWith('/chat/') ||
      pathname === '/superadmin' ||
      pathname.startsWith('/superadmin/')
    );
  }
  // Course detail opens as CourseWeb with path `/courses/:id` — treat the whole
  // courses tree as in-tab so SPA sub-nav does not thrash bootstrap.
  if (tabPath === '/courses' || tabPath.startsWith('/courses/')) {
    return pathname === '/courses' || pathname.startsWith('/courses/');
  }
  if (tabPath === '/profile') {
    return pathname === '/profile' || pathname.startsWith('/profile/');
  }
  return pathname === tabPath || pathname.startsWith(`${tabPath}/`);
}

export function WebAppScreen({ path, label }: Props) {
  const webRef = useRef<WebView>(null);
  const nestTokRef = useRef<string | null>(null);
  const isFocused = useIsFocused();
  useRegisterTabJumper();
  const { register, registerTabFocusHandler, consumePendingRoute, navigate: navigateWeb } =
    useWebViewControl();
  const { session, ensureFreshSession, logout } = useAuth();
  const { selectedSchool, selectedStudent, selectedRole, persona } = useDeskAuth();
  const { themeId, chatBgPattern, palette } = useAppTheme();
  const { webFamily, webWeight, webStyle, fontSize } = useFontPreference();
  const [nestTok, setNestTok] = useState<string | null>(null);
  const [nestTokReady, setNestTokReady] = useState(!session);

  useEffect(() => {
    let cancelled = false;
    nestTokRef.current = null;
    if (!session) {
      setNestTok(null);
      setNestTokReady(true);
      return;
    }
    setNestTokReady(false);
    const fallback = setTimeout(() => {
      if (cancelled || nestTokRef.current) return;
      nestTokRef.current = session.access_token;
      setNestTok(session.access_token);
      setNestTokReady(true);
    }, 2500);
    void resolveNestAccessTokenForWebView().then((tok) => {
      if (cancelled) return;
      const next = tok || session.access_token;
      nestTokRef.current = next;
      setNestTok(next);
      setNestTokReady(true);
    });
    return () => {
      cancelled = true;
      clearTimeout(fallback);
    };
  }, [session?.user?.id, session?.access_token]);

  const [booting, setBooting] = useState(true);
  const [pageLoading, setPageLoading] = useState(true);
  const [canGoBack, setCanGoBack] = useState(false);
  const [currentPathname, setCurrentPathnameState] = useState(path);
  const currentPathnameRef = useRef(path);
  const setCurrentPathname = useCallback((next: string) => {
    currentPathnameRef.current = next;
    setCurrentPathnameState(next);
  }, []);
  const bootstrapPendingRef = useRef(false);
  const bootstrappedRef = useRef(false);
  const shellReadyRef = useRef(false);
  const lastUserIdRef = useRef<string | null>(null);
  const recoverCountRef = useRef(0);
  const lastRecoverRef = useRef(0);
  const historyRef = useRef(new TabHistoryStack(path));
  const pendingWebBackRef = useRef(false);
  const blockedLoopRef = useRef({ path: '', since: 0, count: 0, warned: false });
  /** Last time the page asked to reload itself and the shell was loaded fresh instead (see handleBlockedRequest). */
  const shellReloadAtRef = useRef(0);
  /** In-tab route to restore after a fresh shell load (e.g. /courses/abc), set when the page reloaded itself. */
  const restoreRouteRef = useRef<string | null>(null);
  const insets = useSafeAreaInsets();
  const shellUrl = tukuaSpaShellUrl();
  const chatMode = isChatPath(path);
  const webOnlyTab = path === '/courses' || path === '/profile';
  const loadingLabel = (label ?? path.replace('/', '')) || 'page';
  /**
   * Android: the floating tab bar steps aside while the keyboard is open (the window resizes), so the page's
   * bottom bars (chat composer, course action bar) should then sit flush above the keyboard instead.
   */
  const [androidKeyboardOpen, setAndroidKeyboardOpen] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', () => setAndroidKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setAndroidKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  /** Room the floating bottom tab bar takes over the page (bar + margin + safe-area inset). */
  const tabBarInsetPx = androidKeyboardOpen ? 0 : floatingTabBarSpace(insets.bottom);
  /** Native top pad clears floating header; keep it light so the fade stays transparent. */
  const webTopClearance = Platform.OS === 'web' ? 0 : floatingHeaderInset(insets.top);

  const injectChatComposerInsets = useCallback(() => {
    if (Platform.OS === 'web' || !webRef.current) return;
    // top=0: WebView is already padded below the floating nav.
    // --tukua-native-tab-bar: the real floating-bar room (0 while the Android keyboard is open). The chat
    // composer and the course action bar sit on it; the legacy style block keeps older web builds clear of the bar.
    const tabBarPx = Math.max(0, Math.round(tabBarInsetPx));
    webRef.current.injectJavaScript(
      `${buildMobileChatTabBarStylesScript(tabBarPx, 0)}\n` +
        `try{document.documentElement.style.setProperty('--tukua-native-tab-bar','${tabBarPx}px')}catch(e){}\ntrue;`,
    );
  }, [tabBarInsetPx]);

  // Keep the page in step when the keyboard opens/closes or the safe-area inset changes.
  useEffect(() => {
    injectChatComposerInsets();
  }, [injectChatComposerInsets]);

  const sessionInjectKey = session ? `${session.user.id}:${session.access_token}:${nestTok || ''}` : null;
  const preInject = useMemo(() => {
    if (!session || !nestTokReady) return null;
    return buildPreloadSessionScript(session, nestTok || session.access_token);
  }, [sessionInjectKey, session, nestTokReady, nestTok]);

  useEffect(() => {
    return register(path, webRef);
  }, [path, register]);

  useEffect(() => {
    historyRef.current.reset(path);
  }, [path]);

  const recordHistory = useCallback((url: string, replace = false) => {
    const entry = historyKeyFromUrl(url);
    historyRef.current.push(entry.key, entry.spa, replace);
  }, []);

  const navigateToHistoryEntry = useCallback(
    (key: string, spa: boolean) => {
      if (!webRef.current) return;
      if (spa) {
        webRef.current.injectJavaScript(`${buildSpaNavigateScript(key, { force: true })}\ntrue;`);
        setCurrentPathname(key);
        return;
      }
      webRef.current.injectJavaScript(`window.location.href=${JSON.stringify(key)};true;`);
    },
    [setCurrentPathname],
  );

  useEffect(() => {
    const userId = session?.user?.id ?? null;
    if (lastUserIdRef.current !== userId) {
      lastUserIdRef.current = userId;
      recoverCountRef.current = 0;
      bootstrapPendingRef.current = false;
      bootstrappedRef.current = false;
      shellReadyRef.current = false;
    }

    if (session) {
      setBooting(false);
      log.info('WebApp', `ready ${path}`, { email: session.user.email, shellUrl, chatMode });
      return;
    }

    getActiveSessionScript(path).then((script) => {
      setBooting(!script);
      if (!script) log.warn('WebApp', `no session script for ${path}`);
    });
  }, [session?.user?.id, session, path, shellUrl, chatMode]);

  const injectBootstrap = useCallback(
    (reason: string) => {
      if (!session || !webRef.current || bootstrapPendingRef.current) return;
      bootstrapPendingRef.current = true;
      log.info('WebApp', reason, { path, chatMode });
      void (async () => {
        try {
          const nestTok =
            nestTokRef.current ??
            (await resolveNestAccessTokenForWebView()) ??
            session.access_token;
          nestTokRef.current = nestTok;
          if (!webRef.current) return;
          const deskPayload = {
            schoolName: selectedSchool?.name || (selectedSchool as { school_name?: string } | null)?.school_name || null,
            studentName: selectedStudent?.name || null,
            studentClass: selectedStudent?.className || null,
            role: selectedRole || persona || null,
          };
          const deskInject = `
            (function(){
              try {
                var ctx = ${JSON.stringify(deskPayload)};
                localStorage.setItem('tukua_desk_context', JSON.stringify(ctx));
                if (ctx.schoolName) localStorage.setItem('tukua_school_name', String(ctx.schoolName));
                if (ctx.studentName) localStorage.setItem('tukua_selected_student_name', String(ctx.studentName));
                if (ctx.role) localStorage.setItem('tukua_desk_role', String(ctx.role));
              } catch (e) {}
              true;
            })();
          `;
          const script =
            chatMode || path === '/courses' || path.startsWith('/courses/')
              ? buildNestRefreshAndNavigateScript(session, path, nestTok)
              : buildFastTabNavigateScript(session, path, nestTok);
          webRef.current.injectJavaScript(`${deskInject}\n${script}\ntrue;`);
        } finally {
          setTimeout(() => {
            bootstrapPendingRef.current = false;
          }, chatMode ? 4000 : 400);
        }
      })();
    },
    [session, path, chatMode, selectedSchool, selectedStudent, selectedRole, persona],
  );

  const scheduleBootstrap = useCallback(
    (reason: string) => {
      if (!session || bootstrappedRef.current || bootstrapPendingRef.current) return;
      injectBootstrap(reason);
    },
    [injectBootstrap, session],
  );

  const syncTabRoute = useCallback(
    (reason: string) => {
      if (!session) return;

      const run = () => {
        if (!webRef.current) return false;

        if (!bootstrappedRef.current) {
          if (shellReadyRef.current) {
            scheduleBootstrap(reason);
          }
          return shellReadyRef.current;
        }

        if (!shellReadyRef.current) return false;

        const spaPath = currentPathnameRef.current;
        const pending = consumePendingRoute(path);
        if (!pending && matchesTabPath(spaPath, path)) {
          setPageLoading(false);
          injectChatComposerInsets();
          return true;
        }

        const target = pending ?? path;

        log.info('WebApp', 'sync tab route', { path, target, currentPathname: spaPath, reason });
        webRef.current.injectJavaScript(`${buildFastTabNavigateScript(session, target, nestTokRef.current)}\ntrue;`);
        injectChatComposerInsets();
        setCurrentPathname(target);
        setPageLoading(false);
        return true;
      };

      if (run()) return;

      let attempts = 0;
      const timer = setInterval(() => {
        attempts += 1;
        if (run() || attempts >= 20) clearInterval(timer);
      }, 100);
    },
    [consumePendingRoute, injectChatComposerInsets, path, scheduleBootstrap, session],
  );

  useEffect(() => {
    return registerTabFocusHandler(path, () => syncTabRoute('bottom tab'));
  }, [path, registerTabFocusHandler, syncTabRoute]);

  useFocusEffect(
    useCallback(() => {
      hideSystemStatusBar();
      if (!session) return;
      syncTabRoute('screen focus');

      if (path === '/profile' || path === '/activate') {
        void ensureWebViewUploadPermissions();
      }

      const now = Date.now();
      if (now - lastTabFocusAuthCheckAt < TAB_FOCUS_AUTH_CHECK_MS) return;
      lastTabFocusAuthCheckAt = now;

      void (async () => {
        const fresh = await ensureFreshSession();
        if (!fresh && !session) {
          log.warn('WebApp', 'session expired on tab focus — logging out', { path });
          await logout();
        }
      })();
    }, [ensureFreshSession, logout, path, session, syncTabRoute]),
  );

  useEffect(() => {
    if (!session || !isFocused || !bootstrappedRef.current || !webRef.current) return;
    webRef.current.injectJavaScript(buildSessionResyncScript(session, nestTokRef.current));
  }, [session?.access_token, isFocused, session]);

  useEffect(() => {
    // Re-inject whenever theme/chat-bg changes — even if this tab is not focused
    // (Chat stays mounted; ThemesScreen updates must reach the WebView immediately).
    if (!webRef.current) return;
    const hsl = SCHOOL_THEME_HSL[themeId];
    const vars = hsl
      ? {
          primary: hslToCssVar(hsl.primary),
          secondary: hslToCssVar(hsl.secondary),
          tertiary: hslToCssVar(hsl.tertiary),
          muted: hslToCssVar(hsl.muted),
          primaryForeground: hslToCssVar(hsl.primaryForeground),
          secondaryForeground: hslToCssVar(hsl.secondaryForeground),
          tertiaryForeground: hslToCssVar(hsl.tertiaryForeground),
        }
      : undefined;
    webRef.current.injectJavaScript(buildThemeChromeInjectScript(themeId, chatBgPattern, vars));
  }, [themeId, chatBgPattern, path]);

  useEffect(() => {
    if (!webRef.current || !isFocused) return;
    webRef.current.injectJavaScript(buildFontChromeInjectScript(webFamily, fontSize, webWeight, webStyle));
  }, [webFamily, webWeight, webStyle, fontSize, isFocused, path]);

  useEffect(() => {
    if (!pageLoading || !isFocused) return;
    const timer = setTimeout(() => {
      log.warn('WebApp', 'loading timeout — recovering', { path });
      setPageLoading(false);
      if (!bootstrappedRef.current && session && shellReadyRef.current) {
        scheduleBootstrap('loading timeout recovery');
      }
    }, 2800);
    return () => clearTimeout(timer);
  }, [pageLoading, isFocused, path, scheduleBootstrap, session]);

  const goToTabRoot = useCallback(() => {
    if (!session || !webRef.current) return;
    webRef.current.injectJavaScript(`${buildSpaNavigateScript(path, { force: true })}\ntrue;`);
    setCurrentPathname(path);
    historyRef.current.reset(path);
  }, [path, session]);

  const handleHardwareBack = useCallback(() => {
    if (!isFocused) return false;

    // Close artifact / live-stream overlays — not iframe history inside embeds.
    webRef.current?.injectJavaScript(`${buildMobileInPageBackScript()}\ntrue;`);

    if (historyRef.current.canPop()) {
      const prev = historyRef.current.pop();
      if (prev) {
        log.info('WebApp', 'history back', { path, to: prev.key });
        navigateToHistoryEntry(prev.key, prev.spa);
        return true;
      }
    }

    if (!isAtTabRoot(currentPathname, path)) {
      goToTabRoot();
      return true;
    }

    // Native WebView back only for external full-page history (e.g. a meeting page), not iframe embeds on /chat.
    const top = historyRef.current.peek();
    if (canGoBack && !top.spa && isAtTabRoot(currentPathname, path)) {
      pendingWebBackRef.current = true;
      webRef.current?.goBack();
      return true;
    }

    return true;
  }, [canGoBack, currentPathname, goToTabRoot, isFocused, navigateToHistoryEntry, path]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', handleHardwareBack);
    return () => sub.remove();
  }, [handleHardwareBack]);

  const recoverFromSignIn = useCallback(() => {
    const now = Date.now();
    if (now - lastRecoverRef.current < 3000) return;
    if (recoverCountRef.current >= 3) {
      log.warn('WebApp', 'sign-in bounce limit reached', { path });
      return;
    }
    lastRecoverRef.current = now;
    recoverCountRef.current += 1;

    void (async () => {
      const fresh = await ensureFreshSession();
      if (!fresh && !session) {
        log.warn('WebApp', 'session expired on web bounce — logging out');
        await logout();
        return;
      }
      const active = fresh ?? session;
      if (!active) return;

      if (chatMode) {
        log.warn('WebApp', 'chat sign-in bounce — re-inject session (no full reload)', {
          attempt: recoverCountRef.current,
        });
        webRef.current?.injectJavaScript(buildPreloadSessionScript(active, nestTokRef.current));
        webRef.current?.injectJavaScript(
          `${buildSpaNavigateScript(path, { force: true })}\ntrue;`,
        );
        setCurrentPathname(path);
        bootstrappedRef.current = true;
        bootstrapPendingRef.current = false;
        setPageLoading(false);
        return;
      }

      bootstrappedRef.current = false;
      const target = currentPathnameRef.current || path;
      webRef.current?.injectJavaScript(
        `${buildFastTabNavigateScript(active, target, nestTokRef.current)}\ntrue;`,
      );
    })();
  }, [chatMode, ensureFreshSession, logout, path, session]);

  const handleNav = (nav: WebViewNavigation) => {
    if (!nav.url) return;
    setCanGoBack(nav.canGoBack);
    log.info('WebApp', 'nav', { path, url: nav.url, loading: nav.loading, canGoBack: nav.canGoBack });

    if (!session) return;

    try {
      const entry = historyKeyFromUrl(nav.url);

      if (pendingWebBackRef.current && !nav.loading) {
        pendingWebBackRef.current = false;
        historyRef.current.syncToKey(entry.key);
      } else if (!nav.loading) {
        recordHistory(nav.url, false);
      }

      const pathname = new URL(nav.url).pathname;

      if (matchesTabPath(pathname, path)) {
        setCurrentPathname(pathname);
        if (!nav.loading) {
          setPageLoading(false);
          // Content is live — don't keep the opaque chat overlay waiting for a late bootstrap ping
          if (chatMode) {
            bootstrappedRef.current = true;
            bootstrapPendingRef.current = false;
          }
        }
        if (!nav.loading) {
          shellReadyRef.current = true;
        }
        return;
      }

      if (
        pathname === '/' &&
        path !== '/chat' &&
        matchesTabPath(currentPathnameRef.current, path) &&
        !isAtTabRoot(currentPathnameRef.current, path)
      ) {
        // Blocked SPA server loads bounce the shell to `/` — keep the in-app route.
        if (!nav.loading && webRef.current && session) {
          webRef.current.injectJavaScript(
            `${buildFastTabNavigateScript(session, currentPathnameRef.current, nestTokRef.current)}\ntrue;`,
          );
        }
        return;
      }

      setCurrentPathname(pathname);
      try {
        if (isAppWebHost(new URL(nav.url).hostname) && !nav.loading) {
          shellReadyRef.current = true;
        }
      } catch {
        // ignore
      }
      if (pathname.includes('/sign-in') && path !== '/sign-in') {
        log.warn('WebApp', 'web sign-in bounce', { pathname, attempt: recoverCountRef.current + 1 });
        recoverFromSignIn();
      }
    } catch {
      // ignore malformed urls
    }
  };

  const handleBlockedRequest = useCallback(
    (url: string) => {
      if (!session || !webRef.current) return;

      try {
        const pathname = new URL(url).pathname;
        if (!matchesTabPath(pathname, path)) return;

        // The page can ask for the same blocked route again right after we re-route it (8,700 times in a row on
        // 5 Dec 2026, until the app crashed). Allow 4 re-routes per 10 seconds, then stop and let the page settle.
        const now = Date.now();
        const loop = blockedLoopRef.current;
        if (loop.path !== pathname || now - loop.since > 10_000) {
          blockedLoopRef.current = { path: pathname, since: now, count: 1, warned: false };
        } else {
          loop.count += 1;
          if (loop.count > 4) {
            if (!loop.warned) {
              loop.warned = true;
              log.warn('WebApp', 'blocked route loop stopped', { pathname, path, count: loop.count });
            }
            setPageLoading(false);
            return;
          }
        }
        log.info('WebApp', 'blocked server route', { url, path });

        // The page asking for the route it is already on is a RELOAD (the web's auto-update reloads the tab after a
        // new build is deployed: web/src/lib/autoUpdate.ts). Answering with an SPA pushState made the page reload
        // again (its pushState hook reloads while an update is pending): the "/chat" loop. Load the shell itself
        // instead (an allowed URL): the page boots on the new build, and the tab's route is restored after boot.
        const isSelfReload = bootstrappedRef.current && pathname === currentPathnameRef.current;
        if (isSelfReload) {
          if (now - shellReloadAtRef.current < 30_000) {
            log.warn('WebApp', 'page reload ignored (shell reloaded moments ago)', { pathname, path });
            setPageLoading(false);
            return;
          }
          shellReloadAtRef.current = now;
          restoreRouteRef.current = isAtTabRoot(pathname, path) ? null : pathname;
          bootstrappedRef.current = false;
          log.info('WebApp', 'page reload → fresh shell', { pathname, path });
          webRef.current.injectJavaScript(`window.location.replace(${JSON.stringify(shellUrl)});
true;`);
          return;
        }

        log.info('WebApp', 'client navigate blocked route', { pathname, path });
        const script = bootstrappedRef.current
          ? buildSpaNavigateScript(pathname, { force: true, push: true })
          : buildFastTabNavigateScript(session, pathname, nestTokRef.current);
        webRef.current.injectJavaScript(`${script}\ntrue;`);
        setCurrentPathname(pathname);
        recordHistory(url, false);
        setPageLoading(false);

        setTimeout(() => {
          webRef.current?.injectJavaScript(`
            (function() {
              var root = document.getElementById('root');
              if (root && root.childElementCount > 0) return;
              try {
                window.ReactNativeWebView && window.ReactNativeWebView.postMessage(
                  JSON.stringify({ type: 'TUKUA_SHELL_BLANK', path: ${JSON.stringify(pathname)} })
                );
              } catch (e) {}
              true;
            })();
          `);
        }, 500);
      } catch {
        // ignore malformed urls
      }
    },
    [path, recordHistory, session, shellUrl],
  );

  const handleWebMessage = (raw: string) => {
    try {
      const msg = JSON.parse(raw);
      if (msg.type === 'TUKUA_BOOTSTRAP_OK') {
        log.info('WebApp', 'bootstrap ok', { path: msg.path });
        bootstrappedRef.current = true;
        bootstrapPendingRef.current = false;
        setPageLoading(false);
        injectChatComposerInsets();
        const restore = restoreRouteRef.current;
        restoreRouteRef.current = null;
        const pending = consumePendingRoute(path) ?? restore ?? undefined;
        if (pending && pending !== msg.path && session && webRef.current) {
          log.info('WebApp', 'pending route inject', { path, pending });
          webRef.current.injectJavaScript(
            `${buildFastTabNavigateScript(session, pending, nestTokRef.current)}\ntrue;`,
          );
          setCurrentPathname(pending);
        }
      } else if (msg.type === 'TUKUA_CHAT_RELOAD') {
        log.info('WebApp', 'chat shell reload for nest hydrate');
        // Soft re-hydrate — keep chat visible; avoid a long opaque loader
        bootstrapPendingRef.current = false;
        if (session && webRef.current) {
          webRef.current.injectJavaScript(buildPreloadSessionScript(session, nestTokRef.current));
        }
      } else if (msg.type === 'TUKUA_SHELL_BLANK') {
        const target = typeof msg.path === 'string' ? msg.path : path;
        log.warn('WebApp', 'shell blank after blocked nav — recovering', { path, target });
        bootstrappedRef.current = false;
        webRef.current?.injectJavaScript(buildPreloadSessionScript(session!, nestTokRef.current));
        // reload() reloaded the SPA route itself (blocked → re-routed → blank again → reload …). Load the shell
        // (an allowed URL) instead; the route is restored after boot (TUKUA_BOOTSTRAP_OK).
        const now = Date.now();
        if (now - shellReloadAtRef.current < 30_000) return;
        shellReloadAtRef.current = now;
        restoreRouteRef.current = isAtTabRoot(target, path) ? null : target;
        setTimeout(() => {
          webRef.current?.injectJavaScript(`window.location.replace(${JSON.stringify(shellUrl)});\ntrue;`);
        }, 150);
      } else if (msg.type === 'TUKUA_NAVIGATE') {
        const target = typeof msg.path === 'string' ? msg.path : '';
        if (target) {
          log.info('WebApp', 'cross-tab navigate', { from: path, target });
          try {
            const targetPath = new URL(target, TukuaWeb.base).pathname;
            if (matchesTabPath(targetPath, path) && webRef.current) {
              webRef.current.injectJavaScript(
                `${buildSpaNavigateScript(targetPath, { force: true, push: true })}\ntrue;`,
              );
              setCurrentPathname(targetPath);
              recordHistory(`${TukuaWeb.base.replace(/\/$/, '')}${targetPath}`, false);
              setPageLoading(false);
            } else {
              navigateWeb(targetPath);
            }
          } catch {
            navigateWeb(target);
          }
        }
      } else if (msg.type === 'TUKUA_ROUTE') {
        const routePath = typeof msg.path === 'string' ? msg.path : '';
        const replace = msg.kind === 'replace' || msg.kind === 'init';
        const href =
          typeof msg.href === 'string'
            ? msg.href
            : `${TukuaWeb.base.replace(/\/$/, '')}${routePath}`;
        if (routePath && matchesTabPath(routePath, path)) {
          setCurrentPathname(routePath);
          if (!replace) {
            recordHistory(href, false);
          } else {
            recordHistory(href, true);
          }
          setPageLoading(false);
        }
      } else if (msg.type === 'TUKUA_SESSION_SYNCED') {
        log.info('WebApp', 'nest session synced');
        if (chatMode) {
          bootstrappedRef.current = true;
          bootstrapPendingRef.current = false;
          // Keep pageLoading until TUKUA_CHAT_READY so user sees a loader, not a blank pane.
        } else {
          bootstrappedRef.current = true;
          bootstrapPendingRef.current = false;
          setPageLoading(false);
        }
      } else if (msg.type === 'TUKUA_CHAT_READY') {
        log.info('WebApp', 'chat ready');
        bootstrappedRef.current = true;
        bootstrapPendingRef.current = false;
        setPageLoading(false);
      } else if (msg.type === 'TUKUA_SESSION_UPDATED') {
        if (typeof msg.access_token === 'string' && typeof msg.refresh_token === 'string') {
          void applyWebSessionTokens(msg.access_token, msg.refresh_token);
        }
      } else if (msg.type === 'TUKUA_SESSION_SYNC_WARN') {
        log.warn('WebApp', 'session refresh warn', { status: msg.status });
      } else if (msg.type === 'TUKUA_BOOTSTRAP_ERR') {
        log.error('WebApp', 'bootstrap err', { error: msg.error });
        setPageLoading(false);
      } else if (msg.type === 'TUKUA_SAVE_FILE') {
        if (Platform.OS === 'web') return;
        saveWebFile(msg);
      } else if (msg.type === 'TUKUA_SAVE_FILE_TOO_LARGE') {
        Alert.alert('File too large', 'This file is larger than 25 MB and cannot be saved in the app. Use tukua.ai on a computer.');
      } else if (msg.type === 'TUKUA_PRINT_HTML') {
        if (Platform.OS === 'web') return;
        printWebHtml(msg);
      } else if (msg.type === 'request_contacts') {
        if (Platform.OS === 'web') return;
        void (async () => {
          try {
            const { loadDeviceContactPhones } = await import('../lib/deviceContacts');
            const phones = await loadDeviceContactPhones();
            const payload = JSON.stringify(phones).replace(/</g, '\\u003c');
            webRef.current?.injectJavaScript(`
              (function(){
                try {
                  window.__TUKUA_CONTACT_PHONES__ = ${payload};
                  window.dispatchEvent(new CustomEvent('tukua-contacts', { detail: { phones: window.__TUKUA_CONTACT_PHONES__ } }));
                } catch (e) {}
                true;
              })();
            `);
          } catch (e) {
            log.warn('WebApp', 'contacts load failed', String(e));
          }
        })();
      }
    } catch {
      // ignore non-json messages
    }
  };

  const isCourseWeb = path === '/courses' || path.startsWith('/courses/');
  const shellLoaderMode = chatMode || isCourseWeb;

  const [loaderPhraseIdx, setLoaderPhraseIdx] = useState(0);
  const loaderPhrases = chatMode
    ? ['Loading your chats…', 'Signing you in…', 'Getting things ready…']
    : [`Loading ${loadingLabel}…`, 'Almost ready…'];

  useEffect(() => {
    if (!(shellLoaderMode && isFocused && (booting || pageLoading))) return;
    const t = setInterval(() => {
      setLoaderPhraseIdx((i) => (i + 1) % loaderPhrases.length);
    }, 1800);
    return () => clearInterval(t);
  }, [shellLoaderMode, isFocused, booting, pageLoading, loaderPhrases.length]);

  if (booting || !preInject) {
    return (
      <View style={[styles.chatShellLoader, { backgroundColor: palette.muted }]}>
        <View style={styles.chatShellInner}>
          <ActivityIndicator size="large" color={palette.primary} />
          <Text style={[styles.loaderText, { color: Colors.mutedForeground }]}>
            Starting {loadingLabel}…
          </Text>
          <View style={styles.skelRow}>
            <View style={[styles.skelBubble, { backgroundColor: `${palette.primary}22` }]} />
          </View>
          <View style={[styles.skelRow, { justifyContent: 'flex-end' }]}>
            <View style={[styles.skelBubbleShort, { backgroundColor: `${palette.primary}33` }]} />
          </View>
        </View>
      </View>
    );
  }

  const showOverlay =
    !shellLoaderMode &&
    pageLoading &&
    isFocused &&
    isAtTabRoot(currentPathname, path) &&
    !bootstrappedRef.current &&
    !webOnlyTab;

  // Solid in-chat shell (not a translucent overlay) until SPA posts TUKUA_CHAT_READY.
  const showChatLoader = shellLoaderMode && isFocused && (booting || pageLoading);

  const Container = View;
  const containerKeyboardProps = {};

  return (
    <Container
      style={[styles.container, { paddingTop: webTopClearance, backgroundColor: palette.muted }]}
      {...containerKeyboardProps}>
      {showOverlay && (
        <View style={[styles.loaderOverlay, { backgroundColor: `${palette.muted}E0` }]} pointerEvents="none">
          <ActivityIndicator size="large" color={Colors.primary} />
          <Text style={styles.loaderText}>Loading {loadingLabel}…</Text>
        </View>
      )}

      <WebView
        ref={webRef}
        source={{ uri: shellUrl }}
        applicationNameForUserAgent={WEBVIEW_APP_NAME}
        style={[
          styles.web,
          { backgroundColor: palette.muted },
          showChatLoader ? styles.webHiddenUnderLoader : null,
        ]}
        originWhitelist={['https://*', 'http://*']}
        onLoadEnd={() => {
          hideSystemStatusBar();
          bootstrapPendingRef.current = false;
          shellReadyRef.current = true;
          log.info('WebApp', 'shell loaded', { shellUrl, target: path, focused: isFocused });
          if (!bootstrappedRef.current && session) {
            scheduleBootstrap('bootstrap shell');
          } else if (bootstrappedRef.current) {
            injectChatComposerInsets();
            setPageLoading(false);
            if (isFocused) syncTabRoute('shell reload');
          }
          // Course pages have no TUKUA_CHAT_READY ping: once the shell has loaded, drop the loader shortly after
          // (time for the bootstrap SPA navigate) so the blocking overlay never sits over a live page.
          if (isCourseWeb) {
            injectChatComposerInsets();
            setTimeout(() => setPageLoading(false), 1_200);
          }
          // Chat: wait for TUKUA_CHAT_READY. Fallback so the loader never sticks forever — not gated on bootstrap,
          // since a missed bootstrap ping would otherwise leave an invisible page under a tap-swallowing loader.
          if (shellLoaderMode) {
            setTimeout(() => {
              if (shellReadyRef.current) {
                setPageLoading(false);
              }
            }, 8_000);
          }
        }}
        onError={(e) => {
          log.error('WebApp', 'webview error', e.nativeEvent);
          setPageLoading(false);
        }}
        onHttpError={(e) => {
          const { statusCode, url } = e.nativeEvent;
          log.error('WebApp', 'http error', { statusCode, url });
          if (statusCode === 404 && (() => { try { return isAppWebHost(new URL(url).hostname); } catch { return false; } })()) {
            handleBlockedRequest(url);
          } else {
            setPageLoading(false);
          }
        }}
        onNavigationStateChange={handleNav}
        onShouldStartLoadWithRequest={(req) => {
          const allowed = shouldAllowWebViewNavigation(req.url, req);
          if (!allowed) {
            try {
              const pathname = new URL(req.url).pathname;
              if (matchesTabPath(pathname, path) && isMainFrameWebViewRequest(req)) {
                handleBlockedRequest(req.url);
              }
            } catch {
              // ignore malformed urls
            }
          }
          return allowed;
        }}
        nestedScrollEnabled={Platform.OS === 'android'}
        onMessage={(e) => {
          // Only our own pages may talk to the app (session tokens, contacts, file saves).
          try {
            if (!isAppWebHost(new URL(e.nativeEvent.url).hostname)) {
              log.warn('WebApp', 'ignored message from non-app page');
              return;
            }
          } catch {
            return;
          }
          handleWebMessage(e.nativeEvent.data);
        }}
        injectedJavaScriptBeforeContentLoaded={preInject}
        cacheEnabled
        // The server's own cache rules: the page is checked each time, its hashed files are kept. Cache-first kept
        // phones on an old web build after a release (20 Dec 2026).
        cacheMode={Platform.OS === 'android' ? 'LOAD_DEFAULT' : undefined}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        thirdPartyCookiesEnabled={Platform.OS === 'android'}
        {...getWebViewMediaProps()}
        {...getWebViewUploadProps()}
        injectedJavaScript={WEBVIEW_MEDIA_INJECT_JS}
        geolocationEnabled
        setSupportMultipleWindows={false}
        allowFileAccess
        mixedContentMode={Platform.OS === 'android' ? 'always' : undefined}
        keyboardDisplayRequiresUserAction={false}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustsScrollIndicatorInsets={false}
        automaticallyAdjustContentInsets={false}
      />

      {showChatLoader ? (
        <View
          style={[styles.chatShellLoader, { backgroundColor: palette.muted }]}
          pointerEvents="auto"
          accessibilityLabel={loaderPhrases[loaderPhraseIdx] || 'Loading'}>
          <View style={styles.chatShellInner}>
            <ActivityIndicator size="large" color={palette.primary} />
            <Text style={[styles.loaderText, { color: Colors.mutedForeground, textTransform: 'none' }]}>
              {loaderPhrases[loaderPhraseIdx] || 'Loading your chats…'}
            </Text>
            <View style={styles.skelRow}>
              <View style={[styles.skelBubble, { backgroundColor: `${palette.primary}22` }]} />
            </View>
            <View style={[styles.skelRow, { justifyContent: 'flex-end' }]}>
              <View style={[styles.skelBubbleShort, { backgroundColor: `${palette.primary}33` }]} />
            </View>
            <View style={styles.skelRow}>
              <View style={[styles.skelBubbleMid, { backgroundColor: `${palette.primary}18` }]} />
            </View>
          </View>
        </View>
      ) : null}
    </Container>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.white },
  web: { flex: 1, backgroundColor: Colors.white },
  webHiddenUnderLoader: { opacity: 0.01 },
  loaderOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.88)',
    zIndex: 10,
    gap: 12,
  },
  loaderText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.mutedForeground,
    fontFamily: 'Inter_500Medium',
  },
  /** Full chat-chrome loader — solid, not translucent over white WebView. */
  chatShellLoader: {
    ...StyleSheet.absoluteFill,
    zIndex: 30,
    paddingHorizontal: 20,
    justifyContent: 'center',
  },
  chatShellInner: {
    gap: 14,
    alignItems: 'stretch',
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  skelRow: {
    flexDirection: 'row',
    marginTop: 4,
  },
  skelBubble: {
    height: 44,
    width: '72%',
    borderRadius: 16,
  },
  skelBubbleShort: {
    height: 36,
    width: '48%',
    borderRadius: 16,
  },
  skelBubbleMid: {
    height: 40,
    width: '58%',
    borderRadius: 16,
  },
});
