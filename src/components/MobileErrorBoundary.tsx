import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/yana';
import { TAB_BAR_BODY_HEIGHT } from '../constants/layout';
import { log } from '../lib/logger';
import { noteErrorRecorded, recordError } from '../lib/errorStore';

type Banner = { id: number; message: string };

type Props = {
  children: React.ReactNode;
};

class ErrorBoundaryInner extends React.Component<
  { children: React.ReactNode; onError: (message: string) => void },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Log it: without this a screen that fails to draw leaves nothing in the Metro log.
    console.warn('[Tukua][ScreenError] ' + (error?.message || String(error)));
    // Kept in the phone's error store with the full stack and component stack (lib/errorStore).
    recordError({
      level: 'error',
      source: 'ScreenError',
      message: error?.message || String(error),
      stack: [error?.stack, info?.componentStack].filter(Boolean).join('\n--- component ---\n') || null,
    });
    noteErrorRecorded(error);
    this.props.onError(error.message || 'Something went wrong');
  }

  render() {
    if (this.state.hasError) {
      return (
        <View style={styles.fallback}>
          <Text style={styles.fallbackTitle}>This screen hit a problem</Text>
          <Text style={styles.fallbackBody}>Switch tabs or try again. The app is still running.</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

function rejectionMessage(reason: unknown): string {
  if (reason instanceof Error) return reason.message || 'Unexpected error';
  if (typeof reason === 'string') return reason;
  try {
    return JSON.stringify(reason);
  } catch {
    return String(reason ?? 'Unexpected error');
  }
}

/** An unhandled promise rejection, kept in the phone's error store (lib/errorStore). */
function storeRejection(reason: unknown, message: string) {
  recordError({
    level: 'error',
    source: 'UnhandledRejection',
    message,
    stack: reason instanceof Error ? reason.stack ?? null : null,
  });
}

export function MobileErrorBoundary({ children }: Props) {
  const [banners, setBanners] = useState<Banner[]>([]);

  const push = useCallback((message: string) => {
    const trimmed = message.trim();
    if (!trimmed) return;
    log.warn('AppError', trimmed);
    setBanners((prev) => [...prev.slice(-2), { id: Date.now(), message: trimmed }]);
  }, []);

  const dismiss = useCallback((id: number) => {
    setBanners((prev) => prev.filter((b) => b.id !== id));
  }, []);

  useEffect(() => {
    const onUnhandled = (event: PromiseRejectionEvent | { reason?: unknown; preventDefault?: () => void }) => {
      const message = rejectionMessage(event.reason);
      storeRejection(event.reason, message);
      if (message.includes('was not handled by any navigator')) {
        push('Navigation is not ready yet. Try again in a moment.');
        return;
      }
      push(message);
      event.preventDefault?.();
    };

    const errorUtils = (
      globalThis as {
        ErrorUtils?: {
          getGlobalHandler?: () => ((error: Error, isFatal?: boolean) => void) | undefined;
          setGlobalHandler?: (handler: (error: Error, isFatal?: boolean) => void) => void;
        };
      }
    ).ErrorUtils;
    const prevHandler = errorUtils?.getGlobalHandler?.();
    errorUtils?.setGlobalHandler?.((error, isFatal) => {
      const message = error?.message ?? String(error);
      // Kept in the phone's error store (a fatal one synchronously, before the app dies). The handler below
      // (lib/errorStore installCrashHandler) sees it is already stored.
      recordError({
        level: isFatal ? 'crash' : 'error',
        source: 'GlobalError',
        message,
        stack: error?.stack ?? null,
        context: { fatal: !!isFatal },
      });
      noteErrorRecorded(error);
      if (message.includes('was not handled by any navigator')) {
        push('Navigation is not ready yet. Try again in a moment.');
        return;
      }
      push(message);
      if (!isFatal) return;
      prevHandler?.(error, isFatal);
    });

    // Web + React Native Hermes (when available)
    globalThis.addEventListener?.('unhandledrejection', onUnhandled as EventListener);

    // RN legacy rejection tracking
    const tracking = (
      globalThis as {
        HermesInternal?: { enablePromiseRejectionTracker?: (opts: {
          allRejections: boolean;
          onUnhandled: (id: number, error: Error) => void;
        }) => void };
      }
    ).HermesInternal;
    tracking?.enablePromiseRejectionTracker?.({
      allRejections: true,
      onUnhandled: (_id, error) => {
        const message = rejectionMessage(error);
        storeRejection(error, message);
        push(message);
      },
    });

    return () => {
      if (prevHandler) {
        errorUtils?.setGlobalHandler?.(prevHandler);
      }
      globalThis.removeEventListener?.('unhandledrejection', onUnhandled as EventListener);
    };
  }, [push]);

  return (
    <>
      <ErrorBoundaryInner onError={push}>{children}</ErrorBoundaryInner>
      {banners.map((item) => (
        <View key={item.id} style={styles.banner} pointerEvents="box-none">
          <View style={styles.bannerInner}>
            <Ionicons name="warning-outline" size={18} color={Colors.white} />
            <Text style={styles.bannerText} numberOfLines={3}>
              {item.message}
            </Text>
            <Pressable onPress={() => dismiss(item.id)} hitSlop={8} accessibilityLabel="Dismiss">
              <Ionicons name="close" size={18} color={Colors.white} />
            </Pressable>
          </View>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  fallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: Colors.white,
  },
  fallbackTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.foreground,
    marginBottom: 8,
    textAlign: 'center',
  },
  fallbackBody: {
    fontSize: 14,
    color: Colors.mutedForeground,
    textAlign: 'center',
    lineHeight: 20,
  },
  banner: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: TAB_BAR_BODY_HEIGHT + 12,
    zIndex: 100,
  },
  bannerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.destructive,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 6,
  },
  bannerText: {
    flex: 1,
    color: Colors.white,
    fontSize: 13,
    fontWeight: '600',
  },
});
