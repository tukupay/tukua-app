/**
 * Join School — parent / student / teacher / staff onboarding wizard. Optional: many people use
 * Tukua without a school, so the first step says so and has a clear "Not now".
 * When the school auto-approves, the school opens and the app lands on the dashboard at once;
 * otherwise a "Request sent" state waits for the school admin.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  ToastAndroid,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../theme/yana';
import { floatingHeaderInset, TAB_BAR_BODY_HEIGHT } from '../../constants/layout';
import { useBottomBarSpace } from '../../components/navigation/useBottomBarSpace';
import { useDialog } from '../../context/DialogContext';
import { MadeInJkuat } from '../../components/auth/MadeInJkuat';
import { useDeskAuth } from '../../context/DeskAuthContext';
import { useAppTheme } from '../../context/AppThemeContext';
import { DashboardStackParamList } from '../../navigation/types';
import {
  createJoinRequest,
  listJoinClasses,
  listJoinSubjects,
  listMyJoinRequests,
  listMyMemberships,
  searchJoinSchools,
  searchJoinStudents,
  type JoinClassHit,
  type JoinSchoolHit,
  type JoinStudentHit,
  type JoinSubjectHit,
  type MembershipHit,
  type MyJoinRequestHit,
  acceptSchoolInvite,
  declineSchoolInvite,
  listSchoolInvites,
  sendInvitePhoneCode,
  verifyInvitePhoneCode,
  type SchoolInviteHit,
} from '../../lib/joinRequestApi';

type JoinRole = 'parent' | 'student' | 'teacher' | 'staff';
type Step = 'role' | 'school' | 'details' | 'done';

export const JOIN_PROMPT_SEEN_KEY = 'tukua_seen_join_prompt_v1';

const ROLE_OPTIONS: Array<{
  id: JoinRole;
  title: string;
  hint: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  { id: 'student', title: "I'm a student", hint: 'See your class, results and fees', icon: 'school-outline' },
  { id: 'parent', title: "I'm a parent or guardian", hint: "Follow your child's school life", icon: 'people-outline' },
  { id: 'teacher', title: "I'm a teacher", hint: 'Your subjects, classes and marks', icon: 'book-outline' },
  { id: 'staff', title: "I'm school staff", hint: 'Bursar, librarian, nurse, …', icon: 'briefcase-outline' },
];

const STEP_ORDER: Step[] = ['role', 'school', 'details'];

const STAFF_ROLES = [
  { id: 'accountant', label: 'Accountant' },
  { id: 'bursar', label: 'Bursar' },
  { id: 'librarian', label: 'Librarian' },
  { id: 'nurse', label: 'Nurse' },
  { id: 'security', label: 'Security' },
  { id: 'receptionist', label: 'Receptionist' },
  { id: 'driver', label: 'Driver' },
  { id: 'clerk', label: 'Clerk' },
  { id: 'laboratory_technician', label: 'Lab technician' },
  { id: 'staff', label: 'Other staff' },
];

type WorkloadLine = {
  key: string;
  subject_id: string;
  class_id: string;
  lessons_per_week: string;
  showSubjectPicker?: boolean;
  showClassPicker?: boolean;
};

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || '?'
  );
}

function LogoAvatar({
  uri,
  name,
  fallbackIcon,
  tint,
}: {
  uri?: string | null;
  name: string;
  fallbackIcon?: keyof typeof Ionicons.glyphMap;
  tint: string;
}) {
  if (uri) {
    return <Image source={{ uri }} style={styles.avatarImg} />;
  }
  return (
    <View style={[styles.avatarFallback, { backgroundColor: `${tint}14` }]}>
      {fallbackIcon ? (
        <Ionicons name={fallbackIcon} size={18} color={tint} />
      ) : (
        <Text style={[styles.avatarInitials, { color: tint }]}>{initials(name)}</Text>
      )}
    </View>
  );
}

export function JoinSchoolScreen() {
  const insets = useSafeAreaInsets();
  const bottomBarSpace = useBottomBarSpace();
  const navigation = useNavigation<NativeStackNavigationProp<DashboardStackParamList>>();
  const route = useRoute<RouteProp<DashboardStackParamList, 'JoinSchool'>>();
  const firstLogin = Boolean(route.params?.firstLogin);
  const preferRole = route.params?.preferRole;
  const { showDialog } = useDialog();
  const { palette } = useAppTheme();
  const { selectSchool, refreshSchools } = useDeskAuth();
  // Ends above the floating tab bar.
  const bottomPad = Math.max(TAB_BAR_BODY_HEIGHT + insets.bottom + 24, bottomBarSpace + 16);
  const hero = palette.primary;

  const [step, setStep] = useState<Step>(preferRole ? 'school' : 'role');
  const [role, setRole] = useState<JoinRole | null>(preferRole ?? null);
  const [schoolQuery, setSchoolQuery] = useState('');
  const [schoolHits, setSchoolHits] = useState<JoinSchoolHit[]>([]);
  const [searchingSchools, setSearchingSchools] = useState(false);
  const [school, setSchool] = useState<JoinSchoolHit | null>(null);

  const [studentQuery, setStudentQuery] = useState('');
  const [studentHits, setStudentHits] = useState<JoinStudentHit[]>([]);
  const [searchingStudents, setSearchingStudents] = useState(false);
  const [students, setStudents] = useState<JoinStudentHit[]>([]);
  const [relationship, setRelationship] = useState('guardian');

  const [classes, setClasses] = useState<JoinClassHit[]>([]);
  const [subjects, setSubjects] = useState<JoinSubjectHit[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [classId, setClassId] = useState('');
  const [classOrCourse, setClassOrCourse] = useState('');
  const [showClassPicker, setShowClassPicker] = useState(false);
  const [staffRoles, setStaffRoles] = useState<string[]>([]);
  const [showStaffPicker, setShowStaffPicker] = useState(false);
  const [asTeacher, setAsTeacher] = useState(true);
  const [asClassTeacher, setAsClassTeacher] = useState(false);
  const [workloads, setWorkloads] = useState<WorkloadLine[]>([]);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [memberships, setMemberships] = useState<MembershipHit[]>([]);
  const [loadingMemberships, setLoadingMemberships] = useState(true);
  const [pendingRequests, setPendingRequests] = useState<MyJoinRequestHit[]>([]);
  /** What the "done" step says: request(s) waiting for the school, or already waiting. */
  const [doneInfo, setDoneInfo] = useState<{ already: boolean; created: number; alreadyCount: number }>({
    already: false,
    created: 1,
    alreadyCount: 0,
  });
  /** Auto-approved: opening the school and moving to the dashboard. */
  const [openingSchool, setOpeningSchool] = useState(false);
  const [loadingPending, setLoadingPending] = useState(true);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  // "You were added to <school> as parent of <child>": schools that have this verified phone on a learner.
  const [invites, setInvites] = useState<SchoolInviteHit[]>([]);
  const [inviteBusy, setInviteBusy] = useState<string | null>(null);
  const [inviteNote, setInviteNote] = useState<string | null>(null);
  // Phone not verified yet: "Verify your phone to see schools that added you" (inline, no popup).
  const [verifyPhoneMasked, setVerifyPhoneMasked] = useState<string | null>(null);
  const [codeSent, setCodeSent] = useState(false);
  const [phoneCode, setPhoneCode] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyNote, setVerifyNote] = useState<string | null>(null);

  const schoolTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const studentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const markJoinPromptSeen = useCallback(async () => {
    try {
      await AsyncStorage.setItem(JOIN_PROMPT_SEEN_KEY, '1');
    } catch {
      /* ignore */
    }
  }, []);

  // Do not mark "seen" on open — seen is set only when they skip or successfully submit (below).

  /** Dashboard home as the only screen in this stack (no Join school left behind it). */
  const goDashboardHome = useCallback(() => {
    navigation.reset({ index: 0, routes: [{ name: 'DashboardHome' }] });
  }, [navigation]);

  /** Back to where the user came from; Join school opened on its own falls back to the dashboard. */
  const leave = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else goDashboardHome();
  }, [goDashboardHome, navigation]);

  /**
   * Auto-approved join: load the new membership, open that school with the role just joined, then
   * land on the dashboard. The membership list can lag the approval by a moment, so retry briefly.
   */
  const openJoinedSchool = useCallback(
    async (schoolId: string, schoolName: string, joinedRole: string | null) => {
      setOpeningSchool(true);
      let opened = false;
      try {
        for (let attempt = 0; attempt < 3 && !opened; attempt += 1) {
          if (attempt > 0) await new Promise((r) => setTimeout(r, 600 * attempt));
          try {
            await refreshSchools({ quiet: true, forcePick: false });
            opened = await selectSchool(schoolId, { role: joinedRole });
          } catch {
            opened = false;
          }
        }
      } finally {
        setOpeningSchool(false);
      }
      if (Platform.OS === 'android') {
        ToastAndroid.show(
          opened ? `You're in ${schoolName}` : `You're in ${schoolName}. It will show on your dashboard shortly.`,
          ToastAndroid.SHORT,
        );
      }
      goDashboardHome();
    },
    [goDashboardHome, refreshSchools, selectSchool],
  );

  const reloadMemberships = useCallback(async () => {
    setLoadingMemberships(true);
    setLoadingPending(true);
    try {
      const [mem, mine] = await Promise.all([listMyMemberships(), listMyJoinRequests()]);
      setMemberships(Array.isArray(mem.memberships) ? mem.memberships : []);
      const reqs = Array.isArray(mine.requests) ? mine.requests : [];
      setPendingRequests(
        reqs.filter((r) => {
          const s = String(r.status || '').toLowerCase();
          return s === 'pending' || s === 'rejected';
        }),
      );
    } catch {
      setMemberships([]);
      setPendingRequests([]);
    } finally {
      setLoadingMemberships(false);
      setLoadingPending(false);
    }
  }, []);

  useEffect(() => {
    void reloadMemberships();
  }, [reloadMemberships]);

  const reloadInvites = useCallback(async () => {
    try {
      const res = await listSchoolInvites();
      setInvites(Array.isArray(res.items) ? res.items : []);
      setVerifyPhoneMasked(res.phone_verified === false && res.phone_masked ? res.phone_masked : null);
    } catch {
      setInvites([]);
    }
  }, []);

  const sendPhoneCode = useCallback(async () => {
    setVerifyBusy(true);
    setVerifyNote(null);
    try {
      const r = await sendInvitePhoneCode();
      if (r.already_verified) {
        await reloadInvites();
        return;
      }
      setCodeSent(true);
      setVerifyNote(`We texted a code to ${r.phone_masked || verifyPhoneMasked || 'your phone'}.`);
    } catch (e) {
      setVerifyNote(e instanceof Error ? e.message : 'The code could not be sent. Try again.');
    } finally {
      setVerifyBusy(false);
    }
  }, [reloadInvites, verifyPhoneMasked]);

  const confirmPhoneCode = useCallback(async () => {
    setVerifyBusy(true);
    setVerifyNote(null);
    try {
      const res = await verifyInvitePhoneCode(phoneCode.trim());
      const items = Array.isArray(res.items) ? res.items : [];
      setInvites(items);
      setVerifyPhoneMasked(null);
      setCodeSent(false);
      setPhoneCode('');
      setInviteNote(items.length ? null : 'Phone verified. No school has added this number yet.');
    } catch (e) {
      setVerifyNote(e instanceof Error ? e.message : 'That code did not work. Try again.');
    } finally {
      setVerifyBusy(false);
    }
  }, [phoneCode]);

  useEffect(() => {
    void reloadInvites();
  }, [reloadInvites]);

  const answerInvite = useCallback(
    async (inv: SchoolInviteHit, join: boolean) => {
      setInviteBusy(inv.id);
      setInviteNote(null);
      try {
        if (join) {
          await acceptSchoolInvite(inv.id);
          await markJoinPromptSeen();
          setInvites((list) => list.filter((x) => x.id !== inv.id));
          await openJoinedSchool(inv.school_id, inv.school_name, 'parent');
          return;
        }
        const res = await declineSchoolInvite(inv.id);
        setInvites((list) => list.filter((x) => x.id !== inv.id));
        setInviteNote(res.message || `Thanks. We told ${inv.school_name} to check the number.`);
      } catch (e) {
        setInviteNote(e instanceof Error ? e.message : 'That did not work. Try again.');
      } finally {
        setInviteBusy(null);
      }
    },
    [markJoinPromptSeen, openJoinedSchool],
  );

  useEffect(() => {
    if (schoolTimer.current) clearTimeout(schoolTimer.current);
    const q = schoolQuery.trim();
    if (q.length < 1) {
      setSchoolHits([]);
      return;
    }
    schoolTimer.current = setTimeout(() => {
      void (async () => {
        setSearchingSchools(true);
        try {
          const res = await searchJoinSchools(q);
          setSchoolHits(res.schools || []);
        } catch {
          setSchoolHits([]);
        } finally {
          setSearchingSchools(false);
        }
      })();
    }, 220);
    return () => {
      if (schoolTimer.current) clearTimeout(schoolTimer.current);
    };
  }, [schoolQuery]);

  useEffect(() => {
    if (role !== 'parent' || !school) return;
    if (studentTimer.current) clearTimeout(studentTimer.current);
    const q = studentQuery.trim();
    if (q.length < 2) {
      setStudentHits([]);
      return;
    }
    studentTimer.current = setTimeout(() => {
      void (async () => {
        setSearchingStudents(true);
        try {
          const res = await searchJoinStudents(school.id, q);
          const selected = new Set(students.map((s) => s.id));
          setStudentHits((res.students || []).filter((s) => !selected.has(s.id)));
        } catch {
          setStudentHits([]);
        } finally {
          setSearchingStudents(false);
        }
      })();
    }, 320);
    return () => {
      if (studentTimer.current) clearTimeout(studentTimer.current);
    };
  }, [studentQuery, school, role, students]);

  const loadMeta = useCallback(async (schoolId: string, joinRole: JoinRole) => {
    if (joinRole !== 'student' && joinRole !== 'teacher') return;
    setLoadingMeta(true);
    try {
      const [cRes, sRes] = await Promise.all([
        listJoinClasses(schoolId),
        joinRole === 'teacher'
          ? listJoinSubjects(schoolId)
          : Promise.resolve({ subjects: [] as JoinSubjectHit[] }),
      ]);
      setClasses(cRes.classes || []);
      setSubjects(sRes.subjects || []);
    } catch {
      setClasses([]);
      setSubjects([]);
    } finally {
      setLoadingMeta(false);
    }
  }, []);

  const pickRole = (r: JoinRole) => {
    setRole(r);
    setStep('school');
  };

  const pickSchool = async (s: JoinSchoolHit) => {
    setSchool(s);
    setSchoolHits([]);
    setSchoolQuery(s.name);
    setStudents([]);
    setStudentQuery('');
    setStudentHits([]);
    setClassId('');
    setShowClassPicker(false);
    setStaffRoles([]);
    setShowStaffPicker(false);
    setWorkloads([]);
    setAsTeacher(true);
    setAsClassTeacher(false);
    if (role) await loadMeta(s.id, role);
    setStep('details');
  };

  const addStudent = (s: JoinStudentHit) => {
    setStudents((prev) => (prev.some((x) => x.id === s.id) ? prev : [...prev, s]));
    setStudentHits([]);
    setStudentQuery('');
  };

  const removeStudent = (id: string) => {
    setStudents((prev) => prev.filter((s) => s.id !== id));
  };

  const openMembership = async (m: MembershipHit) => {
    await refreshSchools({ quiet: true });
    try {
      // selectSchool says false when the school is not in the refreshed list (it used to read the
      // pre-refresh list, so a school joined a moment ago never opened and the screen just closed).
      if (!(await selectSchool(m.school_id))) throw new Error('not listed yet');
      goDashboardHome();
    } catch {
      showDialog({
        title: 'Could not open school',
        message: 'Try switching school from the dashboard avatar.',
        variant: 'warning',
        icon: 'alert-circle',
      });
    }
  };

  // Leaving is a request with a reason that completes after 3 days (owner, 6 Dec 2026): its own screen.
  const leaveSchool = (m: MembershipHit) => {
    navigation.navigate('LeaveSchool', { schoolId: m.school_id, schoolName: m.school_name });
  };


  const selectedClassLabel = useMemo(() => {
    const c = classes.find((x) => x.id === classId);
    if (!c) return '';
    return [c.name, c.stream].filter(Boolean).join(' · ');
  }, [classes, classId]);

  const canSubmit = (() => {
    if (!school || !role) return false;
    if (role === 'parent') return students.length > 0;
    if (role === 'student') return true;
    if (role === 'staff') return staffRoles.length > 0;
    if (role === 'teacher') {
      if (asClassTeacher && !classId) return false;
      return asTeacher || asClassTeacher;
    }
    return false;
  })();

  const submit = async () => {
    if (!school || !role || !canSubmit) return;
    const alreadyPendingForSchool = pendingRequests.some(
      (r) =>
        r.school_id === school.id &&
        String(r.role_slug || '').toLowerCase() === role &&
        String(r.status || '').toLowerCase() === 'pending',
    );
    if (alreadyPendingForSchool) {
      showDialog({
        title: 'Already pending',
        message: `You already have a pending ${role} request for ${school.name}. Wait for school approval instead of sending again.`,
        variant: 'warning',
        icon: 'time-outline',
      });
      return;
    }
    setSubmitting(true);
    try {
      const teacherRoles: string[] = [];
      if (role === 'teacher') {
        if (asTeacher) teacherRoles.push('teacher');
        if (asClassTeacher) teacherRoles.push('class_teacher');
      }
      const mappedWorkloads = workloads
        .filter((w) => w.subject_id)
        .map((w) => ({
          subject_id: w.subject_id,
          class_id: w.class_id || undefined,
          lessons_per_week: Math.max(1, Math.min(40, Number(w.lessons_per_week) || 1)),
        }));

      if (role === 'parent') {
        let already = 0;
        let created = 0;
        let approved = 0;
        for (const student of students) {
          const res = await createJoinRequest({
            school_id: school.id,
            role_slug: 'parent',
            note: note.trim() || undefined,
            target_student_id: student.id,
            relationship,
          });
          if (res.already_pending) already += 1;
          else created += 1;
          if (res.auto_approved) approved += 1;
        }
        await markJoinPromptSeen();
        // Schools that auto-approve parents link the child at once — open it and land on the dashboard.
        if (approved) {
          await openJoinedSchool(school.id, school.name, 'parent');
          return;
        }
        setDoneInfo({ already: already > 0 && created === 0, created, alreadyCount: already });
        setStep('done');
      } else {
        const res = await createJoinRequest({
          school_id: school.id,
          role_slug: role,
          note: note.trim() || undefined,
          ...(role === 'student' && classOrCourse.trim()
            ? { class_or_course: classOrCourse.trim() }
            : {}),
          ...(role === 'student' && classId
            ? { target_class_id: classId }
            : role === 'teacher' && asClassTeacher && classId
              ? { target_class_id: classId }
              : {}),
          ...(role === 'staff'
            ? { staff_role_slugs: staffRoles, staff_role_slug: staffRoles[0] }
            : {}),
          ...(role === 'teacher'
            ? {
                teacher_roles: teacherRoles.length ? teacherRoles : ['teacher'],
                is_class_teacher: asClassTeacher,
                workloads: mappedWorkloads,
                lessons_per_week: mappedWorkloads.reduce((s, w) => s + w.lessons_per_week, 0),
              }
            : {}),
        });
        await markJoinPromptSeen();
        if (res.auto_approved) {
          // Auto-allowed by the school: straight to the dashboard, no "Open dashboard" step.
          await openJoinedSchool(school.id, school.name, role === 'staff' ? staffRoles[0] ?? 'staff' : role);
          return;
        }
        setDoneInfo({ already: Boolean(res.already_pending), created: res.already_pending ? 0 : 1, alreadyCount: res.already_pending ? 1 : 0 });
        setStep('done');
      }
      void reloadMemberships();
    } catch (e) {
      showDialog({
        title: 'Could not submit',
        message: e instanceof Error ? e.message : 'Try again',
        variant: 'warning',
        icon: 'alert-circle',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const notNow = async () => {
    await markJoinPromptSeen();
    leave();
  };

  const stepIndex = STEP_ORDER.indexOf(step);

  // Only shown when there is something in them: empty boxes made the first step look busy.
  const pendingBox =
    step === 'role' && !loadingPending && pendingRequests.length > 0 ? (
      <View style={styles.joinedBox}>
        <Text style={styles.joinedTitle}>Your requests</Text>
        <Text style={styles.joinedHint}>Waiting for the school to approve.</Text>
        {pendingRequests.map((r) => {
          const rejected = String(r.status || '').toLowerCase() === 'rejected';
          return (
            <View key={r.id} style={styles.joinedCard}>
              <View style={styles.joinedMain}>
                <LogoAvatar
                  name={r.school_name || 'School'}
                  fallbackIcon={rejected ? 'close-circle' : 'time'}
                  tint={rejected ? '#B91C1C' : hero}
                />
                <View style={styles.cardText}>
                  <Text style={styles.cardTitle} numberOfLines={1}>
                    {r.school_name || 'School'}
                  </Text>
                  <View style={styles.tagRow}>
                    <View style={[styles.tag, { backgroundColor: `${hero}14` }]}>
                      <Text style={[styles.tagText, { color: hero }]}>
                        {(r.role_slug || 'member').replace(/_/g, ' ')}
                      </Text>
                    </View>
                    <View
                      style={[styles.tag, { backgroundColor: rejected ? '#FEE2E2' : '#FEF3C7' }]}>
                      <Text style={[styles.tagText, { color: rejected ? '#B91C1C' : '#B45309' }]}>
                        {rejected ? 'not approved' : 'pending'}
                      </Text>
                    </View>
                  </View>
                  {rejected ? (
                    <Text style={styles.rejectedNote}>
                      Your request was not approved by {r.school_name || 'the school'}. Talk to the school office, then
                      send a new request.
                    </Text>
                  ) : null}
                  {r.created_at ? (
                    <Text style={styles.cardMeta} numberOfLines={1}>
                      Sent {new Date(r.created_at).toLocaleString()}
                    </Text>
                  ) : null}
                </View>
              </View>
            </View>
          );
        })}
      </View>
    ) : null;

  const verifyBox =
    step === 'role' && verifyPhoneMasked ? (
      <View style={styles.joinedBox}>
        <Text style={styles.joinedTitle}>Verify your phone to see schools that added you</Text>
        <Text style={styles.joinedHint}>
          Schools that have {verifyPhoneMasked} on a learner's record show here once you confirm the number is yours.
        </Text>
        {codeSent ? (
          <View style={styles.inviteActions}>
            <TextInput
              value={phoneCode}
              onChangeText={(t) => setPhoneCode(t.replace(/\D/g, '').slice(0, 8))}
              keyboardType="number-pad"
              placeholder="Code"
              placeholderTextColor={Colors.mutedForeground}
              style={[styles.input, styles.codeInput]}
              accessibilityLabel="Code from the SMS"
            />
            <Pressable
              style={[styles.inviteJoin, { backgroundColor: hero }]}
              disabled={verifyBusy || phoneCode.length < 4}
              onPress={() => void confirmPhoneCode()}
              accessibilityRole="button">
              {verifyBusy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.inviteJoinText}>Verify</Text>}
            </Pressable>
          </View>
        ) : (
          <View style={styles.inviteActions}>
            <Pressable
              style={[styles.inviteJoin, { backgroundColor: hero }]}
              disabled={verifyBusy}
              onPress={() => void sendPhoneCode()}
              accessibilityRole="button">
              {verifyBusy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.inviteJoinText}>Text me a code</Text>}
            </Pressable>
          </View>
        )}
        {codeSent ? (
          <Pressable onPress={() => void sendPhoneCode()} disabled={verifyBusy} accessibilityRole="button">
            <Text style={styles.joinedHint}>Send a new code</Text>
          </Pressable>
        ) : null}
        {verifyNote ? <Text style={styles.joinedHint}>{verifyNote}</Text> : null}
      </View>
    ) : null;

  // Inline cards (no popups): one per learner a school added this phone to.
  const invitesBox =
    step === 'role' && (invites.length > 0 || inviteNote) ? (
      <View style={styles.joinedBox}>
        {invites.length > 0 ? (
          <>
            <Text style={styles.joinedTitle}>Schools that added you</Text>
            <Text style={styles.joinedHint}>These schools have your phone number on a learner's record.</Text>
          </>
        ) : null}
        {invites.map((inv) => (
          <View key={inv.id} style={[styles.joinedCard, styles.inviteCard]}>
            <View style={styles.joinedMain}>
              <LogoAvatar name={inv.school_name} fallbackIcon="school" tint={hero} />
              <View style={styles.cardText}>
                <Text style={styles.cardTitle}>
                  You were added to {inv.school_name} as parent of {inv.child_label}
                </Text>
                <Text style={styles.cardMeta}>Join to see school news, fees and results for {inv.child_first_name}.</Text>
              </View>
            </View>
            <View style={styles.inviteActions}>
              <Pressable
                style={[styles.inviteJoin, { backgroundColor: hero }]}
                disabled={inviteBusy === inv.id}
                onPress={() => void answerInvite(inv, true)}
                accessibilityRole="button"
                accessibilityLabel={`Join ${inv.school_name}`}>
                {inviteBusy === inv.id ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.inviteJoinText}>Join</Text>}
              </Pressable>
              <Pressable
                style={styles.inviteNotMe}
                disabled={inviteBusy === inv.id}
                onPress={() => void answerInvite(inv, false)}
                accessibilityRole="button"
                accessibilityLabel={`Not me, ${inv.school_name}`}>
                <Text style={styles.inviteNotMeText}>Not me</Text>
              </Pressable>
            </View>
          </View>
        ))}
        {inviteNote ? <Text style={styles.joinedHint}>{inviteNote}</Text> : null}
      </View>
    ) : null;

  const alreadyJoined =
    step === 'role' && !loadingMemberships && memberships.length > 0 ? (
      <View style={styles.joinedBox}>
        <Text style={styles.joinedTitle}>Your schools</Text>
        <Text style={styles.joinedHint}>
          Tap a school to open it. Leave removes you — rejoining needs a new approval.
        </Text>
        {memberships.map((m) => (
          <View key={m.school_id} style={styles.joinedCard}>
            <Pressable
              style={styles.joinedMain}
              onPress={() => void openMembership(m)}
              accessibilityRole="button"
              accessibilityLabel={`Open ${m.school_name}`}>
              <LogoAvatar uri={m.logo_url} name={m.school_name} fallbackIcon="business" tint={hero} />
              <View style={styles.cardText}>
                <Text style={styles.cardTitle} numberOfLines={1}>
                  {m.school_name}
                </Text>
                <View style={styles.tagRow}>
                  {(m.roles.length ? m.roles : ['member']).map((r) => (
                    <View key={r} style={[styles.tag, { backgroundColor: `${hero}14` }]}>
                      <Text style={[styles.tagText, { color: hero }]}>{r.replace(/_/g, ' ')}</Text>
                    </View>
                  ))}
                </View>
                {m.detail ? (
                  <Text style={styles.cardMeta} numberOfLines={2}>
                    {m.detail}
                  </Text>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={16} color={Colors.mutedForeground} />
            </Pressable>
            <Pressable
              style={styles.leaveBtn}
              disabled={leavingId === m.school_id}
              onPress={() => leaveSchool(m)}>
              {leavingId === m.school_id ? (
                <ActivityIndicator size="small" color="#DC2626" />
              ) : (
                <Text style={styles.leaveText}>Leave</Text>
              )}
            </Pressable>
          </View>
        ))}
      </View>
    ) : null;

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: floatingHeaderInset(insets.top), paddingBottom: bottomPad },
        ]}
        keyboardShouldPersistTaps="handled">
        <View style={styles.topRow}>
          {step !== 'done' ? (
            <Pressable
              onPress={() => {
                if (step === 'details') setStep('school');
                else if (step === 'school') setStep('role');
                else leave();
              }}
              style={styles.backRow}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Back">
              <Ionicons name="chevron-back" size={22} color={hero} />
              <Text style={[styles.backText, { color: hero }]}>Back</Text>
            </Pressable>
          ) : (
            <View />
          )}
          {step !== 'done' ? (
            <Pressable
              onPress={() => void notNow()}
              style={styles.notNowTop}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Not now, close join school">
              <Text style={styles.notNowTopText}>Not now</Text>
            </Pressable>
          ) : null}
        </View>

        {stepIndex >= 0 ? (
          <View style={styles.progressRow} accessibilityLabel={`Step ${stepIndex + 1} of 3`}>
            {STEP_ORDER.map((s, i) => (
              <View
                key={s}
                style={[styles.progressBar, { backgroundColor: i <= stepIndex ? hero : Colors.border }]}
              />
            ))}
          </View>
        ) : null}

        {step === 'role' ? (
          <>
            <Text style={styles.title}>Do you belong to a school?</Text>
            <MadeInJkuat style={{ marginTop: 6, marginBottom: 6, alignSelf: 'flex-start' }} />
            <Text style={styles.moduleDesc}>
              Joining is optional. Tukua AI, courses and Tukua Pay all work without a school. If you are part of
              one, link it to see your school dashboard.
            </Text>
          </>
        ) : step === 'school' ? (
          <>
            <Text style={styles.title}>Find your school</Text>
            <MadeInJkuat style={{ marginTop: 6, marginBottom: 6, alignSelf: 'flex-start' }} />
            <Text style={styles.moduleDesc}>
              {firstLogin && preferRole === 'teacher'
                ? 'Find your school, then add the subjects and classes you teach.'
                : firstLogin && preferRole === 'parent'
                  ? "Find your child's school, then pick your child."
                  : 'Search by name, code or town.'}
            </Text>
          </>
        ) : step === 'details' ? (
          <>
            <Text style={styles.title}>A few details</Text>
            <MadeInJkuat style={{ marginTop: 6, marginBottom: 6, alignSelf: 'flex-start' }} />
            <Text style={styles.moduleDesc}>
              Some schools let you in at once; others approve requests first.
            </Text>
          </>
        ) : null}

        {step === 'role' ? (
          <View style={styles.stack}>
            {ROLE_OPTIONS.map((opt) => (
              <Pressable
                key={opt.id}
                style={({ pressed }) => [styles.roleCard, pressed && styles.pressed]}
                onPress={() => pickRole(opt.id)}
                accessibilityRole="button"
                accessibilityLabel={opt.title}>
                <View style={[styles.iconBox, { backgroundColor: Colors.cardSky }]}>
                  <Ionicons name={opt.icon} size={22} color={hero} />
                </View>
                <View style={styles.cardText}>
                  <Text style={styles.cardTitle}>{opt.title}</Text>
                  <Text style={styles.cardMeta}>{opt.hint}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={Colors.mutedForeground} />
              </Pressable>
            ))}
            <Pressable
              style={({ pressed }) => [styles.notNowBtn, pressed && styles.pressed]}
              onPress={() => void notNow()}
              accessibilityRole="button">
              <Text style={styles.notNowText}>Not now — I don't belong to a school</Text>
            </Pressable>
            {verifyBox}
            {invitesBox}
            {pendingBox}
            {alreadyJoined}
          </View>
        ) : null}

        {step === 'school' && role ? (
          <View style={styles.stack}>
            <Pressable onPress={() => setStep('role')} accessibilityRole="button" accessibilityLabel="Change role">
              <Text style={[styles.chip, { backgroundColor: Colors.cardSky, color: hero }]}>
                {ROLE_OPTIONS.find((r) => r.id === role)?.title}  ·  change
              </Text>
            </Pressable>
            <View style={styles.searchBox}>
              <Ionicons name="search" size={18} color={Colors.mutedForeground} />
              <TextInput
                style={styles.searchInput}
                value={schoolQuery}
                onChangeText={setSchoolQuery}
                placeholder="School name, code or town"
                placeholderTextColor={Colors.mutedForeground}
                autoCorrect={false}
                autoFocus
                returnKeyType="search"
              />
              {searchingSchools ? <ActivityIndicator size="small" color={hero} /> : null}
            </View>
            {!searchingSchools && schoolQuery.trim().length >= 2 && schoolHits.length === 0 ? (
              <Text style={styles.hint}>No school matches “{schoolQuery.trim()}”. Try its code or town.</Text>
            ) : null}
            {schoolHits.map((s) => {
              const line = [
                s.description,
                s.location || s.county,
                s.principal_name ? `Principal: ${s.principal_name}` : null,
                s.code,
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <Pressable
                  key={s.id}
                  style={({ pressed }) => [styles.card, pressed && styles.pressed]}
                  onPress={() => void pickSchool(s)}>
                  <LogoAvatar uri={s.logo_url} name={s.name} fallbackIcon="business" tint={hero} />
                  <View style={styles.cardText}>
                    <Text style={styles.cardTitle} numberOfLines={1}>
                      {s.name}
                    </Text>
                    <Text style={styles.cardMeta} numberOfLines={2}>
                      {line || 'School'}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {step === 'details' && school && role ? (
          <View style={styles.stack}>
            <View style={styles.card}>
              <LogoAvatar uri={school.logo_url} name={school.name} fallbackIcon="business" tint={hero} />
              <View style={styles.cardText}>
                <Text style={styles.cardTitle}>{school.name}</Text>
                <Text style={styles.cardMeta}>as {role}</Text>
              </View>
              <Pressable onPress={() => setStep('school')}>
                <Text style={[styles.link, { color: hero }]}>Change</Text>
              </Pressable>
            </View>
            {loadingMeta ? <ActivityIndicator color={hero} /> : null}

            {role === 'parent' ? (
              <>
                <Text style={styles.label}>Students</Text>
                <View style={styles.tagRow}>
                  {students.map((s) => (
                    <Pressable
                      key={s.id}
                      style={[styles.tagRemovable, { backgroundColor: `${hero}1A` }]}
                      onPress={() => removeStudent(s.id)}>
                      <Text style={[styles.tagText, { color: hero }]} numberOfLines={1}>
                        {s.name}
                      </Text>
                      <Ionicons name="close" size={14} color={hero} />
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  style={styles.input}
                  value={studentQuery}
                  onChangeText={setStudentQuery}
                  placeholder="Search another student…"
                  placeholderTextColor={Colors.mutedForeground}
                  autoCorrect={false}
                />
                {searchingStudents ? <ActivityIndicator color={hero} /> : null}
                {studentHits.map((s) => (
                  <Pressable
                    key={s.id}
                    style={({ pressed }) => [styles.card, pressed && styles.pressed]}
                    onPress={() => addStudent(s)}>
                    <LogoAvatar uri={s.photo_url} name={s.name} tint={hero} />
                    <View style={styles.cardText}>
                      <Text style={styles.cardTitle}>{s.name}</Text>
                      <Text style={styles.cardMeta}>
                        {[s.admission_number || s.admission_masked, s.class_name]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                  </Pressable>
                ))}
                <Text style={styles.label}>Relationship</Text>
                <View style={styles.chipRow}>
                  {['guardian', 'mother', 'father', 'other'].map((r) => (
                    <Pressable
                      key={r}
                      style={[
                        styles.pill,
                        { backgroundColor: `${hero}10` },
                        relationship === r && { backgroundColor: hero },
                      ]}
                      onPress={() => setRelationship(r)}>
                      <Text
                        style={[
                          styles.pillText,
                          { color: hero },
                          relationship === r && styles.pillTextOn,
                        ]}>
                        {r}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}

            {role === 'student' ? (
              <>
                <Text style={styles.label}>Class / course (optional)</Text>
                <Text style={styles.hint}>
                  e.g. Computer Science 2022 — skip and set later in Desk.
                </Text>
                <TextInput
                  style={styles.input}
                  value={classOrCourse}
                  onChangeText={setClassOrCourse}
                  placeholder="Computer Science 2022"
                  placeholderTextColor={Colors.mutedForeground}
                  autoCorrect={false}
                />
              </>
            ) : null}

            {role === 'staff' ? (
              <>
                <Text style={styles.label}>Staff roles</Text>
                <View style={styles.tagRow}>
                  {staffRoles.map((slug) => {
                    const label = STAFF_ROLES.find((r) => r.id === slug)?.label || slug;
                    return (
                      <Pressable
                        key={slug}
                        style={[styles.tagRemovable, { backgroundColor: `${hero}1A` }]}
                        onPress={() => setStaffRoles((prev) => prev.filter((x) => x !== slug))}>
                        <Text style={[styles.tagText, { color: hero }]}>{label}</Text>
                        <Ionicons name="close" size={14} color={hero} />
                      </Pressable>
                    );
                  })}
                </View>
                <Pressable style={styles.card} onPress={() => setShowStaffPicker((v) => !v)}>
                  <Text style={styles.cardTitle}>
                    {showStaffPicker ? 'Hide roles' : 'Add a staff role…'}
                  </Text>
                  <Ionicons
                    name={showStaffPicker ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={Colors.mutedForeground}
                  />
                </Pressable>
                {showStaffPicker
                  ? STAFF_ROLES.filter((r) => !staffRoles.includes(r.id)).map((r) => (
                      <Pressable
                        key={r.id}
                        style={styles.card}
                        onPress={() => {
                          setStaffRoles((prev) => [...prev, r.id]);
                          setShowStaffPicker(false);
                        }}>
                        <Text style={styles.cardTitle}>{r.label}</Text>
                      </Pressable>
                    ))
                  : null}
              </>
            ) : null}

            {role === 'teacher' ? (
              <>
                <Text style={styles.label}>Roles</Text>
                <Pressable style={styles.checkRow} onPress={() => setAsTeacher((v) => !v)}>
                  <Ionicons name={asTeacher ? 'checkbox' : 'square-outline'} size={22} color={hero} />
                  <Text style={styles.checkLabel}>Teacher</Text>
                </Pressable>
                <Pressable
                  style={styles.checkRow}
                  onPress={() => {
                    setAsClassTeacher((v) => !v);
                    setShowClassPicker(false);
                  }}>
                  <Ionicons
                    name={asClassTeacher ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={hero}
                  />
                  <Text style={styles.checkLabel}>Class teacher</Text>
                </Pressable>
                {asClassTeacher ? (
                  <>
                    <Text style={styles.label}>Class (class teacher)</Text>
                    {classId ? (
                      <View style={styles.tagRow}>
                        <Pressable
                          style={[styles.tagRemovable, { backgroundColor: `${hero}1A` }]}
                          onPress={() => {
                            setClassId('');
                            setShowClassPicker(true);
                          }}>
                          <Text style={[styles.tagText, { color: hero }]}>{selectedClassLabel}</Text>
                          <Ionicons name="close" size={14} color={hero} />
                        </Pressable>
                      </View>
                    ) : null}
                    <Pressable style={styles.card} onPress={() => setShowClassPicker((v) => !v)}>
                      <Text style={styles.cardTitle}>
                        {showClassPicker
                          ? 'Hide classes'
                          : classId
                            ? 'Change class…'
                            : 'Select a class…'}
                      </Text>
                      <Ionicons
                        name={showClassPicker ? 'chevron-up' : 'chevron-down'}
                        size={18}
                        color={Colors.mutedForeground}
                      />
                    </Pressable>
                    {showClassPicker
                      ? classes.map((c) => (
                          <Pressable
                            key={c.id}
                            style={styles.card}
                            onPress={() => {
                              setClassId(c.id);
                              setShowClassPicker(false);
                            }}>
                            <Text style={styles.cardTitle}>
                              {[c.name, c.stream].filter(Boolean).join(' · ')}
                            </Text>
                          </Pressable>
                        ))
                      : null}
                  </>
                ) : null}
                <View style={styles.rowBetween}>
                  <Text style={styles.label}>Workload</Text>
                  <Pressable
                    onPress={() =>
                      setWorkloads((prev) => [
                        ...prev,
                        {
                          key: `${Date.now()}`,
                          subject_id: '',
                          class_id: '',
                          lessons_per_week: '1',
                          showSubjectPicker: true,
                          showClassPicker: false,
                        },
                      ])
                    }>
                    <Text style={[styles.link, { color: hero }]}>+ Add subject</Text>
                  </Pressable>
                </View>
                {workloads.map((w, idx) => {
                  const subjectName =
                    subjects.find((s) => s.id === w.subject_id)?.name || 'Subject';
                  const className = classes.find((c) => c.id === w.class_id);
                  const classLabel = className
                    ? [className.name, className.stream].filter(Boolean).join(' · ')
                    : '';
                  return (
                    <View key={w.key} style={styles.workloadBox}>
                      <Text style={styles.hint}>Subject</Text>
                      {w.subject_id ? (
                        <View style={styles.tagRow}>
                          <Pressable
                            style={[styles.tagRemovable, { backgroundColor: `${hero}1A` }]}
                            onPress={() =>
                              setWorkloads((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? { ...row, subject_id: '', showSubjectPicker: true }
                                    : row,
                                ),
                              )
                            }>
                            <Text style={[styles.tagText, { color: hero }]}>{subjectName}</Text>
                            <Ionicons name="close" size={14} color={hero} />
                          </Pressable>
                        </View>
                      ) : null}
                      <Pressable
                        style={styles.card}
                        onPress={() =>
                          setWorkloads((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, showSubjectPicker: !row.showSubjectPicker }
                                : { ...row, showSubjectPicker: false },
                            ),
                          )
                        }>
                        <Text style={styles.cardTitle}>
                          {w.showSubjectPicker
                            ? 'Hide subjects'
                            : w.subject_id
                              ? 'Change subject…'
                              : 'Select subject…'}
                        </Text>
                        <Ionicons
                          name={w.showSubjectPicker ? 'chevron-up' : 'chevron-down'}
                          size={18}
                          color={Colors.mutedForeground}
                        />
                      </Pressable>
                      {w.showSubjectPicker
                        ? subjects.map((s) => (
                            <Pressable
                              key={s.id}
                              style={styles.card}
                              onPress={() =>
                                setWorkloads((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? {
                                          ...row,
                                          subject_id: s.id,
                                          showSubjectPicker: false,
                                        }
                                      : row,
                                  ),
                                )
                              }>
                              <Text style={styles.cardTitle}>{s.name}</Text>
                            </Pressable>
                          ))
                        : null}

                      <Text style={styles.hint}>Class (optional)</Text>
                      {w.class_id ? (
                        <View style={styles.tagRow}>
                          <Pressable
                            style={[styles.tagRemovable, { backgroundColor: `${hero}1A` }]}
                            onPress={() =>
                              setWorkloads((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? { ...row, class_id: '', showClassPicker: true }
                                    : row,
                                ),
                              )
                            }>
                            <Text style={[styles.tagText, { color: hero }]}>{classLabel}</Text>
                            <Ionicons name="close" size={14} color={hero} />
                          </Pressable>
                        </View>
                      ) : null}
                      <Pressable
                        style={styles.card}
                        onPress={() =>
                          setWorkloads((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, showClassPicker: !row.showClassPicker }
                                : { ...row, showClassPicker: false },
                            ),
                          )
                        }>
                        <Text style={styles.cardTitle}>
                          {w.showClassPicker
                            ? 'Hide classes'
                            : w.class_id
                              ? 'Change class…'
                              : 'Select class…'}
                        </Text>
                        <Ionicons
                          name={w.showClassPicker ? 'chevron-up' : 'chevron-down'}
                          size={18}
                          color={Colors.mutedForeground}
                        />
                      </Pressable>
                      {w.showClassPicker
                        ? classes.map((c) => (
                            <Pressable
                              key={c.id}
                              style={styles.card}
                              onPress={() =>
                                setWorkloads((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? {
                                          ...row,
                                          class_id: c.id,
                                          showClassPicker: false,
                                        }
                                      : row,
                                  ),
                                )
                              }>
                              <Text style={styles.cardTitle}>
                                {[c.name, c.stream].filter(Boolean).join(' · ')}
                              </Text>
                            </Pressable>
                          ))
                        : null}

                      <Text style={styles.hint}>Lessons / week</Text>
                      <TextInput
                        style={styles.input}
                        keyboardType="number-pad"
                        value={w.lessons_per_week}
                        onChangeText={(t) =>
                          setWorkloads((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, lessons_per_week: t } : row,
                            ),
                          )
                        }
                      />
                      <Pressable
                        onPress={() => setWorkloads((prev) => prev.filter((_, i) => i !== idx))}>
                        <Text style={styles.danger}>Remove</Text>
                      </Pressable>
                    </View>
                  );
                })}
              </>
            ) : null}

            <Text style={styles.label}>Note (optional)</Text>
            <TextInput
              style={styles.input}
              value={note}
              onChangeText={setNote}
              placeholder="Note for school admin…"
              placeholderTextColor={Colors.mutedForeground}
            />

            <Pressable
              style={[
                styles.submit,
                { backgroundColor: hero },
                (!canSubmit || submitting) && styles.submitDisabled,
              ]}
              disabled={!canSubmit || submitting}
              onPress={() => void submit()}>
              {submitting ? (
                <View style={styles.submitBusy}>
                  <ActivityIndicator color="#fff" />
                  {openingSchool ? <Text style={styles.submitText}>Opening your school…</Text> : null}
                </View>
              ) : (
                <Text style={styles.submitText}>
                  {role === 'parent' && students.length > 1
                    ? `Join for ${students.length} children`
                    : 'Join school'}
                </Text>
              )}
            </Pressable>
          </View>
        ) : null}

        {step === 'done' ? (
          <View style={styles.doneBox}>
            <View style={[styles.doneIcon, { backgroundColor: Colors.cardSky }]}>
              <Ionicons name={doneInfo.already ? 'time-outline' : 'paper-plane-outline'} size={30} color={hero} />
            </View>
            <Text style={styles.doneTitle}>{doneInfo.already ? 'Already waiting' : 'Request sent'}</Text>
            <Text style={styles.doneText}>
              {doneInfo.already
                ? school?.name
                  ? `Your request to ${school.name} is still waiting for approval.`
                  : 'Your request is still waiting for approval.'
                : role === 'parent' && doneInfo.created + doneInfo.alreadyCount > 1
                  ? `${doneInfo.created} new${doneInfo.alreadyCount ? ` · ${doneInfo.alreadyCount} already waiting` : ''}. ${school?.name || 'The school'} will approve them.`
                  : `${school?.name || 'The school'} will approve it. Once approved, the school opens from your dashboard.`}
            </Text>
            <Pressable
              style={[styles.submit, styles.doneBtn, { backgroundColor: hero }]}
              onPress={leave}
              accessibilityRole="button">
              <Text style={styles.submitText}>Done</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  content: { paddingHorizontal: 16 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  backText: { fontSize: 15, fontWeight: '600' },
  notNowTop: { paddingHorizontal: 4, paddingVertical: 4 },
  notNowTopText: { fontSize: 14, fontWeight: '600', color: Colors.mutedForeground },
  progressRow: { flexDirection: 'row', gap: 6, marginBottom: 16 },
  progressBar: { flex: 1, height: 4, borderRadius: 2 },
  title: { fontSize: 24, fontWeight: '800', color: Colors.ink },
  moduleDesc: {
    marginTop: 6,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.mutedForeground,
    marginBottom: 18,
  },
  stack: { gap: 10 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
    backgroundColor: Colors.white,
  },
  roleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 16,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.white,
  },
  notNowBtn: {
    marginTop: 4,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: 'transparent',
  },
  notNowText: { fontSize: 15, fontWeight: '700', color: Colors.foreground },
  pressed: { opacity: 0.85 },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.white,
  },
  searchInput: { flex: 1, paddingVertical: 12, fontSize: 15, color: Colors.ink },
  avatarImg: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#e2e8f0' },
  avatarFallback: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: { fontSize: 12, fontWeight: '800' },
  cardText: { flex: 1, minWidth: 0 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: Colors.ink },
  cardMeta: { marginTop: 2, fontSize: 12, color: Colors.mutedForeground },
  rejectedNote: { marginTop: 4, fontSize: 12, lineHeight: 17, color: '#B91C1C' },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 15,
    color: Colors.ink,
    backgroundColor: '#fff',
  },
  chip: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    overflow: 'hidden',
    fontWeight: '700',
    fontSize: 12,
    textTransform: 'capitalize',
  },
  label: { fontSize: 13, fontWeight: '700', color: Colors.ink, marginTop: 6 },
  hint: { fontSize: 12, color: Colors.mutedForeground },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  tag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  tagRemovable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    maxWidth: '100%',
  },
  tagText: { fontSize: 11, fontWeight: '700', textTransform: 'capitalize', maxWidth: 220 },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  pillText: { fontSize: 12, fontWeight: '700', textTransform: 'capitalize' },
  pillTextOn: { color: '#fff' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  checkLabel: { fontSize: 15, fontWeight: '600', color: Colors.ink },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  link: { fontSize: 13, fontWeight: '700' },
  workloadBox: {
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  danger: { color: '#DC2626', fontWeight: '700', fontSize: 13 },
  submit: {
    marginTop: 8,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  submitDisabled: { opacity: 0.45 },
  submitBusy: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  submitText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  doneBox: { alignItems: 'center', gap: 12, paddingTop: 48, paddingBottom: 24 },
  doneIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneTitle: { fontSize: 22, fontWeight: '800', color: Colors.ink },
  doneText: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.mutedForeground,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  doneBtn: { alignSelf: 'stretch', marginTop: 12 },
  joinedBox: {
    marginTop: 8,
    gap: 8,
    padding: 14,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
    backgroundColor: Colors.white,
  },
  joinedTitle: { fontSize: 14, fontWeight: '800', color: Colors.ink },
  joinedHint: { fontSize: 12, color: Colors.mutedForeground, marginBottom: 4 },
  joinedCard: {
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  joinedMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  leaveBtn: {
    alignSelf: 'flex-start',
    marginLeft: 50,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(220,38,38,0.35)',
  },
  leaveText: { fontSize: 12, fontWeight: '700', color: '#DC2626' },
  inviteCard: { flexDirection: 'column', alignItems: 'stretch' },
  inviteActions: { flexDirection: 'row', gap: 10, marginTop: 10 },
  inviteJoin: { flex: 1, borderRadius: 999, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  inviteJoinText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  inviteNotMe: { flex: 1, borderRadius: 999, paddingVertical: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Colors.border },
  inviteNotMeText: { color: Colors.ink, fontWeight: '700', fontSize: 14 },
  codeInput: { flex: 1, letterSpacing: 4, fontSize: 16 },
});
