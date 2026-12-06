/** Nest Desk API helpers for teacher persona native modules. */



import { deskFetch, getDeskActiveContext } from './deskApi';



export type DeskExam = {

  id: string;

  name?: string;

  term?: string;

  academic_year?: string;

  academicyear?: string;

  year?: string;

  marking_status?: string;

  exam_type?: string;

  class_name?: string;

  is_current?: boolean | number | null;

  start_date?: string | null;

  end_date?: string | null;

};



export type TeacherWorkload = {

  id?: string;

  teacher_id?: string;

  subject_id?: string;

  class_id?: string;

  subject_name?: string;

  subject_code?: string;

  class_name?: string;

  class_level?: string;

  lessons_per_week?: number;

};



export type MarksheetRow = {

  student_id?: string;

  student_name?: string;

  admission_number?: string;

  class_name?: string;

  total_marks?: number | string | null;

  mean_mark?: number | string | null;

  mean_grade?: string | null;

  rank_in_class?: number | string | null;

  rank_out_of_class?: number | string | null;

};



function unwrapList<T>(data: unknown, keys: string[]): T[] {

  if (Array.isArray(data)) return data as T[];

  if (data && typeof data === 'object') {

    const obj = data as Record<string, unknown>;

    for (const k of keys) {

      if (Array.isArray(obj[k])) return obj[k] as T[];

    }

  }

  return [];

}



/**
 * Short-lived GET cache: the dashboard hero, the teacher panel and the class-performance card read the same exams
 * and timetable at the same moment. One request is shared (in flight and for `ttlMs` after), keyed by path and the
 * active school. Failures are not kept.
 */
const getCache = new Map<string, { at: number; p: Promise<unknown> }>();
function cachedGet<T>(path: string, ttlMs = 30_000): Promise<T> {
  const key = `${getDeskActiveContext().schoolId ?? ''}|${path}`;
  const hit = getCache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.p as Promise<T>;
  const p = deskFetch<T>(path);
  getCache.set(key, { at: Date.now(), p });
  p.catch(() => getCache.delete(key));
  return p;
}

/** Drop cached reads (after saving marks, pull to refresh). */
export function clearTeacherReadCache() {
  getCache.clear();
}

export async function fetchTeacherExams(limit = 40) {
  const data = await cachedGet<{ exams?: DeskExam[]; items?: DeskExam[] }>(`/assessments/exams?limit=${limit}&page=1`);
  return unwrapList<DeskExam>(data, ['exams', 'items']);
}



/** One exam (GET /assessments/exams/:id); null when it cannot be read. */
export async function fetchExam(examId: string): Promise<DeskExam | null> {
  try {
    const data = await deskFetch<{ exam?: DeskExam } | DeskExam | null>(`/assessments/exams/${encodeURIComponent(examId)}`);
    if (!data || typeof data !== 'object') return null;
    const exam = 'exam' in data && data.exam ? data.exam : (data as DeskExam);
    return exam && (exam as DeskExam).id ? (exam as DeskExam) : null;
  } catch {
    return null;
  }
}

/** Workloads are read by several screens at once: one request per teacher per minute. */
const workloadCache = new Map<string, { at: number; p: Promise<TeacherWorkload[]> }>();

export async function fetchMyTeacherWorkloadsCached(teacherId: string): Promise<TeacherWorkload[]> {
  const hit = workloadCache.get(teacherId);
  if (hit && Date.now() - hit.at < 60_000) return hit.p;
  const p = fetchMyTeacherWorkloads(teacherId);
  workloadCache.set(teacherId, { at: Date.now(), p });
  p.catch(() => workloadCache.delete(teacherId));
  return p;
}

export async function fetchMyTeacherWorkloads(teacherId: string, limit = 100) {

  const params = new URLSearchParams({ limit: String(limit), page: '1', teacher_id: teacherId });

  const data = await deskFetch<{ workloads?: TeacherWorkload[] }>(

    `/teachers/workloads?${params}`,

  );

  return unwrapList<TeacherWorkload>(data, ['workloads']);

}



