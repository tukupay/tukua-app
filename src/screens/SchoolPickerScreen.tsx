import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useDeskAuth } from '../context/DeskAuthContext';
import { LinkedStudent, UserSchool } from '../lib/orgRoles';
import { deskRoleLabel, mapRoleToMobileHat } from '../lib/deskRoles';
import { Colors } from '../theme/yana';
import { ThemedBackdrop, CARD, CARD_SURFACE } from '../components/theme/ThemedPage';
import { rgba } from '../theme/color';
import { useAppTheme } from '../context/AppThemeContext';
import { useBottomBarSpace } from '../components/navigation/useBottomBarSpace';
import { floatingHeaderInset } from '../constants/layout';
import { ProfileAvatar } from '../components/navigation/ProfileAvatar';
import { deskFetch, ensureNestDeskSession } from '../lib/deskApi';
import { log } from '../lib/logger';
import {
  createJoinRequest,
  listMyJoinRequests,
  searchJoinSchools,
  searchJoinStudents,
  type JoinSchoolHit,
  type JoinStudentHit,
  type MyJoinRequestHit,
} from '../lib/joinRequestApi';
import { useDialog } from '../context/DialogContext';
import { SafeRemoteImage } from '../components/SafeRemoteImage';
import { Loader } from '../components/ui/Loader';

type DeskChild = {
  student_id?: string;
  admission_number?: string | null;
  full_name?: string;
  class_name?: string | null;
  relationship?: string | null;
  avatar_url?: string | null;
  photo_url?: string | null;
};

type DisplayStudent = LinkedStudent & {
  className?: string | null;
};

type CardDensity = 'comfy' | 'normal' | 'tight';
type AddJoinRole = 'parent' | 'student' | 'teacher' | 'staff' | 'security';
type AddStep = 0 | 1 | 2;

const ADD_ROLE_OPTIONS: Array<{
  id: AddJoinRole;
  title: string;
  hint: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  { id: 'parent', title: 'Parent / guardian', hint: 'Link a child at a school', icon: 'people' },
  { id: 'student', title: 'Student', hint: 'Join as a learner — can be another school', icon: 'school' },
  { id: 'teacher', title: 'Teacher', hint: 'Teach at this or another school', icon: 'book' },
  { id: 'security', title: 'Security', hint: 'Gate / campus security', icon: 'shield-checkmark' },
  { id: 'staff', title: 'Staff', hint: 'Accountant, librarian, and other roles', icon: 'briefcase' },
];

/** Rows of the add-role list: schools (step 0), role options (step 1), students (step 2). */
type AddListItem = JoinSchoolHit | (typeof ADD_ROLE_OPTIONS)[number] | JoinStudentHit;

const HERO_GREEN = '#15411D';
const PICKER_LOAD_TIMEOUT_MS = 8000;

function roleIcon(role: string): keyof typeof Ionicons.glyphMap {
  const r = role.toLowerCase();
  if (r === 'parent') return 'people';
  if (r === 'student') return 'person';
  if (r === 'teacher') return 'school';
  if (r === 'security') return 'shield-checkmark';
  if (r === 'finance_officer' || r === 'accountant' || r === 'bursar') return 'wallet';
  return 'briefcase';
}

/** "a parent", "an accountant", "the principal", "security" — the role as a person, in plain words. */
function rolePhrase(role: string): string {
  const r = role.toLowerCase().trim().replace(/\s+/g, '_');
  const hat = mapRoleToMobileHat(r);
  if (hat === 'security' || r === 'security') return 'security';
  if (r === 'principal' || r === 'deputy_principal' || r === 'deputy') {
    return `the ${r === 'principal' ? 'principal' : 'deputy principal'}`;
  }
  if (r === 'school_admin' || r === 'org_admin' || r === 'admin') return 'a school admin';
  const label = deskRoleLabel(r).toLowerCase();
  return /^[aeiou]/.test(label) ? `an ${label}` : `a ${label}`;
}

const COURSE_LEARNER_SENTENCE = 'You are a learner here (courses)';

/**
 * "You are a parent in this school" · "You are a teacher and a parent in this school". With
 * `courseLearner` (the learner role there came only from a course, no school record):
 * "You are a learner here (courses)", or "You are a parent in this school, and a learner here (courses)".
 */
export function schoolRoleSentence(
  roles: string[] | null | undefined,
  opts?: { courseLearner?: boolean },
): string | null {
  const phrases: string[] = [];
  let learner = false;
  for (const role of roles ?? []) {
    if (!role || role.toLowerCase() === 'individual') continue;
    if (opts?.courseLearner && mapRoleToMobileHat(role.toLowerCase().trim()) === 'student') {
      learner = true;
      continue;
    }
    const p = rolePhrase(role);
    if (!phrases.includes(p)) phrases.push(p);
  }
  if (!phrases.length) return learner ? COURSE_LEARNER_SENTENCE : null;
  const list =
    phrases.length === 1
      ? phrases[0]
      : `${phrases.slice(0, -1).join(', ')} and ${phrases[phrases.length - 1]}`;
  const sentence = `You are ${list} in this school`;
  return learner ? `${sentence}, and a learner here (courses)` : sentence;
}

/** What opening the school as this role gives you (role step). */
function roleBlurb(role: string, opts?: { courseLearner?: boolean }): string {
  const hat = mapRoleToMobileHat(role.toLowerCase());
  if (hat === 'student' && opts?.courseLearner) return 'Your courses, Tukua AI and learning';
  if (hat === 'parent') return 'Fees, results, attendance and transport for your child';
  if (hat === 'student') return 'Assignments, timetable, grades and courses';
  if (hat === 'teacher') return 'Timetable, marks, class lists and reports';
  if (hat === 'security') return 'Gate attendance, trips and boarding';
  if (hat === 'school_admin') return 'Approvals, students, staff and accounts';
  return 'Open the school with this role';
}

/** White card in the dashboard style; the selected one gets the theme's yellow edge. */
function PickCard({
  selected = false,
  style,
  children,
}: {
  selected?: boolean;
  style?: object;
  children?: React.ReactNode;
}) {
  const { palette } = useAppTheme();
  return (
    <View
      style={[
        CARD_SURFACE,
        style,
        selected ? { borderColor: palette.secondary, borderWidth: 1.5 } : null,
      ]}>
      {children}
    </View>
  );
}

/**
 * "Choose a school" groups (owner, 5 Dec 2026): approved roles first, then "Waiting for approval" — memberships
 * whose status is not active, and join requests the school has not approved yet.
 */
const MEMBERSHIP_OK = new Set(['active', 'approved', 'accepted']);
const REQUEST_DONE = new Set(['approved', 'accepted', 'active', 'cancelled', 'canceled', 'withdrawn']);

function membershipWaiting(school: UserSchool): boolean {
  const st = String(school.membershipStatus ?? '').trim().toLowerCase();
  return !!st && !MEMBERSHIP_OK.has(st);
}

/** Only a parent here, with no child linked yet: the school answers 403 to the parent views until it links one. */
function parentWithoutChild(school: UserSchool): boolean {
  const hats = (school.roles ?? []).map((r) => mapRoleToMobileHat(r)).filter(Boolean);
  return hats.length > 0 && hats.every((h) => h === 'parent') && (school.students ?? []).length === 0;
}

/** Badge for a school in "Waiting for approval / incomplete", or null when it is approved and ready. */
function schoolWaitingLabel(school: UserSchool): string | null {
  if (membershipWaiting(school)) return waitingStatusLabel(school.membershipStatus);
  if (parentWithoutChild(school)) return 'No child linked';
  return null;
}

