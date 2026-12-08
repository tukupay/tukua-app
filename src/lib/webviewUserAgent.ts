import * as Application from 'expo-application';

/**
 * Appended to the WebView's own user agent (react-native-webview applicationNameForUserAgent): tukua.ai pages
 * shown inside the app read "TukuaApp/<version>", label their API calls `x-tukua-client: mobile`, and the API's
 * request log counts them as the app, not the website (Traffic page, 8 Dec 2026).
 */
export const WEBVIEW_APP_NAME = `TukuaApp/${Application.nativeApplicationVersion ?? '0'}`;