export async function fetchExamMarksheet(examId: string, classId?: string, limit = 80) {

  const params = new URLSearchParams({ limit: String(limit), page: '1' });

  if (classId) params.set('class_id', classId);

  return deskFetch<{

    rows?: MarksheetRow[];

    students?: MarksheetRow[];

    subjects?: Array<{ id?: string; name?: string; code?: string }>;

    exam?: DeskExam;

  }>(`/assessments/reports/exams/${encodeURIComponent(examId)}/marksheet?${params}`);

}



export async function fetchExamAggregates(examId: string, classId?: string) {
  const params = new URLSearchParams();
  if (classId) params.set('class_id', classId);
  const q = params.toString() ? `?${params}` : '';
  const data = await deskFetch<{
    aggregates?: Array<Record<string, unknown>>;
    class_subjects?: Array<Record<string, unknown>>;
    count?: number;
  } | null>(`/assessments/reports/exams/${encodeURIComponent(examId)}/aggregates${q}`);
  // The API answers { exam, class_subjects, level_subjects, scope_overall, narratives }: the per class ×
  // subject rows are what the Reports hub counts as "aggregate rows".
  const aggregates = unwrapList<Record<string, unknown>>(data, ['aggregates', 'class_subjects']);
  return { ...(data ?? {}), aggregates, count: aggregates.length };
}



export async function fetchTeacherStats() {

  return deskFetch<{ stats?: Record<string, unknown> }>('/teachers/stats/overview');

}



export async function fetchClasses(limit = 60) {

  const data = await deskFetch<{ classes?: Array<Record<string, unknown>> }>(

    `/classes?limit=${Math.min(Math.max(limit, 1), 100)}&page=1`,

  );

  return unwrapList<Record<string, unknown>>(data, ['classes']);

}



export async function fetchClassEnrollments(classId: string, limit = 100) {
  const capped = Math.min(Math.max(limit, 1), 100);
  const params = new URLSearchParams({ class_id: classId, limit: String(capped), page: '1' });
  const data = await deskFetch<{ enrollments?: Array<Record<string, unknown>> }>(
    `/classes/enrollments?${params}`,
  );
  const rows = unwrapList<Record<string, unknown>>(data, ['enrollments']);
  if (rows.length) return rows;
  // Many schools never fill academic_enrollments: each learner's class is on the student record.
  try {
    const students = await deskFetch<{ students?: Array<Record<string, unknown>> }>(
      `/students?${new URLSearchParams({ class_id: classId, limit: String(capped), page: '1' })}`,
    );
    return unwrapList<Record<string, unknown>>(students, ['students', 'items']).map((s) => ({
      ...s,
      student_id: s.student_id ?? s.id,
      admission_number: s.admission_number ?? s.student_number,
    }));
  } catch {
    return rows;
  }
}


export type AssessmentMarkRow = {
  id: string;
  exam_id?: string;
  student_id?: string;
  student_name?: string | null;
  admission_number?: string | null;
  class_id?: string | null;
  subject_id?: string | null;
  marks?: number | string | null;
  grade?: string | null;
  max_marks?: number | string | null;
};

export async function listAssessmentMarks(examId: string, classId?: string, subjectId?: string) {
  const params = new URLSearchParams();
  if (examId) params.set('exam_id', examId);
  if (classId) params.set('class_id', classId);
  if (subjectId) params.set('subject_id', subjectId);
  const data = await deskFetch<{ marks?: AssessmentMarkRow[] }>(
    `/assessments/marks?${params}`,
  );
  return unwrapList<AssessmentMarkRow>(data, ['marks']);
}

export type ScannedMarkRow = {
  admission_number?: string;
  student_name?: string;
  marks?: number | null;
  student_user_id?: string;
  mark_id?: string | null;
};