function waitingStatusLabel(status: string | null | undefined): string {
  const st = String(status ?? '').trim().toLowerCase();
  if (st === 'rejected' || st === 'declined') return 'Not approved';
  if (st === 'incomplete' || st === 'draft' || st === 'invited' || st === 'awaiting_payment') return 'Incomplete';
  if (st === 'suspended' || st === 'inactive' || st === 'disabled') return 'Inactive';
  return 'Waiting for approval';
}

type SchoolListRow =
  | { kind: 'header'; key: string; title: string }
  | { kind: 'school'; key: string; school: UserSchool; waiting: boolean }
  | { kind: 'request'; key: string; request: MyJoinRequestHit };

function densityForCount(count: number): CardDensity {
  if (count >= 6) return 'tight';
  if (count >= 4) return 'normal';
  return 'comfy';
}

function enrichFromDesk(student: LinkedStudent, deskKids: DeskChild[]): DisplayStudent {
  if (!deskKids.length) return student;
  const adm = student.admissionNumber?.trim().toLowerCase();
  const name = student.name.trim().toLowerCase();
  const hit =
    deskKids.find((c) => c.student_id && c.student_id === student.id) ||
    deskKids.find(
      (c) =>
        adm &&
        c.admission_number &&
        String(c.admission_number).trim().toLowerCase() === adm,
    ) ||
    deskKids.find((c) => c.full_name && c.full_name.trim().toLowerCase() === name);

  if (!hit) return student;
  const photo = hit.avatar_url || hit.photo_url || null;
  return {
    ...student,
    name: hit.full_name?.trim() || student.name,
    admissionNumber: hit.admission_number || student.admissionNumber || null,
    relationship: hit.relationship || student.relationship || null,
    className: hit.class_name || student.className || null,
    avatarUrl: photo || student.avatarUrl || null,
  };
}

