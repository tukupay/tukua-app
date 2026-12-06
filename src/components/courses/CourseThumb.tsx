/**
 * Course thumbnails for the native course lists (owner, 5 Dec 2026: "courses images are taking forever to load").
 *
 * Why they were slow (measured on the live catalogue, 238 courses):
 *  - 34 point at course-thumbnails/form-…/grade-…/pp-….webp, which do not exist in storage (the web draws
 *    those covers itself): every one waited ~0.6–2.3 s for a 404 and was asked for again on every scroll.
 *  - Unsplash covers came at 1200×630 (~120 KB, up to 224 KB) for a 50 px square; YouTube at maxres (~86 KB).
 *  - Plain <Image> with no placeholder, so the row stayed blank until the whole picture arrived.
 *
 * Here: syllabus covers go straight to the brand tile; Unsplash and YouTube are asked for at the size shown
 * (~11 KB / ~10 KB); a picture that failed once is not asked for again this session; the brand tile shows
 * while the picture loads and the picture fades in. expo-image (memory + disk cache, recycling) is used when
 * the installed app has it; an older build without it falls back to React Native's Image.
 */
import React, { memo, useEffect, useState } from 'react';
import { Image as RNImage, PixelRatio, StyleSheet, View } from 'react-native';
import type { ImageStyle, StyleProp, ViewStyle } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

type ExpoImageComponent = React.ComponentType<{
  source: { uri: string };
  style?: StyleProp<ImageStyle>;
  contentFit?: 'cover';
  cachePolicy?: 'memory-disk';
  recyclingKey?: string;
  transition?: number;
  onError?: () => void;
  accessible?: boolean;
}>;

/** expo-image only when its native part is in this build (a phone on an older APK keeps working). */
const ExpoImage: ExpoImageComponent | null = (() => {
  try {
    if (!requireOptionalNativeModule('ExpoImage')) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('expo-image') as { Image: ExpoImageComponent }).Image;
  } catch {
    return null;
  }
})();

/** Covers the web draws itself (same rule as shared courseCover GENERATED_COURSE_COVER): no file behind them. */
const GENERATED_COURSE_COVER = /course-thumbnails\/(form|grade|pp)[^/?]*\.webp/i;

/** Pictures that failed this session: not asked for again. */
const failedUris = new Set<string>();

/**
 * The URL to load for a thumbnail `size` points wide, or null when there is nothing to load.
 * Unsplash and YouTube are resized by their hosts; our bucket has no resizing, so its URLs pass through.
 */
export function courseThumbUri(raw: string | null | undefined, size: number): string | null {
  const url = String(raw ?? '').trim();
  if (!/^https?:\/\//i.test(url)) return null;
  if (GENERATED_COURSE_COVER.test(url)) return null;
  const px = Math.round(size * Math.min(3, Math.max(1, PixelRatio.get())));
  // Plain string work: React Native's URL has no full searchParams support.
  const host = (url.match(/^https?:\/\/([^/?#]+)/i)?.[1] || '').toLowerCase();
  if (host === 'images.unsplash.com') {
    return `${url.split(/[?#]/)[0]}?w=${px}&h=${px}&fit=crop&q=60&auto=format`;
  }
  if (/(^|\.)ytimg\.com$/.test(host) || host === 'img.youtube.com') {
    // 320×180 is plenty for a list card (maxres is ~9× the bytes).
    return url.replace(/\/(maxresdefault|sddefault|hqdefault|hq720)(\.jpg|\.webp)/i, '/mqdefault$2');
  }
  return url;
}

type Props = {
  uri?: string | null;
  /** Width and height in points (the thumbnails are square). */
  size: number;
  style?: StyleProp<ViewStyle>;
  /** Brand colour behind the picture while it loads. */
  backgroundColor: string;
  /** Shown when there is no picture or it failed (initials, an icon). */
  fallback: React.ReactNode;
};

export const CourseThumb = memo(function CourseThumb({ uri, size, style, backgroundColor, fallback }: Props) {
  const src = courseThumbUri(uri, size);
  const [failed, setFailed] = useState(() => (src ? failedUris.has(src) : false));
  useEffect(() => {
    setFailed(src ? failedUris.has(src) : false);
  }, [src]);
  const onError = () => {
    if (src) failedUris.add(src);
    setFailed(true);
  };
  const showImage = Boolean(src) && !failed;
  return (
    <View style={[style, { backgroundColor, overflow: 'hidden' }]}>
      {/* The tile stays under the picture: something branded is on screen at once. */}
      <View style={[StyleSheet.absoluteFill, styles.center]}>{fallback}</View>
      {showImage && src ? (
        ExpoImage ? (
          <ExpoImage
            source={{ uri: src }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={src}
            transition={180}
            onError={onError}
            accessible={false}
          />
        ) : (
          <RNImage
            source={{ uri: src }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            resizeMethod="resize"
            fadeDuration={180}
            onError={onError}
          />
        )
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
});