export async function analyzeMarksheetScan(body: {
  exam_id: string;
  class_id: string;
  subject_id: string;
  image_base64: string;
  max_marks?: number;
}) {
  return deskFetch<{
    exam_id: string;
    class_id: string;
    subject_id: string;
    subject_name?: string;
    max_marks: number;
    parsed_count: number;
    matched_count: number;
    rows: ScannedMarkRow[];
    // Reading a photo is one or two AI calls (a second model when the first sees no table): up to a minute.
  }>('/assessments/marks/scan-analyze', { method: 'POST', body, timeoutMs: 90_000 });
}

export async function saveMarksheetScan(body: {
  exam_id: string;
  subject_id: string;
  max_marks: number;
  rows: ScannedMarkRow[];
}) {
  return deskFetch<{ added: number; updated: number; failed: number; errors?: string[] }>(
    '/assessments/marks/scan-save',
    { method: 'POST', body },
  );
}

export async function generateExamMarks(examId: string) {
  return deskFetch<Record<string, unknown>>(
    `/assessments/marks/generate/${encodeURIComponent(examId)}`,
    { method: 'POST', body: {} },
  );
}

export async function patchAssessmentMark(
  markId: string,
  body: { marks?: number | null; grade?: string | null; max_marks?: number | null },
) {
  return deskFetch<{ mark?: AssessmentMarkRow }>(
    `/assessments/marks/${encodeURIComponent(markId)}`,
    { method: 'PATCH', body },
  );
}

export async function fetchTeacherTimetable(teacherId: string) {
  return cachedGet<{ entries?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> }>(
    `/timetable/teacher/${encodeURIComponent(teacherId)}`,
  );
}

export async function fetchClassTimetable(classId: string) {
  return deskFetch<{ entries?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> }>(
    `/timetable/class/${encodeURIComponent(classId)}`,
  );
}

export async function fetchClassTeacherClasses(teacherUserId: string) {
  // The API caps `limit` at 100 (120 answered 400).
  const data = await deskFetch<{ classes?: Array<Record<string, unknown>> }>('/classes?limit=100&page=1');
  const classes = unwrapList<Record<string, unknown>>(data, ['classes']);
  return classes.filter(
    (c) =>
      String(c.class_teacher_user_id ?? c.class_teacher_id ?? '') === teacherUserId,
  );
}

export async function fetchTeacherDisciplineIncidents() {
  return deskFetch<unknown>('/discipline/incidents?scope=mine');
}

export type MarksEntryStatusRow = {
  exam_id?: string;
  class_id?: string;
  class_name?: string;
  subject_id?: string;
  subject_name?: string;
  teacher_name?: string;
  teacher_id?: string;
  pending_count?: number;
  total_count?: number;
  entered_count?: number;
};

/**
 * Outstanding mark entry (class × subject rows with marks still to enter) for one exam — the latest
 * exam when none is given (the API requires `exam_id`; calling without it answered 400).
 */
export async function fetchMarksEntryStatus(examId?: string): Promise<{
  exam_id: string | null;
  rows: MarksEntryStatusRow[];
  items: MarksEntryStatusRow[];
}> {
  let id = (examId ?? '').trim();
  if (!id) {
    const exams = await fetchTeacherExams(5);
    id = String(exams[0]?.id ?? '').trim();
    if (!id) return { exam_id: null, rows: [], items: [] };
  }
  const data = await deskFetch<{ exam_id?: string; classes?: Array<Record<string, unknown>> } | null>(
    `/assessments/marks/entry-status?exam_id=${encodeURIComponent(id)}`,
  );
  const rows = unwrapList<Record<string, unknown>>(data, ['classes', 'rows', 'items'])
    .map((c) => ({
      exam_id: String(c.exam_id ?? id),
      class_id: c.class_id != null ? String(c.class_id) : undefined,
      class_name: c.class_name != null ? String(c.class_name) : undefined,
      subject_id: c.subject_id != null ? String(c.subject_id) : undefined,
      subject_name: c.subject_name != null ? String(c.subject_name) : undefined,
      teacher_name: c.teacher_name != null ? String(c.teacher_name) : undefined,
      pending_count: Number(c.pending_students ?? c.pending_count ?? 0) || 0,
      total_count: Number(c.total_students ?? c.total_count ?? 0) || 0,
      entered_count: Number(c.entered_students ?? c.entered_count ?? 0) || 0,
    }))
    .filter((r) => r.pending_count > 0);
  return { exam_id: id, rows, items: rows };
}

