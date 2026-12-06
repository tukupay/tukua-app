/**
 * Private pictures (learner, teacher and staff photos, faces) since 27 Nov 2026: the API serves
 * `/api/upload/local?bucket=<private bucket>&path=…` only to a signed-in user of the school in the path.
 * React Native's Image can send headers, so the picture is loaded from the school API with the desk token and the
 * school header (no object URL needed); when it is refused (401/403/404) Image's onError shows initials.
 * Same rules as shared/privateMedia.ts on the web and the Desk. Public pictures are left as they are.
 */
import { useEffect, useState } from 'react';
import type { ImageURISource } from 'react-native';
import { getDeskApiBaseUrl } from './localHost';
import { getDeskToken } from './deskApi';
import { resolveDisplayImageUri } from './resolveMediaUri';

export const PRIVATE_MEDIA_BUCKETS: ReadonlySet<string> = new Set([
  'student-photos',
  'teacher-photos',
  'staff-photos',
  'faces',
  'bank-statements',
  'school-kyc',
  'user-documents',
]);

/** Bucket of a stored `/upload/local?bucket=…&path=…` link when it is a private one, else null. */
export function privateBucketOf(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').trim();
  if (!/\/upload\/local\?/i.test(s)) return null;
  const m = /[?&]bucket=([^&#]+)/.exec(s);
  const p = /[?&]path=([^&#]+)/.exec(s);
  if (!m || !p) return null;
  let bucket = m[1];
  try {
    bucket = decodeURIComponent(bucket);
  } catch {
    /* keep */
  }
  return PRIVATE_MEDIA_BUCKETS.has(bucket) ? bucket : null;
}

/** Absolute address of a stored link against the school API base (`…/api`). */
export function apiMediaUrl(raw: string, apiBase: string): string {
  const s = raw.trim();
  if (/^https?:\/\//i.test(s)) return s;
  const base = apiBase.replace(/\/$/, '');
  if (s.startsWith('/api/')) return `${base}${s.replace(/^\/api/i, '')}`;
  return `${base.replace(/\/api$/i, '')}${s.startsWith('/') ? '' : '/'}${s}`;
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function schoolFromToken(token: string): string {
  try {
    const part = token.split('.')[1] || '';
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>;
    return String(json.school_id || '').trim();
  } catch {
    return '';
  }
}

/** Image source for a stored picture link: private ones carry the token; public ones are plain. Null: no picture. */
export function usePrivateImageSource(raw: string | null | undefined): ImageURISource | null {
  const link = String(raw ?? '').trim();
  const isPrivate = privateBucketOf(link) !== null;
  const [source, setSource] = useState<{ link: string; src: ImageURISource | null } | null>(null);

  useEffect(() => {
    if (!isPrivate) return undefined;
    let alive = true;
    void (async () => {
      const base = getDeskApiBaseUrl();
      const uri = apiMediaUrl(link, base);
      const headers: Record<string, string> = {};
      // The token only goes to the school API itself, never to another host named in a stored link.
      if (originOf(uri) === originOf(apiMediaUrl('/api/x', base))) {
        const token = await getDeskToken().catch(() => null);
        if (token) {
          headers.Authorization = `Bearer ${token}`;
          const school = schoolFromToken(token);
          if (school) headers['X-Desk-School-Id'] = school;
        }
      }
      if (alive) setSource({ link, src: { uri, headers } });
    })();
    return () => {
      alive = false;
    };
  }, [link, isPrivate]);

  if (!isPrivate) {
    const uri = resolveDisplayImageUri(link);
    return uri ? { uri } : null;
  }
  return source && source.link === link ? source.src : null;
}
