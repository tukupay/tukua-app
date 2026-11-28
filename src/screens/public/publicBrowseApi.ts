/**
 * What a signed-out visitor can browse (owner, 2026-11-29: public tabs like TukuPay's). Public Nest routes only;
 * no auth header is ever sent.
 *
 *   GET /platform/courses/catalog-page?limit=&offset=&order=catalog&q=   course catalog (public)
 *   GET /public/school-directory?q=&limit=                                school directory (public)
 *   GET /public/content-feed?limit=                                       featured videos (ASKED of the API; until
 *                                                                         it exists this answers 404 and the page
 *                                                                         shows a "sign up to watch" card instead)
 */
import { getNestApiBaseUrl } from '../../lib/localHost';
import { fetchWithTimeout, readJsonSafe } from '../../lib/apiHttp';

export type PublicCourse = {
  id: string;
  title: string;
  short_description: string | null;
  thumbnail_url: string | null;
  is_free: boolean;
  is_featured: boolean;
  price: number | null;
  organization_name: string | null;
  certifying_agency_name: string | null;
};

export type PublicVideo = { id: string; title: string; thumbnail_url: string | null; course_title: string | null };

export type PublicSchool = {
  name: string;
  slug: string;
  url: string | null;
  county: string | null;
  kind: string | null;
  tagline: string | null;
  logo: string | null;
  brand: string | null;
  published: boolean;
};

function base(): string {
  return getNestApiBaseUrl().replace(/\/+$/, '');
}

async function getPublic<T>(path: string, timeoutMs = 25_000): Promise<T | null> {
  try {
    const res = await fetchWithTimeout(`${base()}${path}`, { headers: { Accept: 'application/json' } }, timeoutMs);
    if (!res.ok) return null;
    const json: any = await readJsonSafe(res);
    if (!json || json.success === false || json.status === 'error') return null;
    return (json && typeof json === 'object' && 'data' in json ? json.data : json) as T;
  } catch {
    return null;
  }
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

function toCourse(r: Record<string, unknown>): PublicCourse | null {
  const id = str(r.id);
  const title = str(r.title);
  if (!id || !title) return null;
  const price = Number(r.price);
  return {
    id,
    title,
    short_description: str(r.short_description),
    thumbnail_url: str(r.thumbnail_url),
    is_free: r.is_free === true || (Number.isFinite(price) && price === 0),
    is_featured: r.is_featured === true,
    price: Number.isFinite(price) ? price : null,
    organization_name: str(r.organization_name),
    certifying_agency_name: str(r.certifying_agency_name),
  };
}

/**
 * Courses worth showing a visitor: the Tukua AI course first, then featured, then free ones. Empty when the
 * catalog cannot be reached.
 */
export async function fetchFeaturedCourses(limit = 10): Promise<PublicCourse[]> {
  const [ai, page] = await Promise.all([
    getPublic<{ items?: Record<string, unknown>[] }>('/platform/courses/catalog-page?limit=4&offset=0&order=catalog&q=tukua%20ai'),
    getPublic<{ items?: Record<string, unknown>[] }>('/platform/courses/catalog-page?limit=48&offset=0&order=catalog'),
  ]);
  const rows = [...(ai?.items ?? []), ...(page?.items ?? [])]
    .map(toCourse)
    .filter((c): c is PublicCourse => c != null);
  const seen = new Set<string>();
  const unique = rows.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
  const rank = (c: PublicCourse) =>
    (/^tukua ai\b/i.test(c.title) ? 0 : 10) + (c.is_featured ? 0 : 2) + (c.is_free ? 0 : 1);
  return unique.sort((a, b) => rank(a) - rank(b)).slice(0, limit);
}

/** Featured videos for visitors; [] while the API has no public feed (the page then shows a sign-up card). */
export async function fetchPublicVideos(limit = 8): Promise<PublicVideo[]> {
  const data = await getPublic<{ items?: Record<string, unknown>[] } | Record<string, unknown>[]>(
    `/public/content-feed?limit=${limit}`,
  );
  const list = Array.isArray(data) ? data : data?.items ?? [];
  return list
    .map((r) => {
      const id = str(r.id) ?? str(r.video_id);
      const title = str(r.title);
      if (!id || !title) return null;
      return { id, title, thumbnail_url: str(r.thumbnail_url) ?? str(r.thumbnail), course_title: str(r.course_title) };
    })
    .filter((v): v is PublicVideo => v != null);
}

/** The school directory (every listed school; `published` ones also take fees online). Throws on failure. */
export async function searchSchoolDirectory(q: string, limit = 30): Promise<PublicSchool[]> {
  const p = new URLSearchParams();
  if (q.trim()) p.set('q', q.trim());
  p.set('limit', String(limit));
  const data = await getPublic<{ schools?: Record<string, unknown>[] }>(`/public/school-directory?${p.toString()}`);
  if (!data) throw new Error('Could not load schools. Check your internet and try again.');
  return (data.schools ?? [])
    .map((r) => {
      const name = str(r.name);
      const slug = str(r.slug);
      if (!name || !slug) return null;
      return {
        name,
        slug,
        url: str(r.url),
        county: str(r.county),
        kind: str(r.kind),
        tagline: str(r.tagline),
        logo: str(r.logo),
        brand: str(r.brand),
        published: r.published === true,
      };
    })
    .filter((s): s is PublicSchool => s != null);
}