export async function searchDisciplineStudents(q: string) {
  const params = new URLSearchParams({ q: q.trim() });
  const data = await deskFetch<{ students?: Array<Record<string, unknown>> }>(
    `/discipline/students/search?${params}`,
  );
  return unwrapList<Record<string, unknown>>(data, ['students']);
}

export async function fetchDisciplineCategories() {
  const data = await deskFetch<{ categories?: Array<Record<string, unknown>>; count?: number }>(
    '/discipline/categories',
  );
  const list = unwrapList<Record<string, unknown>>(data, ['categories']);
  return list
    .map((c) => ({
      id: String(c.id ?? c.name ?? ''),
      name: String(c.name ?? c.title ?? c.id ?? 'Category'),
    }))
    .filter((c) => c.id && c.name);
}

export async function createDisciplineCase(body: Record<string, unknown>) {
  return deskFetch<Record<string, unknown>>('/discipline/cases/analyze', {
    method: 'POST',
    body,
  });
}

export type ScanMarkRow = {
  admission_number?: string;
  student_name?: string;
  marks?: number | null;
  student_user_id?: string;
  mark_id?: string | null;
};

export async function scanMarksheetAnalyze(body: {
  exam_id: string;
  class_id: string;
  subject_id: string;
  image_base64: string;
  max_marks?: number;
}) {
  // Reading a photo is one or two AI calls (a second model when the first sees no table): allow up to 90 s.
  return deskFetch<{
    exam_id?: string;
    class_id?: string;
    subject_id?: string;
    subject_name?: string;
    max_marks?: number;
    parsed_count?: number;
    matched_count?: number;
    rows?: ScanMarkRow[];
  }>('/assessments/marks/scan-analyze', { method: 'POST', body, timeoutMs: 90_000 });
}

export async function scanMarksheetSave(body: {
  exam_id: string;
  subject_id: string;
  max_marks?: number;
  rows: ScanMarkRow[];
}) {
  return deskFetch<{
    added?: number;
    updated?: number;
    failed?: number;
    errors?: string[];
  }>('/assessments/marks/scan-save', { method: 'POST', body });
}


// ─── Library (staff / librarian) ──────────────────────────────────────────────────────────────

export type LibraryLoanRow = {
  id?: string;
  book_title?: string | null;
  book_number?: string | null;
  book_cover_url?: string | null;
  status?: string | null;
  issued_at?: string | null;
  due_at?: string | null;
  returned_at?: string | null;
  borrower_name?: string | null;
  student_name?: string | null;
  student_number?: string | null;
  admission_number?: string | null;
  class_name?: string | null;
  days_late?: number | null;
};

/**
 * Library loans, one page at a time. A librarian or school leader gets the school's loans; anyone else
 * (a teacher, a learner) only their own. `status`: active (open + overdue) | overdue | returned.
 */
export async function fetchLibraryLoansPage(opts: { status?: string; page?: number; limit?: number; q?: string }) {
  const params = new URLSearchParams({ page: String(opts.page ?? 1), limit: String(opts.limit ?? 20) });
  if (opts.status) params.set('status', opts.status);
  if (opts.q?.trim()) params.set('q', opts.q.trim());
  const data = await deskFetch<{ loans?: LibraryLoanRow[]; total?: number; page?: number; limit?: number } | null>(
    `/library/loans?${params}`,
  );
  const loans = unwrapList<LibraryLoanRow>(data, ['loans', 'items']);
  const total = Number((data as { total?: number } | null)?.total);
  return { loans, total: Number.isFinite(total) ? total : loans.length };
}

