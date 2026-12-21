/**
 * Push token registration with Nest.
 *
 * Android: the native FCM token of Firebase project "Tukua" (tukua-6a651, from google-services.json); the API
 * sends to it with FCM HTTP v1. iOS: an Expo push token (the API sends those through Expo).
 *
 * Expo SDK 53+: remote push is NOT available in Expo Go on Android — use a
 * development / production build. Local notifications still work in Expo Go.
 * @see https://docs.expo.dev/versions/latest/sdk/notifications/
 */
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { deskFetch } from './deskApi';
import { log } from './logger';
import { Colors } from '../theme/yana';
import { getNotificationsModule as getNotifications, isExpoGo } from './expoNotifications';

let handlerConfigured = false;
let tokenListener: { remove: () => void } | null = null;
let lastSentToken: string | null = null;

type NotificationsModule = NonNullable<Awaited<ReturnType<typeof getNotifications>>>;

/** Android: native FCM token (Tukua Firebase project). iOS: Expo push token. */
async function currentPushToken(Notifications: NotificationsModule): Promise<string | null> {
  if (Platform.OS === 'android') {
    const device = await Notifications.getDevicePushTokenAsync();
    return typeof device.data === 'string' && device.data ? device.data : null;
  }
  const projectId = getEasProjectId();
  if (!projectId) {
    log.warn('Push', 'missing EAS projectId — add extra.eas.projectId in app.json');
    return null;
  }
  const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
  return tokenRes.data || null;
}

async function sendTokenToApi(token: string): Promise<void> {
  await deskFetch('/platform/notifications/push-token', {
    method: 'POST',
    body: { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' },
  });
  lastSentToken = token;
}

/** FCM can rotate the token while the app runs; send the new one to the API when it does. */
function watchTokenChanges(Notifications: NotificationsModule): void {
  if (tokenListener) return;
  tokenListener = Notifications.addPushTokenListener((t) => {
    const next = Platform.OS === 'android' && typeof t?.data === 'string' ? t.data : null;
    if (!next || next === lastSentToken) return;
    void sendTokenToApi(next).catch((e) =>
      log.warn('Push', 'token refresh failed', e instanceof Error ? e.message : String(e)),
    );
  });
}

function getEasProjectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return (
    extra?.eas?.projectId ||
    (Constants as { easConfig?: { projectId?: string } }).easConfig?.projectId ||
    undefined
  );
}

/** Whether notifications are allowed, asking (system dialog) only when `ask` is true. Never throws. */
export async function ensurePushPermissions(opts: { ask?: boolean } = { ask: true }): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    // Expo Go: expo-notifications is never loaded (see expoNotifications.ts).
    const Notifications = await getNotifications();
    if (!Notifications) return false;
    // Create the channel before the Android notification permission dialog.
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Tukua',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 220, 120, 220],
        lightColor: Colors.primary,
      });
    }

    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    if (!opts.ask) return false;
    const asked = await Notifications.requestPermissionsAsync();
    return Boolean(asked.granted);
  } catch (e) {
    log.info('Push', 'permission check unavailable', e instanceof Error ? e.message : String(e));
    return false;
  }
}

/**
 * Register this phone's push token with Nest. Runs in the background after sign-in, so by default it does NOT
 * ask for permission — the first-run wizard (or a notifications setting) asks; this only registers once allowed.
 */
export async function registerMobilePushToken(opts: { ask?: boolean } = {}): Promise<string | null> {
  try {
    if (isExpoGo) {
      log.info('Push', 'Expo Go: push notifications skipped — use a development or release build');
      return null;
    }

    const Notifications = await getNotifications();
    if (!Notifications) return null;
    if (!handlerConfigured) {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: true,
        }),
      });
      handlerConfigured = true;
    }

    const ok = await ensurePushPermissions({ ask: Boolean(opts.ask) });
    if (!ok) return null;

    const token = await currentPushToken(Notifications);
    if (!token) return null;

    watchTokenChanges(Notifications);
    await sendTokenToApi(token);
    log.info('Push', 'registered', { platform: Platform.OS });
    return token;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Common Expo Go / simulator noise — don't treat as fatal.
    if (/Expo Go|projectId|simulator|emulator|not available/i.test(msg)) {
      log.info('Push', 'unavailable in this runtime', msg.slice(0, 160));
      return null;
    }
    log.warn('Push', 'register failed', msg);
    return null;
  }
}

export function getNotificationHref(
  data: Record<string, unknown> | undefined,
  trigger?: unknown,
): string | null {
  const pick = (d: Record<string, unknown> | undefined | null) => {
    if (!d) return null;
    const href = d.href ?? d.url ?? d.path;
    return typeof href === 'string' && href.trim() ? href.trim() : null;
  };
  // Direct FCM messages: the raw data map is also on the trigger (Android).
  const remote = (trigger as { remoteMessage?: { data?: Record<string, unknown> } } | undefined)?.remoteMessage?.data;
  return pick(data) ?? pick(remote);
}
