import React, { useCallback, useEffect } from 'react';
import { AppState, Platform, StatusBar as RNStatusBar } from 'react-native';
import { StatusBar } from 'expo-status-bar';

/**
 * Imperative hide — call after WebView load / tab focus / biometric prompts / camera dismiss.
 * Hides the **top** system status bar only (clock / battery / signal / date).
 * Do **not** hide the Android soft navigation bar (back / home / recent) — that is the bottom chrome.
 */
export function hideSystemStatusBar() {
  if (Platform.OS === 'web') return;
  try {
    RNStatusBar.setHidden(true, 'fade');
  } catch {
    /* noop */
  }
  // Android draws edge-to-edge (edgeToEdgeEnabled), so the bars are already transparent.
  // No setTranslucent / setBackgroundColor: they call Window.setStatusBarColor, deprecated on Android 15.
}

/**
 * Keep the top system status bar hidden for the whole app.
 *
 * What remounts / re-shows it:
 * - Android WebView onLoad / focus
 * - LocalAuthentication biometric sheet dismiss
 * - AppState resume from background
 * - Camera / barcode scanner dismiss
 *
 * Do NOT un-hide on cleanup — Strict Mode remounts would flash the bar back.
 * Do NOT hide the bottom navigation / gesture bar.
 */
export function ImmersiveSystemBars() {
  if (Platform.OS === 'web') return null;

  return <ImmersiveSystemBarsNative />;
}

function ImmersiveSystemBarsNative() {
  const hide = useCallback(() => {
    hideSystemStatusBar();
  }, []);

  useEffect(() => {
    hide();
    setTimeout(hide, 50);
    setTimeout(hide, 200);

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        hide();
        setTimeout(hide, 120);
        setTimeout(hide, 400);
        setTimeout(hide, 1000);
      }
    });

    // Aggressive poll — the top status bar must NEVER reappear (WebView loads,
    // Modal opens, keyboard focus, and biometric sheets all re-show it natively).
    const poll = setInterval(hide, Platform.OS === 'android' ? 350 : 800);

    return () => {
      sub.remove();
      clearInterval(poll);
    };
  }, [hide]);

  return <StatusBar hidden style="light" animated={false} />;
}