/** Librarian dashboard counters (GET /library/dashboard); null when the account cannot see it. */
export async function fetchLibraryDashboard(): Promise<Record<string, unknown> | null> {
  try {
    const data = await deskFetch<Record<string, unknown> | null>('/library/dashboard');
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

/** The exam a teacher most likely means: the current one, else the newest still open for marking, else the first. */
export function pickDefaultExam<T extends { id: string; marking_status?: string; is_current?: unknown }>(exams: T[]): T | null {
  return (
    exams.find((e) => e.is_current === true || e.is_current === 1) ??
    exams.find((e) => String(e.marking_status ?? '').toLowerCase() === 'open') ??
    exams[0] ??
    null
  );
}

/** Mark entry status for one exam: every class × subject row (done ones too), for progress bars. */
export async function fetchMarksEntryStatusAll(examId: string): Promise<MarksEntryStatusRow[]> {
  const data = await deskFetch<{ exam_id?: string; classes?: Array<Record<string, unknown>> } | null>(
    `/assessments/marks/entry-status?exam_id=${encodeURIComponent(examId)}`,
  );
  return unwrapList<Record<string, unknown>>(data, ['classes', 'rows', 'items']).map((c) => {
    const total = Number(c.total_students ?? c.total_count ?? 0) || 0;
    const entered = Number(c.entered_students ?? c.entered_count ?? 0) || 0;
    const pending = Number(c.pending_students ?? c.pending_count ?? Math.max(0, total - entered)) || 0;
    return {
      exam_id: String(c.exam_id ?? examId),
      class_id: c.class_id != null ? String(c.class_id) : undefined,
      class_name: c.class_name != null ? String(c.class_name) : undefined,
      subject_id: c.subject_id != null ? String(c.subject_id) : undefined,
      subject_name: c.subject_name != null ? String(c.subject_name) : undefined,
      teacher_name: c.teacher_name != null && c.teacher_name !== '—' ? String(c.teacher_name) : undefined,
      teacher_id: c.teacher_id != null ? String(c.teacher_id) : undefined,
      pending_count: pending,
      total_count: total,
      entered_count: entered,
    };
  });
}

// ─── Teacher marks: exam slots (class × subject the teacher marks) ───────────────────────────────

/** One class × subject a teacher marks on an exam, with how far entry is. */
export type ExamSlot = {
  key: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  total: number;
  entered: number;
  pending: number;
  /** false when the slot comes only from the teacher's workload (no mark rows seeded yet). */
  seeded: boolean;
};

export function examSlotKey(classId: string, subjectId: string): string {
  return `${classId}|${subjectId}`;
}

/** Display name for an exam: its name, else term · year. */
export function examDisplayName(e: DeskExam): string {
  return e.name || [e.term, e.academic_year ?? e.academicyear ?? e.year].filter(Boolean).join(' · ') || 'Exam';
}

export function isExamClosed(e: DeskExam): boolean {
  return String(e.marking_status ?? '').toLowerCase() === 'closed';
}

export function isExamCurrent(e: DeskExam): boolean {
  return e.is_current === true || e.is_current === 1;
}

/** Current exam first, then exams still open for marking, closed ones last (list order kept inside each group). */
export function sortExamsForMarking<T extends DeskExam>(exams: T[]): T[] {
  const rank = (e: DeskExam) => (isExamCurrent(e) ? 0 : isExamClosed(e) ? 2 : 1);
  return exams
    .map((e, i) => ({ e, i }))
    .sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i)
    .map((x) => x.e);
}

/**
 * The class × subject slots this teacher marks on one exam. The server's entry status is already limited to the
 * signed-in teacher's own mark rows (the school office sees every row); the teacher's workload adds the slots
 * whose mark rows are not seeded yet. A school leader with no workload gets the entry-status rows only.
 */
export async function fetchMyExamSlots(
  examId: string,
  teacherId: string,
  opts: { onlyMine?: boolean } = {},
): Promise<ExamSlot[]> {
  const [status, workloads] = await Promise.all([
    fetchMarksEntryStatusAll(examId).catch(() => [] as MarksEntryStatusRow[]),
    teacherId ? fetchMyTeacherWorkloadsCached(teacherId).catch(() => [] as TeacherWorkload[]) : Promise.resolve([] as TeacherWorkload[]),
  ]);
  const map = new Map<string, ExamSlot>();
  // A school leader on the teacher hat sees every row from the server: keep only the classes × subjects on their own
  // workload (or rows filed under them). With no workload at all, nothing is narrowed (the server already limits it).
  const mineKeys = new Set(
    workloads.filter((w) => w.class_id && w.subject_id).map((w) => examSlotKey(String(w.class_id), String(w.subject_id))),
  );
  const narrow = Boolean(opts.onlyMine) && mineKeys.size > 0;
  for (const r of status) {
    if (!r.class_id || !r.subject_id) continue;
    const key = examSlotKey(r.class_id, r.subject_id);
    if (narrow && !mineKeys.has(key) && !(r.teacher_id && teacherId && r.teacher_id === teacherId)) continue;
    map.set(key, {
      key,
      classId: r.class_id,
      className: r.class_name || 'Class',
      subjectId: r.subject_id,
      subjectName: r.subject_name || 'Subject',
      total: r.total_count ?? 0,
      entered: r.entered_count ?? 0,
      pending: r.pending_count ?? 0,
      seeded: true,
    });
  }
  for (const w of workloads) {
    if (!w.class_id || !w.subject_id) continue;
    const key = examSlotKey(w.class_id, w.subject_id);
    if (map.has(key)) continue;
    map.set(key, {
      key,
      classId: w.class_id,
      className: w.class_name || 'Class',
      subjectId: w.subject_id,
      subjectName: w.subject_name || w.subject_code || 'Subject',
      total: 0,
      entered: 0,
      pending: 0,
      seeded: false,
    });
  }
  return [...map.values()].sort(
    (a, b) => a.className.localeCompare(b.className) || a.subjectName.localeCompare(b.subjectName),
  );
}

// ─── Timetable periods ───────────────────────────────────────────────────────────────────────────

export type TimetablePeriod = {
  id: string;
  name?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  sort_order?: number | null;
  is_break?: boolean | number | null;
};

/** The school's active periods in order (GET /timetable/periods); [] when the account cannot read them. */
export async function fetchTimetablePeriods(): Promise<TimetablePeriod[]> {
  try {
    const data = await deskFetch<{ periods?: TimetablePeriod[] } | null>('/timetable/periods');
    return unwrapList<TimetablePeriod>(data, ['periods', 'items']);
  } catch {
    return [];
  }
}

// ─── Timetable names ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /timetable/teacher/:id and /timetable/class/:id answer ids only (class_id, class_ids, subject_id, classroom_id,
 * teacher_id, group_name) plus the period's name and times; the learner's /students/me/timetable has the names. These
 * maps turn the ids into names on the phone (owner, 6 Dec 2026: "each lesson must show which class and subject").
 */
