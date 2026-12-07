/**
 * Play Store build (EXPO_PUBLIC_STORE_BUILD=play, set in eas.json production and the local release build).
 * Google Play's payments policy: no selling of digital goods (courses, AI tokens) outside Play Billing, so this build
 * shows no way to buy them. Free courses, owned courses and tokens already held keep working. Other builds
 * (EXPO_PUBLIC_STORE_BUILD unset) keep selling. WebViews get the same flag (lib/webviewAuth → web isPlayStoreApp()).
 */
export const IS_PLAY_STORE_BUILD = process.env.EXPO_PUBLIC_STORE_BUILD === 'play';