/** Prefer Desk children rows when Nest returned richer details (name + class). */
function mergePickerStudents(
  linked: LinkedStudent[],
  deskKids: DeskChild[],
  schools: UserSchool[],
): DisplayStudent[] {
  if (deskKids.length > 0) {
    const byId = new Map(linked.map((s) => [s.id, s]));
    const byAdm = new Map(
      linked
        .filter((s) => s.admissionNumber)
        .map((s) => [String(s.admissionNumber).trim().toLowerCase(), s]),
    );
    const defaultSchool = schools[0];
    const out: DisplayStudent[] = [];
    const seen = new Set<string>();

    for (const c of deskKids) {
      const sid = String(c.student_id ?? '');
      const adm = c.admission_number ? String(c.admission_number).trim().toLowerCase() : '';
      const org = (sid && byId.get(sid)) || (adm && byAdm.get(adm)) || null;
      const school =
        (org && schools.find((s) => s.id === org.schoolId)) ||
        schools.find((sch) => (sch.students ?? []).some((st) => st.id === sid)) ||
        defaultSchool;
      if (!school) continue;
      const id = sid || org?.id || `desk-${adm || out.length}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        key: `${school.id}:${id}`,
        id,
        name: c.full_name?.trim() || org?.name || 'Student',
        admissionNumber: c.admission_number ?? org?.admissionNumber ?? null,
        relationship: c.relationship ?? org?.relationship ?? null,
        className: c.class_name ?? org?.className ?? null,
        avatarUrl: c.avatar_url || c.photo_url || org?.avatarUrl || null,
        schoolId: school.id,
        schoolName: school.name,
        schoolLogoUrl: school.logoUrl,
        schoolRoles: school.roles,
      });
    }

    for (const s of linked) {
      if (seen.has(s.id)) continue;
      out.push(enrichFromDesk(s, deskKids));
      seen.add(s.id);
    }
    return out;
  }

  return linked.map((s) => enrichFromDesk(s, deskKids));
}

/** Full-screen loader — never flash Chat or a half-ready picker underneath. */
export function ContextPickLoader({ message = 'Preparing your school…' }: { message?: string }) {
  // Stop above the floating tab bar so the tabs stay usable and nothing hides under them.
  const tabReserve = useBottomBarSpace();
  return (
    <View style={[styles.root, { bottom: tabReserve }]}>
      <ThemedBackdrop />
      <View style={styles.loaderWrap}>
        <Loader />
        <Text style={styles.loaderText}>{message}</Text>
      </View>
    </View>
  );
}

function PickerLoadError({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry?: () => void;
}) {
  // Stop above the floating tab bar so the tabs stay usable and nothing hides under them.
  const tabReserve = useBottomBarSpace();
  return (
    <View style={[styles.root, { bottom: tabReserve }]}>
      <ThemedBackdrop />
      <View style={[styles.loaderWrap, styles.errorWrap]}>
        <Ionicons name="cloud-offline-outline" size={36} color={HERO_GREEN} />
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.waitHint}>{message}</Text>
        {onRetry ? (
          <Pressable style={styles.addStudentBtn} onPress={onRetry} accessibilityRole="button">
            <Text style={styles.addStudentBtnText}>Try again</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function SchoolPickerScreen() {
  const insets = useSafeAreaInsets();
  const {
    schools,
    linkedStudents,
    selectStudent,
    selectSchool,
    selectRole,
    skipSchoolPick,
    backInPicker,
    refreshSchools,
    schoolsReady,
    selectedStudentId,
    selectedSchoolId,
    selectedSchool,
    selectedRole,
    deskToken,
    pickerMode,
    schoolRoleOptions,
    courseOnlySchoolIds,
  } = useDeskAuth();
  const isCourseLearnerAt = useCallback(
    (schoolId: string | null | undefined) => Boolean(schoolId && courseOnlySchoolIds.includes(schoolId)),
    [courseOnlySchoolIds],
  );

  const [deskChildren, setDeskChildren] = useState<DeskChild[]>([]);
  const [deskKidsFetched, setDeskKidsFetched] = useState(false);
  const { showDialog } = useDialog();
  const { palette } = useAppTheme();
  // The picker overlays the tabs; stop above the floating tab bar (it overlapped the list footer).
  const tabReserve = useBottomBarSpace();

  /** Inline “Add role / school” — school first, then role at that school. */
  const [addOpen, setAddOpen] = useState(false);
  const [addStep, setAddStep] = useState<AddStep>(0);
  const [addRole, setAddRole] = useState<AddJoinRole | null>(null);
  /** Only the row being submitted shows a spinner. */
  const [pendingJoinKey, setPendingJoinKey] = useState<string | null>(null);
  const [schoolQuery, setSchoolQuery] = useState('');
  const [studentQuery, setStudentQuery] = useState('');
  /** Filter already-linked schools / students when switching context. */
  const [pickerFilter, setPickerFilter] = useState('');
  const [schoolHits, setSchoolHits] = useState<JoinSchoolHit[]>([]);
  const [studentHits, setStudentHits] = useState<JoinStudentHit[]>([]);
  const [joinedSchool, setJoinedSchool] = useState<JoinSchoolHit | null>(null);
  const [classOrCourse, setClassOrCourse] = useState('');
  const [searchingSchools, setSearchingSchools] = useState(false);
  const [searchingStudents, setSearchingStudents] = useState(false);
  const [submittingJoin, setSubmittingJoin] = useState(false);
  const [pickerTimedOut, setPickerTimedOut] = useState(false);
  const schoolSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const studentSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const roleMode = pickerMode === 'role' && schoolRoleOptions.length > 1;
  const studentList = useMemo(() => {
    if (!selectedSchoolId) return linkedStudents;
    return linkedStudents.filter((s) => s.schoolId === selectedSchoolId);
  }, [linkedStudents, selectedSchoolId]);
  // Parent student step — include empty list so Add CTA + waiting message stay visible.
  const showStudentMode = pickerMode === 'student';
  const density = densityForCount(
    roleMode
      ? schoolRoleOptions.length
      : showStudentMode
        ? Math.max(studentList.length, 1)
        : schools.length,
  );
  const canGoBack =
    (pickerMode === 'role' && schools.length > 1) ||
    (pickerMode === 'student' && (schools.length > 1 || schoolRoleOptions.length > 1));

  // Android / system back — same as on-screen Back (add-role steps + picker).
  useEffect(() => {
    const onHardwareBack = () => {
      if (addOpen) {
        if (addStep === 2) {
          setAddStep(1);
          setAddRole(null);
          setStudentQuery('');
          setStudentHits([]);
          return true;
        }
        if (addStep === 1) {
          setAddStep(0);
          setAddRole(null);
          return true;
        }
        setAddOpen(false);
        setAddStep(0);
        setAddRole(null);
        setJoinedSchool(null);
        setPendingJoinKey(null);
        setSchoolQuery('');
        setSchoolHits([]);
        setStudentQuery('');
        setStudentHits([]);
        return true;
      }
      if (canGoBack) {
        void backInPicker();
        return true;
      }
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onHardwareBack);
    return () => sub.remove();
  }, [addOpen, addStep, canGoBack, backInPicker]);

  useEffect(() => {
    if (!showStudentMode || !deskToken) {
      setDeskChildren([]);
      setDeskKidsFetched(true);
      return;
    }
    let cancelled = false;
    setDeskKidsFetched(false);
    void (async () => {
      try {
        // Session restore may have platform JWT only — Nest desk reconnect first.
        await ensureNestDeskSession();
        if (cancelled) return;
        const data = await deskFetch<{ children?: DeskChild[] }>('/parents/me/children', { expectStatus: [403] });
        if (!cancelled) {
          const kids = Array.isArray(data?.children) ? data.children : [];
          setDeskChildren(kids);
          log.info('StudentPicker', 'desk children loaded', { count: kids.length });
        }
      } catch (e) {
        // 403: a parent role here with no child linked yet (or not approved): the empty state explains it.
        if ((e as { statusCode?: number })?.statusCode === 403) log.info('StudentPicker', 'no child linked at this school');
        else log.warn('StudentPicker', 'desk children details unavailable', String(e));
        if (!cancelled) setDeskChildren([]);
      } finally {
        if (!cancelled) setDeskKidsFetched(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showStudentMode, deskToken]);

  const displayStudents = useMemo(
    () => mergePickerStudents(studentList, deskChildren, schools),
    [studentList, deskChildren, schools],
  );

  const showPickerLoader =
    !schoolsReady ||
    (showStudentMode && !!deskToken && !deskKidsFetched) ||
    (pickerMode === 'role' && schoolRoleOptions.length <= 1 && schools.length <= 1) ||
    (showStudentMode && !addOpen && displayStudents.length === 1);

  useEffect(() => {
    if (!showPickerLoader) {
      setPickerTimedOut(false);
      return;
    }
    const timer = setTimeout(() => setPickerTimedOut(true), PICKER_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [showPickerLoader]);

  /** Join requests the school has not approved yet (shown under "Waiting for approval"). */
  const [myRequests, setMyRequests] = useState<MyJoinRequestHit[]>([]);
  useEffect(() => {
    if (pickerMode === 'role' || pickerMode === 'student') return;
    let alive = true;
    void listMyJoinRequests()
      .then((r) => {
        if (alive) setMyRequests(Array.isArray(r?.requests) ? r.requests : []);
      })
      .catch((e) => log.warn('SchoolPicker', 'join requests failed', e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [pickerMode, schools.length]);

  const filteredSchools = useMemo(() => {
    const q = pickerFilter.trim().toLowerCase();
    if (!q) return schools;
    return schools.filter((s) => {
      const roles = (s.roles ?? []).join(' ').toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        String((s as { code?: string }).code || '').toLowerCase().includes(q) ||
        roles.includes(q)
      );
    });
  }, [schools, pickerFilter]);

  /** Approved first, then "Waiting for approval / incomplete" (memberships not active + open join requests). */
  const schoolRows = useMemo<SchoolListRow[]>(() => {
    const q = pickerFilter.trim().toLowerCase();
    const approved = filteredSchools.filter((sch) => !schoolWaitingLabel(sch));
    const waitingSchools = filteredSchools.filter((sch) => !!schoolWaitingLabel(sch));
    const approvedIds = new Set(approved.map((sch) => sch.id));
    const seen = new Set<string>();
    const requests = myRequests.filter((r) => {
      const st = String(r.status ?? '').toLowerCase();
      if (REQUEST_DONE.has(st)) return false;
      const role = mapRoleToMobileHat(String(r.role_slug || ''));
      const at = schools.find((sch) => sch.id === r.school_id);
      // Already holds this role there (approved): nothing to wait for.
      if (approvedIds.has(r.school_id) && at && (at.roles ?? []).some((x) => mapRoleToMobileHat(x) === role)) return false;
      const k = `${r.school_id}:${role}:${r.target_student_id ?? ''}`;
      if (seen.has(k)) return false;
      seen.add(k);
      if (!q) return true;
      return (
        String(r.school_name || '').toLowerCase().includes(q) || String(r.role_slug || '').toLowerCase().includes(q)
      );
    });
    const waitingCount = waitingSchools.length + requests.length;
    const rows: SchoolListRow[] = [];
    if (waitingCount && approved.length) rows.push({ kind: 'header', key: 'h:approved', title: 'Approved' });
    for (const sch of approved) rows.push({ kind: 'school', key: `s:${sch.id}`, school: sch, waiting: false });
    if (waitingCount) rows.push({ kind: 'header', key: 'h:waiting', title: 'Waiting for approval / incomplete' });
    for (const sch of waitingSchools) rows.push({ kind: 'school', key: `w:${sch.id}`, school: sch, waiting: true });
    for (const r of requests) rows.push({ kind: 'request', key: `r:${r.id}`, request: r });
    return rows;
  }, [filteredSchools, myRequests, pickerFilter, schools]);

  const filteredDisplayStudents = useMemo(() => {
    const q = pickerFilter.trim().toLowerCase();
    if (!q) return displayStudents;
    return displayStudents.filter((s) => {
      return (
        s.name.toLowerCase().includes(q) ||
        String(s.admissionNumber || '').toLowerCase().includes(q) ||
        String(s.schoolName || '').toLowerCase().includes(q) ||
        String((s as DisplayStudent).className || '').toLowerCase().includes(q)
      );
    });
  }, [displayStudents, pickerFilter]);

  // One role only → skip picker.
  useEffect(() => {
    if (!schoolsReady || !roleMode) return;
    if (schoolRoleOptions.length === 1) {
      void selectRole(schoolRoleOptions[0]);
    }
  }, [schoolsReady, roleMode, schoolRoleOptions, selectRole]);

  // One student only → skip picker (go straight through to Chat / dashboard).
  // Zero students → stay on this screen so parent can add a role / student.
  useEffect(() => {
    if (!schoolsReady) return;
    if (showStudentMode && !deskKidsFetched) return;
    if (!showStudentMode) return;
    if (addOpen) return;
    if (displayStudents.length === 1) {
      void selectStudent(displayStudents[0]);
    }
  }, [schoolsReady, showStudentMode, deskKidsFetched, displayStudents, selectStudent, addOpen]);

  useEffect(() => {
    if (!addOpen || addStep !== 0) return;
    if (schoolSearchTimer.current) clearTimeout(schoolSearchTimer.current);
    const q = schoolQuery.trim();
    if (q.length < 2) {
      setSchoolHits([]);
      setSearchingSchools(false);
      return;
    }
    setSearchingSchools(true);
    schoolSearchTimer.current = setTimeout(() => {
      void (async () => {
        try {
          await ensureNestDeskSession();
          const res = await searchJoinSchools(q);
          setSchoolHits(Array.isArray(res?.schools) ? res.schools : []);
        } catch (e) {
          log.warn('AddStudent', 'school search failed', String(e));
          setSchoolHits([]);
        } finally {
          setSearchingSchools(false);
        }
      })();
    }, 250);
    return () => {
      if (schoolSearchTimer.current) clearTimeout(schoolSearchTimer.current);
    };
  }, [addOpen, addStep, schoolQuery]);

  useEffect(() => {
    if (!addOpen || addStep !== 2 || !joinedSchool?.id) return;
    if (studentSearchTimer.current) clearTimeout(studentSearchTimer.current);
    const q = studentQuery.trim();
    if (q.length < 2) {
      setStudentHits([]);
      setSearchingStudents(false);
      return;
    }
    setSearchingStudents(true);
    studentSearchTimer.current = setTimeout(() => {
      void (async () => {
        try {
          await ensureNestDeskSession();
          const res = await searchJoinStudents(joinedSchool.id, q);
          setStudentHits(Array.isArray(res?.students) ? res.students : []);
        } catch (e) {
          log.warn('AddStudent', 'student search failed', String(e));
          setStudentHits([]);
        } finally {
          setSearchingStudents(false);
        }
      })();
    }, 250);
    return () => {
      if (studentSearchTimer.current) clearTimeout(studentSearchTimer.current);
    };
  }, [addOpen, addStep, studentQuery, joinedSchool?.id]);

  const openAddRole = useCallback(() => {
    setAddOpen(true);
    setAddStep(0);
    setAddRole(null);
    setSchoolQuery('');
    setStudentQuery('');
    setPickerFilter('');
    setSchoolHits([]);
    setStudentHits([]);
    setJoinedSchool(null);
    setClassOrCourse('');
    setPendingJoinKey(null);
  }, []);

  /** "Add a child" at the open school: straight to the child search (admission number or name). */
  const openAddChildAt = useCallback(
    (school: UserSchool | null | undefined) => {
      openAddRole();
      if (!school) return;
      setJoinedSchool({ id: school.id, name: school.name, logo_url: school.logoUrl ?? null });
      setAddRole('parent');
      setAddStep(2);
    },
    [openAddRole],
  );

  const closeAddRole = useCallback(() => {
    setAddOpen(false);
    setAddStep(0);
    setAddRole(null);
    setJoinedSchool(null);
    setSchoolQuery('');
    setSchoolHits([]);
    setStudentQuery('');
    setStudentHits([]);
    setClassOrCourse('');
    setPendingJoinKey(null);
  }, []);

  const submitRoleAtSchool = useCallback(
    async (school: JoinSchoolHit, role: AddJoinRole) => {
      setSubmittingJoin(true);
      setPendingJoinKey(`role:${role}`);
      try {
        await ensureNestDeskSession();
        const body =
          role === 'security'
            ? {
                school_id: school.id,
                role_slug: 'staff' as const,
                staff_role_slug: 'security',
                staff_role_slugs: ['security'],
              }
            : role === 'staff'
              ? {
                  school_id: school.id,
                  role_slug: 'staff' as const,
                  staff_role_slug: 'staff',
                  staff_role_slugs: ['staff'],
                }
              : role === 'student'
                ? {
                    school_id: school.id,
                    role_slug: 'student' as const,
                    ...(classOrCourse.trim() ? { class_or_course: classOrCourse.trim() } : {}),
                  }
                : { school_id: school.id, role_slug: role };
        const res = await createJoinRequest(body);
        closeAddRole();
        const adm =
          role === 'student' ? String(res?.request?.admission_number || '').trim() : '';
        const auto = Boolean(res?.auto_approved);
        if (auto && !res?.already_pending) {
          // Auto-allowed: open the school with the role just joined (the picker closes) — no
          // "open the dashboard" dialog. If the list lags, fall back to the picker below.
          await refreshSchools({ quiet: true });
          if (await selectSchool(school.id, { role })) return;
        }
        void refreshSchools({ forcePick: true });
        showDialog({
          title: res?.already_pending ? 'Already requested' : auto ? 'You are in' : 'Request sent',
          message: res?.already_pending
            ? `You already have a pending ${role} request at ${school.name}. Wait for the school to approve.`
            : auto
              ? `Joined ${school.name} as ${role}${adm ? ` · ${adm}` : ''}. Open the dashboard for this school.`
              : role === 'student'
                ? `Requested student at ${school.name}${adm ? ` · ${adm}` : ''}. Admission can be set later in Desk. Inactive until the school accepts.`
                : `Requested ${role} at ${school.name}. Inactive until the school accepts.`,
          variant: 'success',
        });
      } catch (e) {
        showDialog({
          title: 'Could not add role',
          message: e instanceof Error ? e.message : String(e),
          variant: 'danger',
        });
      } finally {
        setSubmittingJoin(false);
        setPendingJoinKey(null);
      }
    },
    [closeAddRole, refreshSchools, selectSchool, showDialog, classOrCourse],
  );

  const onPickAddSchool = useCallback((school: JoinSchoolHit) => {
    setJoinedSchool(school);
    setAddRole(null);
    setAddStep(1);
  }, []);

  const onAddStudentRequest = useCallback(
    async (student: JoinStudentHit) => {
      if (!joinedSchool?.id || !student?.id) return;
      setSubmittingJoin(true);
      setPendingJoinKey(`student:${student.id}`);
      try {
        await ensureNestDeskSession();
        const res = await createJoinRequest({
          school_id: joinedSchool.id,
          target_student_id: student.id,
          role_slug: 'parent',
          relationship: 'guardian',
        });
        closeAddRole();
        void refreshSchools({ forcePick: true });
        showDialog({
          title: res?.already_pending ? 'Already requested' : 'Request sent',
          message: res?.already_pending
            ? 'You already have a pending request for this student. Wait for the school to approve.'
            : `${student.name} was requested at ${joinedSchool.name}. They stay inactive until the school accepts.`,
          variant: 'success',
        });
      } catch (e) {
        showDialog({
          title: 'Could not add student',
          message: e instanceof Error ? e.message : String(e),
          variant: 'danger',
        });
      } finally {
        setSubmittingJoin(false);
        setPendingJoinKey(null);
      }
    },
    [joinedSchool, closeAddRole, refreshSchools, showDialog],
  );

  const onSelectRole = useCallback(
    async (role: string) => {
      await selectRole(role);
    },
    [selectRole],
  );

  const onSelectStudent = useCallback(
    async (student: LinkedStudent) => {
      await selectStudent(student);
    },
    [selectStudent],
  );

  const onSelectSchool = useCallback(
    async (school: UserSchool) => {
      await selectSchool(school.id);
    },
    [selectSchool],
  );

  const bottomPad = 16;
  const avatarSize = density === 'tight' ? 40 : density === 'normal' ? 44 : 48;
  const listGap = density === 'tight' ? 8 : density === 'normal' ? 10 : 12;

  if (showPickerLoader && !pickerTimedOut) {
    return <ContextPickLoader />;
  }

  if (showPickerLoader && pickerTimedOut && !schoolsReady) {
    return (
      <PickerLoadError
        title="Could not load schools"
        message="Check your connection, then try again. You can still open Profile or Dashboard from the tabs below."
        onRetry={() => {
          setPickerTimedOut(false);
          void refreshSchools({ forcePick: true });
        }}
      />
    );
  }

  const headerBack = canGoBack ? (
    <Pressable
      style={styles.backBtn}
      onPress={() => void backInPicker()}
      accessibilityRole="button"
      accessibilityLabel="Go back">
      <Ionicons name="chevron-back" size={22} color={HERO_GREEN} />
      <Text style={styles.backText}>Back</Text>
    </Pressable>
  ) : null;

  const addRoleBtn = (
    <Pressable
      style={({ pressed }) => [
        styles.addCta,
        { borderColor: rgba(palette.primary, 0.22) },
        pressed && styles.cardPressed,
      ]}
      onPress={openAddRole}
      accessibilityRole="button"
      accessibilityLabel="Add a role or join a school">
      <View style={[styles.addCtaIcon, { backgroundColor: palette.secondary }]}>
        <Ionicons name="add" size={22} color={palette.primary} />
      </View>
      <View style={styles.rowText}>
        <Text style={[styles.addCtaTitle, { color: palette.primary }]}>Add a role / join a school</Text>
        <Text style={styles.cardMeta} numberOfLines={2}>
          Parent, student, teacher, security or staff, at this or another school
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={palette.primary} />
    </Pressable>
  );

  const addRoleFooter = (
    <View style={styles.addStudentFooter}>
      {addRoleBtn}
      <Pressable
        style={styles.skipBtn}
        onPress={() => void skipSchoolPick()}
        accessibilityRole="button"
        accessibilityLabel="Skip school and role selection">
        <Text style={styles.skipBtnText}>Skip for now</Text>
      </Pressable>
      <Text style={styles.skipHint}>
        Continue on your own. You can add a role at any school later from the dashboard.
      </Text>
    </View>
  );

  if (addOpen) {
    return (
      <View style={[styles.root, { bottom: tabReserve }]}>
        <ThemedBackdrop />
        <View style={styles.page}>
          <FlatList<AddListItem>
            data={
              addStep === 0
                ? schoolHits
                : addStep === 1
                  ? ADD_ROLE_OPTIONS
                  : addRole === 'student'
                    ? []
                    : studentHits
            }
            keyExtractor={(item) => item.id}
            style={styles.listFlex}
            contentContainerStyle={[styles.list, { paddingBottom: bottomPad + 8 }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            ItemSeparatorComponent={() => <View style={{ height: listGap }} />}
            ListHeaderComponent={
              <View style={[styles.headerChrome, { paddingTop: floatingHeaderInset(insets.top) }]}>
                <Pressable
                  style={styles.backBtn}
                  onPress={() => {
                    if (addStep === 2) {
                      setAddStep(1);
                      setAddRole(null);
                      setStudentQuery('');
                      setStudentHits([]);
                    } else if (addStep === 1) {
                      setAddStep(0);
                      setAddRole(null);
                    } else {
                      closeAddRole();
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Go back">
                  <Ionicons name="chevron-back" size={22} color={HERO_GREEN} />
                  <Text style={styles.backText}>Back</Text>
                </Pressable>
                <Text style={[styles.stepText, { color: palette.tertiary }]}>
                  {`Add a role · step ${addStep + 1}`}
                </Text>
                <Text style={styles.title}>
                  {addStep === 0
                    ? 'Find the school'
                    : addStep === 1
                      ? `What's your role in ${joinedSchool?.name ?? 'this school'}?`
                      : addRole === 'student'
                        ? 'Class / course'
                        : 'Find your student'}
                </Text>
                <Text style={styles.subtitle}>
                  {addStep === 0
                    ? 'Search by name or code and tap your school. You can add more schools later.'
                    : addStep === 1
                      ? 'Pick your role. The school approves it before it opens (some schools approve at once).'
                      : addRole === 'student'
                        ? `Optional — e.g. Computer Science 2022. You can skip and set it later in Desk.`
                        : `At ${joinedSchool?.name ?? 'school'} — search by name or admission. Second name is partially hidden until approved.`}
                </Text>
                {addStep === 0 ? (
                  <TextInput
                    style={styles.searchInput}
                    value={schoolQuery}
                    onChangeText={setSchoolQuery}
                    placeholder="School name or code…"
                    placeholderTextColor="#94a3b8"
                    autoCorrect={false}
                    autoCapitalize="none"
                  />
                ) : addStep === 1 && joinedSchool ? (
                  <PickCard style={styles.joinedCard}>
                    <View style={styles.cardInner}>
                      <View style={[styles.logoWrap, { width: 40, height: 40 }]}>
                        <SafeRemoteImage
                          uri={joinedSchool.logo_url}
                          style={{ width: 40, height: 40, borderRadius: 10 }}
                          containerStyle={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
                          fallback={<Ionicons name="school" size={20} color={HERO_GREEN} />}
                          accessibilityLabel={`${joinedSchool.name} logo`}
                        />
                      </View>
                      <View style={styles.rowText}>
                        <Text style={styles.cardTitle} numberOfLines={1}>
                          {joinedSchool.name}
                        </Text>
                        <Text style={styles.cardMeta} numberOfLines={1}>
                          {[joinedSchool.code, joinedSchool.county].filter(Boolean).join(' · ') || 'School'}
                        </Text>
                      </View>
                    </View>
                  </PickCard>
                ) : addStep === 2 && addRole === 'student' ? (
                  <>
                    {joinedSchool ? (
                      <PickCard style={styles.joinedCard}>
                        <View style={styles.cardInner}>
                          <View style={[styles.logoWrap, { width: 40, height: 40 }]}>
                            <SafeRemoteImage
                              uri={joinedSchool.logo_url}
                              style={{ width: 40, height: 40, borderRadius: 10 }}
                              containerStyle={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
                              fallback={<Ionicons name="school" size={20} color={HERO_GREEN} />}
                              accessibilityLabel={`${joinedSchool.name} logo`}
                            />
                          </View>
                          <View style={styles.rowText}>
                            <Text style={styles.cardTitle} numberOfLines={1}>
                              {joinedSchool.name}
                            </Text>
                            <Text style={styles.cardMeta} numberOfLines={1}>
                              Student
                            </Text>
                          </View>
                        </View>
                      </PickCard>
                    ) : null}
                    <TextInput
                      style={styles.searchInput}
                      value={classOrCourse}
                      onChangeText={setClassOrCourse}
                      placeholder="e.g. Computer Science 2022"
                      placeholderTextColor="#94a3b8"
                      autoCorrect={false}
                      autoCapitalize="words"
                    />
                    <Pressable
                      style={[styles.joinBtn, { marginTop: 14, alignSelf: 'stretch' }]}
                      disabled={submittingJoin || !joinedSchool}
                      onPress={() => joinedSchool && void submitRoleAtSchool(joinedSchool, 'student')}
                      accessibilityRole="button"
                      accessibilityLabel="Continue as student">
                      {pendingJoinKey === 'role:student' ? (
                        <ActivityIndicator color="#fff" size="small" />
                      ) : (
                        <Text style={styles.joinBtnText}>Continue</Text>
                      )}
                    </Pressable>
                  </>
                ) : addStep === 2 ? (
                  <>
                    {joinedSchool ? (
                      <PickCard style={styles.joinedCard}>
                        <View style={styles.cardInner}>
                          <View style={[styles.logoWrap, { width: 40, height: 40 }]}>
                            <SafeRemoteImage
                              uri={joinedSchool.logo_url}
                              style={{ width: 40, height: 40, borderRadius: 10 }}
                              containerStyle={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
                              fallback={<Ionicons name="school" size={20} color={HERO_GREEN} />}
                              accessibilityLabel={`${joinedSchool.name} logo`}
                            />
                          </View>
                          <View style={styles.rowText}>
                            <Text style={styles.cardTitle} numberOfLines={1}>
                              {joinedSchool.name}
                            </Text>
                            <Text style={styles.cardMeta} numberOfLines={1}>
                              {joinedSchool.code || 'School'} · parent
                            </Text>
                          </View>
                        </View>
                      </PickCard>
                    ) : null}
                    <TextInput
                      style={styles.searchInput}
                      value={studentQuery}
                      onChangeText={setStudentQuery}
                      placeholder="Student name or ADM…"
                      placeholderTextColor="#94a3b8"
                      autoCorrect={false}
                      autoCapitalize="none"
                    />
                  </>
                ) : null}
                {(addStep === 0 ? searchingSchools : addStep === 2 ? searchingStudents : false) ? (
                  <ActivityIndicator color={HERO_GREEN} style={{ marginTop: 10 }} />
                ) : null}
              </View>
            }
            ListEmptyComponent={
              addStep === 1 || (addStep === 2 && addRole === 'student') ? null : !(addStep === 0 ? searchingSchools : searchingStudents) &&
                (addStep === 0 ? schoolQuery : studentQuery).trim().length >= 2 ? (
                <Text style={styles.emptyHint}>No matches — try another spelling.</Text>
              ) : addStep === 0 && schoolQuery.trim().length < 2 ? (
                <Text style={styles.emptyHint}>Type at least 2 letters to find a school.</Text>
              ) : null
            }
            renderItem={({ item }) => {
              if (addStep === 0) {
                const school = item as JoinSchoolHit;
                const selected = joinedSchool?.id === school.id;
                const rowBusy = pendingJoinKey === `school:${school.id}`;
                return (
                  <Pressable
                    disabled={submittingJoin}
                    onPress={() => onPickAddSchool(school)}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${school.name}`}
                    accessibilityState={{ selected }}>
                    <PickCard selected={selected} style={styles.card}>
                      <View style={styles.cardInner}>
                        <View style={[styles.logoWrap, { width: avatarSize, height: avatarSize }]}>
                          <SafeRemoteImage
                            uri={school.logo_url}
                            style={{ width: avatarSize, height: avatarSize, borderRadius: 10 }}
                            containerStyle={{
                              width: avatarSize,
                              height: avatarSize,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                            fallback={<Ionicons name="school" size={22} color={HERO_GREEN} />}
                            accessibilityLabel={`${school.name} logo`}
                          />
                        </View>
                        <View style={styles.rowText}>
                          <Text style={styles.cardTitle} numberOfLines={1}>
                            {school.name}
                          </Text>
                          <Text style={styles.cardMeta} numberOfLines={1}>
                            {[school.code, school.county].filter(Boolean).join(' · ') || 'School'}
                          </Text>
                        </View>
                        {rowBusy ? (
                          <ActivityIndicator color={HERO_GREEN} size="small" />
                        ) : (
                          <Ionicons
                            name={selected ? 'checkmark-circle' : 'chevron-forward'}
                            size={20}
                            color={selected ? HERO_GREEN : Colors.mutedForeground}
                          />
                        )}
                      </View>
                    </PickCard>
                  </Pressable>
                );
              }
              if (addStep === 1) {
                const opt = item as (typeof ADD_ROLE_OPTIONS)[number];
                const rowBusy = pendingJoinKey === `role:${opt.id}`;
                return (
                  <Pressable
                    disabled={submittingJoin}
                    onPress={() => {
                      if (!joinedSchool) return;
                      if (opt.id === 'parent') {
                        setAddRole('parent');
                        setAddStep(2);
                        setStudentQuery('');
                        setStudentHits([]);
                        return;
                      }
                      if (opt.id === 'student') {
                        setAddRole('student');
                        setClassOrCourse('');
                        setAddStep(2);
                        return;
                      }
                      void submitRoleAtSchool(joinedSchool, opt.id);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={opt.title}>
                    <PickCard style={styles.card}>
                      <View style={styles.cardInner}>
                        <View style={[styles.logoWrap, { width: avatarSize, height: avatarSize }]}>
                          <Ionicons name={opt.icon} size={22} color={HERO_GREEN} />
                        </View>
                        <View style={styles.rowText}>
                          <Text style={styles.cardTitle} numberOfLines={1}>
                            {opt.title}
                          </Text>
                          <Text style={styles.cardMeta} numberOfLines={2}>
                            {opt.hint}
                          </Text>
                        </View>
                        {rowBusy ? (
                          <ActivityIndicator color={HERO_GREEN} size="small" />
                        ) : submittingJoin ? (
                          <View style={{ width: 20 }} />
                        ) : (
                          <Ionicons name="chevron-forward" size={18} color={Colors.mutedForeground} />
                        )}
                      </View>
                    </PickCard>
                  </Pressable>
                );
              }
              const student = item as JoinStudentHit;
              const adm = student.admission_number || student.admission_masked || null;
              const meta = [student.class_name, adm ? `Adm ${adm}` : null].filter(Boolean).join(' · ');
              const rowBusy = pendingJoinKey === `student:${student.id}`;
              return (
                <PickCard style={styles.card}>
                  <View style={styles.cardInner}>
                    <ProfileAvatar name={student.name} uri={null} size={avatarSize} />
                    <View style={styles.rowText}>
                      <Text style={styles.cardTitle} numberOfLines={1}>
                        {student.name}
                      </Text>
                      {meta ? (
                        <Text style={styles.cardMeta} numberOfLines={1}>
                          {meta}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable
                      style={[styles.joinBtn, submittingJoin && !rowBusy && { opacity: 0.45 }]}
                      disabled={submittingJoin}
                      onPress={() => void onAddStudentRequest(student)}
                      accessibilityRole="button"
                      accessibilityLabel={`Add ${student.name}`}>
                      {rowBusy ? (
                        <ActivityIndicator color="#fff" size="small" />
                      ) : (
                        <Text style={styles.joinBtnText}>Add</Text>
                      )}
                    </Pressable>
                  </View>
                </PickCard>
              );
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { bottom: tabReserve }]}>
      <ThemedBackdrop />
      <View style={styles.page}>
        {roleMode ? (
          <FlatList
            data={schoolRoleOptions}
            keyExtractor={(item) => item}
            style={styles.listFlex}
            contentContainerStyle={[styles.list, { paddingBottom: bottomPad + 8 }]}
            showsVerticalScrollIndicator={false}
            ItemSeparatorComponent={() => <View style={{ height: listGap }} />}
            ListHeaderComponent={
              <View style={[styles.headerChrome, { paddingTop: floatingHeaderInset(insets.top) }]}>
                {headerBack}
                <Text style={[styles.stepText, { color: palette.tertiary }]}>
                  {schools.length > 1 ? 'Step 2 of 2 · Role' : 'Choose a role'}
                </Text>
                <Text style={styles.title}>How do you want to open it?</Text>
                <Text style={styles.subtitle}>
                  You have more than one role here. Pick one; you can switch anytime from the dashboard.
                </Text>
                {selectedSchool ? (
                  <PickCard style={styles.joinedCard}>
                    <View style={styles.cardInner}>
                      <View style={[styles.logoWrap, { width: 40, height: 40 }]}>
                        <SafeRemoteImage
                          uri={selectedSchool.logoUrl}
                          style={{ width: 40, height: 40, borderRadius: 10 }}
                          containerStyle={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
                          fallback={<Ionicons name="school" size={20} color={palette.primary} />}
                          accessibilityLabel={`${selectedSchool.name} logo`}
                        />
                      </View>
                      <View style={styles.rowText}>
                        <Text style={styles.cardTitle} numberOfLines={2}>
                          {selectedSchool.name}
                        </Text>
                        <Text style={[styles.roleLineText, { color: palette.primary, marginTop: 2 }]} numberOfLines={2}>
                          {schoolRoleSentence(schoolRoleOptions, { courseLearner: isCourseLearnerAt(selectedSchool.id) }) ??
                            'Your school'}
                        </Text>
                      </View>
                    </View>
                  </PickCard>
                ) : null}
              </View>
            }
            renderItem={({ item }) => {
              const selected = item === selectedRole;
              return (
                <Pressable
                  style={({ pressed }) => [pressed && styles.cardPressed]}
                  onPress={() => void onSelectRole(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open as ${deskRoleLabel(item)}`}
                  accessibilityHint={roleBlurb(item, { courseLearner: isCourseLearnerAt(selectedSchoolId) })}>
                  <PickCard selected={selected} style={styles.card}>
                    <View style={styles.cardInner}>
                      <View
                        style={[
                          styles.roleIconCircle,
                          { width: avatarSize, height: avatarSize, backgroundColor: selected ? palette.primary : rgba(palette.primary, 0.08) },
                        ]}>
                        <Ionicons name={roleIcon(item)} size={22} color={selected ? palette.secondary : palette.primary} />
                      </View>
                      <View style={styles.rowText}>
                        <Text style={styles.cardTitle} numberOfLines={1}>
                          {deskRoleLabel(item)}
                        </Text>
                        <Text style={styles.cardMeta} numberOfLines={2}>
                          {roleBlurb(item, { courseLearner: isCourseLearnerAt(selectedSchoolId) })}
                        </Text>
                      </View>
                      {selected ? (
                        <View style={[styles.currentBadge, { backgroundColor: rgba(palette.secondary, 0.22) }]}>
                          <Text style={[styles.currentBadgeText, { color: palette.primary }]}>Current</Text>
                        </View>
                      ) : (
                        <Ionicons name="chevron-forward" size={18} color={Colors.mutedForeground} />
                      )}
                    </View>
                  </PickCard>
                </Pressable>
              );
            }}
            ListFooterComponent={addRoleFooter}
          />
        ) : showStudentMode ? (
          <FlatList
            data={filteredDisplayStudents}
            keyExtractor={(item) => item.key}
            style={styles.listFlex}
            contentContainerStyle={[styles.list, { paddingBottom: bottomPad + 8 }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            bounces
            ItemSeparatorComponent={() => <View style={{ height: listGap }} />}
            ListHeaderComponent={
              <View style={[styles.headerChrome, { paddingTop: floatingHeaderInset(insets.top) }]}>
                {headerBack}
                <Text style={styles.title}>Select student</Text>
                <Text style={styles.subtitle}>
                  {displayStudents.length === 0
                    ? 'Add a student to request a link. The school must approve before you can open this workspace.'
                    : 'Choose who to open. You can switch anytime from the dashboard.'}
                </Text>
                {displayStudents.length > 0 ? (
                  <TextInput
                    style={styles.searchInput}
                    value={pickerFilter}
                    onChangeText={setPickerFilter}
                    placeholder="Search name or admission…"
                    placeholderTextColor="#94a3b8"
                    autoCorrect={false}
                    autoCapitalize="none"
                  />
                ) : null}
              </View>
            }
            ListEmptyComponent={
              pickerFilter.trim() ? (
                <Text style={styles.emptyHint}>No students match that search.</Text>
              ) : (
                <PickCard style={[styles.card, { padding: 16 }]}>
                  <View style={{ alignItems: 'center', gap: 8 }}>
                    <Ionicons name="people-outline" size={28} color={palette.primary} />
                    <Text style={[styles.cardTitle, { textAlign: 'center' }]}>
                      No child linked yet at {selectedSchool?.name ?? 'this school'}
                    </Text>
                    <Text style={[styles.cardMeta, { textAlign: 'center' }]}>
                      Ask the school to link your child, or add one with their admission number. The school approves
                      the link.
                    </Text>
                    <Pressable
                      style={[styles.joinBtn, { marginTop: 4, paddingHorizontal: 18 }]}
                      onPress={() => openAddChildAt(selectedSchool)}
                      accessibilityRole="button"
                      accessibilityLabel="Add a child">
                      <Text style={styles.joinBtnText}>Add a child</Text>
                    </Pressable>
                  </View>
                </PickCard>
              )
            }
            ListFooterComponent={addRoleFooter}
            renderItem={({ item }) => {
              const selected =
                item.id === selectedStudentId && item.schoolId === selectedSchoolId;
              const meta = [
                item.className,
                item.admissionNumber ? `Adm ${item.admissionNumber}` : null,
                item.relationship,
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <Pressable
                  style={({ pressed }) => [pressed && styles.cardPressed]}
                  onPress={() => void onSelectStudent(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${item.name}`}>
                  <PickCard selected={selected} style={styles.card}>
                    <View
                      style={[
                        styles.cardInner,
                        density === 'tight' && styles.cardInnerTight,
                        density === 'normal' && styles.cardInnerNormal,
                      ]}>
                      <ProfileAvatar name={item.name} uri={item.avatarUrl} size={avatarSize} />
                      <View style={styles.rowText}>
                        <Text
                          style={[styles.cardTitle, density === 'tight' && styles.cardTitleTight]}
                          numberOfLines={1}>
                          {item.name}
                        </Text>
                        {meta ? (
                          <Text style={styles.cardMeta} numberOfLines={1}>
                            {meta}
                          </Text>
                        ) : null}
                        <Text style={styles.schoolLine} numberOfLines={1}>
                          {item.schoolName}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={Colors.mutedForeground} />
                    </View>
                  </PickCard>
                </Pressable>
              );
            }}
          />
        ) : (
          <FlatList
            data={schoolRows}
            keyExtractor={(row) => row.key}
            style={styles.listFlex}
            contentContainerStyle={[styles.list, { paddingBottom: bottomPad + 8 }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            ItemSeparatorComponent={() => <View style={{ height: listGap }} />}
            ListHeaderComponent={
              <View style={[styles.headerChrome, { paddingTop: floatingHeaderInset(insets.top) }]}>
                <Text style={[styles.stepText, { color: palette.tertiary }]}>
                  {schools.length > 0 ? 'Step 1 of 2 · School' : 'Get started'}
                </Text>
                <Text style={styles.title}>{schools.length > 0 ? 'Choose a school' : 'Join your school'}</Text>
                <Text style={styles.subtitle}>
                  {schools.length > 0
                    ? 'Tap the school to open. If you have more than one role there, you pick it next.'
                    : 'Find your school and tell us your role. The school approves new members.'}
                </Text>
                {schools.length > 0 ? (
                  <TextInput
                    style={styles.searchInput}
                    value={pickerFilter}
                    onChangeText={setPickerFilter}
                    placeholder="Search school name…"
                    placeholderTextColor="#94a3b8"
                    autoCorrect={false}
                    autoCapitalize="none"
                  />
                ) : null}
              </View>
            }
            ListEmptyComponent={
              schools.length > 0 && pickerFilter.trim() ? (
                <Text style={styles.emptyHint}>No schools match that search.</Text>
              ) : null
            }
            ListFooterComponent={
              <>
                {schools.length === 0 ? (
                  <Text style={[styles.waitHint, { marginTop: 8 }]}>No schools linked to your account yet.</Text>
                ) : null}
                {addRoleFooter}
              </>
            }
            renderItem={({ item: row }) => {
              if (row.kind === 'header') {
                return (
                  <Text style={[styles.groupLabel, { color: palette.tertiary }]} accessibilityRole="header">
                    {row.title}
                  </Text>
                );
              }
              if (row.kind === 'request') {
                const r = row.request;
                const label = waitingStatusLabel(r.status);
                const schoolName =
                  r.school_name || schools.find((sch) => sch.id === r.school_id)?.name || 'School';
                return (
                  <Pressable
                    style={({ pressed }) => [pressed && styles.cardPressed]}
                    onPress={() =>
                      showDialog({
                        title: label,
                        message:
                          label === 'Not approved'
                            ? `${schoolName} did not approve your ${deskRoleLabel(r.role_slug)} request. Ask the school, or send a new request with Add role / school.`
                            : `Your ${deskRoleLabel(r.role_slug)} request at ${schoolName} is waiting for the school to approve it. It opens here once approved.`,
                        variant: 'info',
                        icon: 'time-outline',
                      })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`${schoolName}, ${deskRoleLabel(r.role_slug)}, ${label}`}>
                    <PickCard style={[styles.card, styles.cardWaiting]}>
                      <View style={styles.cardInner}>
                        <View style={[styles.logoWrap, { width: avatarSize, height: avatarSize }]}>
                          <Ionicons name="school" size={22} color={HERO_GREEN} />
                        </View>
                        <View style={styles.rowText}>
                          <Text style={styles.cardTitle} numberOfLines={1}>
                            {schoolName}
                          </Text>
                          <Text style={styles.cardMeta} numberOfLines={1}>
                            {deskRoleLabel(r.role_slug)}
                          </Text>
                        </View>
                        <View style={[styles.currentBadge, styles.waitingBadge]}>
                          <Text style={[styles.currentBadgeText, styles.waitingBadgeText]}>{label}</Text>
                        </View>
                      </View>
                    </PickCard>
                  </Pressable>
                );
              }
              const item = row.school;
              const selected = item.id === selectedSchoolId;
              return (
                <Pressable
                  style={({ pressed }) => [pressed && styles.cardPressed]}
                  onPress={() => void onSelectSchool(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${item.name}`}>
                  <PickCard selected={selected} style={styles.card}>
                    <View style={styles.cardInner}>
                      <View style={[styles.logoWrap, { width: avatarSize, height: avatarSize }]}>
                        <SafeRemoteImage
                          uri={item.logoUrl}
                          style={{ width: avatarSize, height: avatarSize, borderRadius: 10 }}
                          containerStyle={{
                            width: avatarSize,
                            height: avatarSize,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                          fallback={<Ionicons name="school" size={22} color={HERO_GREEN} />}
                          accessibilityLabel={`${item.name} logo`}
                        />
                      </View>
                      <View style={styles.rowText}>
                        <Text style={styles.cardTitle} numberOfLines={1}>
                          {item.name}
                        </Text>
                        {schoolRoleSentence(item.roles, { courseLearner: isCourseLearnerAt(item.id) }) ? (
                          <View style={styles.roleLine}>
                            <Ionicons
                              name={roleIcon((item.roles ?? [])[0] ?? '')}
                              size={13}
                              color={palette.primary}
                            />
                            <Text style={[styles.roleLineText, { color: palette.primary }]} numberOfLines={2}>
                              {schoolRoleSentence(item.roles, { courseLearner: isCourseLearnerAt(item.id) })}
                            </Text>
                          </View>
                        ) : item.shortName ? (
                          <Text style={styles.cardMeta} numberOfLines={1}>
                            {item.shortName}
                          </Text>
                        ) : null}
                      </View>
                      {row.waiting ? (
                        <View style={[styles.currentBadge, styles.waitingBadge]}>
                          <Text style={[styles.currentBadgeText, styles.waitingBadgeText]}>
                            {schoolWaitingLabel(item) ?? 'Waiting for approval'}
                          </Text>
                        </View>
                      ) : (
                        <Ionicons name="chevron-forward" size={18} color={Colors.mutedForeground} />
                      )}
                    </View>
                  </PickCard>
                </Pressable>
              );
            }}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    zIndex: 40,
    top: 0,
    left: 0,
    right: 0,
  },
  loaderWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loaderText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.mutedForeground,
  },
  errorWrap: {
    paddingHorizontal: 24,
    maxWidth: 360,
  },
  page: { flex: 1 },
  listFlex: { flex: 1 },
  list: { paddingHorizontal: 16 },
  headerChrome: { paddingBottom: 14 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, marginBottom: 10 },
  backText: { fontSize: 15, fontWeight: '700', color: HERO_GREEN },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: Colors.ink,
    letterSpacing: -0.4,
  },
  subtitle: {
    marginTop: 6,
    fontSize: 14,
    fontWeight: '500',
    color: Colors.mutedForeground,
  },
  card: { overflow: 'hidden' },
  cardPressed: { opacity: 0.92, transform: [{ scale: 0.992 }] },
  cardInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  cardInnerNormal: { paddingVertical: 12 },
  cardInnerTight: { paddingVertical: 10 },
  rowText: { flex: 1, minWidth: 0 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: Colors.ink },
  cardTitleTight: { fontSize: 15 },
  cardMeta: { marginTop: 2, fontSize: 12, color: Colors.mutedForeground },
  schoolLine: { marginTop: 2, fontSize: 12, fontWeight: '600', color: HERO_GREEN },
  logoWrap: {
    borderRadius: 10,
    backgroundColor: 'rgba(21,65,29,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  addStudentBtn: {
    marginTop: 4,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'rgba(21,65,29,0.35)',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  addStudentBtnText: { color: HERO_GREEN, fontWeight: '600', fontSize: 13 },
  addCta: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: CARD.radius,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
  addCtaIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addCtaTitle: { fontSize: 15, fontWeight: '800' },
  roleLine: { marginTop: 3, flexDirection: 'row', alignItems: 'center', gap: 5 },
  roleLineText: { flex: 1, fontSize: 12.5, fontWeight: '600' },
  stepText: { marginBottom: 4, fontSize: 11, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
  currentBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  waitingBadge: { backgroundColor: '#FEF3C7' },
  waitingBadgeText: { color: '#92400E' },
  cardWaiting: { opacity: 0.92 },
  groupLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginTop: 6,
  },
  currentBadgeText: { fontSize: 10.5, fontWeight: '800' },
  roleIconCircle: { alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  addStudentFooter: {
    marginTop: 16,
    paddingBottom: 8,
    alignItems: 'center',
    gap: 8,
  },
  skipBtn: {
    marginTop: 4,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  skipBtnText: {
    color: Colors.mutedForeground,
    fontSize: 14,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  skipHint: {
    fontSize: 12,
    fontWeight: '500',
    color: Colors.mutedForeground,
    textAlign: 'center',
    lineHeight: 16,
    paddingHorizontal: 16,
    opacity: 0.9,
  },
  waitHint: {
    fontSize: 13,
    fontWeight: '500',
    color: Colors.mutedForeground,
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 8,
  },
  searchInput: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: CARD.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: 'rgba(255,255,255,0.9)',
    color: Colors.ink,
    fontSize: 15,
  },
  joinBtn: {
    backgroundColor: HERO_GREEN,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 14,
    minWidth: 64,
    alignItems: 'center',
  },
  joinBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  joinedCard: { marginTop: 12, overflow: 'hidden' },
  emptyHint: {
    marginTop: 8,
    fontSize: 13,
    fontWeight: '500',
    color: Colors.mutedForeground,
    textAlign: 'center',
    paddingVertical: 16,
  },
});