export type TimetableNames = {
  classes: Map<string, string>;
  subjects: Map<string, string>;
  rooms: Map<string, string>;
  teachers: Map<string, string>;
};

function str(v: unknown): string {
  return v == null ? '' : String(v).trim();
}

/**
 * Reads the school's classes, subjects and rooms (and the teacher's workloads, which carry class and subject names;
 * and the staff list when `withTeachers`) side by side. Each list that fails is left empty: the lesson then shows
 * what it has.
 */
/** Every row of a school list, 100 per page (the API refuses limit > 100), at most 20 pages. */
async function cachedGetAllPages(path: string, keys: string[]): Promise<Record<string, unknown>[]> {
  const PAGE = 100;
  const all: Record<string, unknown>[] = [];
  for (let page = 1; page <= 20; page++) {
    const rows = unwrapList<Record<string, unknown>>(await cachedGet<unknown>(`${path}?limit=${PAGE}&page=${page}`, 120_000), keys);
    all.push(...rows);
    if (rows.length < PAGE) break;
  }
  return all;
}

export async function fetchTimetableNames(opts: { teacherId?: string; withTeachers?: boolean } = {}): Promise<TimetableNames> {
  const [classes, subjects, rooms, workloads, teachers] = await Promise.allSettled([
    cachedGetAllPages('/classes', ['classes', 'items']),
    cachedGetAllPages('/subjects', ['subjects', 'items']),
    cachedGetAllPages('/classrooms', ['classrooms', 'items']),
    opts.teacherId ? fetchMyTeacherWorkloadsCached(opts.teacherId) : Promise.resolve([] as TeacherWorkload[]),
    opts.withTeachers ? cachedGetAllPages('/teachers', ['teachers', 'items']) : Promise.resolve([]),
  ]);
  const out: TimetableNames = { classes: new Map(), subjects: new Map(), rooms: new Map(), teachers: new Map() };
  const rows = (r: PromiseSettledResult<Record<string, unknown>[]>, _keys: string[]) => (r.status === 'fulfilled' ? r.value : []);

  for (const w of workloads.status === 'fulfilled' ? workloads.value : []) {
    if (w.class_id && w.class_name) out.classes.set(String(w.class_id), String(w.class_name));
    if (w.subject_id && (w.subject_name || w.subject_code)) out.subjects.set(String(w.subject_id), String(w.subject_name || w.subject_code));
  }
  for (const c of rows(classes, ['classes', 'items'])) {
    const id = str(c.id);
    const name = [str(c.name), str(c.section)].filter(Boolean).join(' ') || str(c.short_form) || str(c.class_name);
    if (id && name) out.classes.set(id, name);
  }
  for (const s of rows(subjects, ['subjects', 'items'])) {
    const id = str(s.id);
    const name = str(s.name) || str(s.code);
    if (id && name && !out.subjects.has(id)) out.subjects.set(id, name);
  }
  for (const r of rows(rooms, ['classrooms', 'items'])) {
    const id = str(r.id);
    const name = str(r.name) || str(r.code);
    if (id && name) out.rooms.set(id, name);
  }
  for (const t of rows(teachers, ['teachers', 'items'])) {
    const name = str(t.full_name) || [str(t.first_name), str(t.last_name)].filter(Boolean).join(' ');
    if (!name) continue;
    for (const k of [t.id, t.user_id]) if (str(k)) out.teachers.set(str(k), name);
  }
  return out;
}

/** Fills subject_name, class_name, classroom_name and teacher_name from the maps where the entry lacks them. */
export function nameTimetableEntries<T extends Record<string, unknown>>(entries: T[], names: TimetableNames): T[] {
  return entries.map((e) => {
    const out: Record<string, unknown> = { ...e };
    if (!str(e.subject_name)) {
      const n = names.subjects.get(str(e.subject_id));
      if (n) out.subject_name = n;
    }
    if (!str(e.class_name)) {
      const ids = Array.isArray(e.class_ids) && e.class_ids.length ? (e.class_ids as unknown[]).map(str) : [str(e.class_id)];
      const list = ids.map((id) => names.classes.get(id)).filter((n): n is string => !!n);
      if (list.length) {
        const group = str(e.group_name);
        out.class_name = list.join(' + ') + (group ? ` (${group})` : '');
      }
    }
    if (!str(e.classroom_name) && !str(e.room)) {
      const n = names.rooms.get(str(e.classroom_id));
      if (n) out.classroom_name = n;
    }
    if (!str(e.teacher_name)) {
      const n = names.teachers.get(str(e.teacher_id));
      if (n) out.teacher_name = n;
    }
    return out as T;
  });
}
