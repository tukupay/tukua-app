/**
 * Per-school portal module gate. Matches Desk `@cbe/shared` schoolHasModule:
 * null / missing / ["*"] = all enabled. Admin + core tiles always show.
 */

export type SchoolModuleKey =
  | 'admin'
  | 'accounts'
  | 'assessment'
  | 'discipline'
  | 'calendar'
  | 'library'
  | 'hostel'
  | 'transport'
  | 'canteen'
  | 'elearning'
  | 'meetings'
  | 'bulksms'
  | 'store'
  | 'security'
  | 'core';

export function parseEnabledModules(raw: unknown): string[] | null {
  if (raw == null || raw === '') return null;
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '*' || trimmed === '["*"]') return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      return trimmed.split(/[,\s]+/).filter(Boolean);
    }
  }
  return null;
}

/** True when this school may show the module. */
export function schoolHasModule(
  enabledModules: unknown,
  moduleKey: SchoolModuleKey | string,
): boolean {
  if (moduleKey === 'core' || moduleKey === 'admin') return true;
  const list = parseEnabledModules(enabledModules);
  if (list == null || list.length === 0) return true;
  if (list.includes('*')) return true;
  if (!list.includes('policy:explicit') && list.some(k=>k.startsWith('ext.')) &&
      list.every(k=>['admin','website','off:desk_voice'].includes(k) || k.startsWith('ext.'))) return true;
  return list.includes(String(moduleKey));
}

/** Dashboard action `id` → school module. Unlisted ids stay core (always shown). */
export const DASHBOARD_ACTION_MODULE: Record<string, SchoolModuleKey> = {
  'fleet-map': 'transport',
  learn: 'elearning',
  'school-fees': 'accounts',
  'admin-accounts': 'accounts',
  bursary: 'accounts',
  assessments: 'assessment',
  'my-grades': 'assessment',
  'my-assignments': 'assessment',
  'my-progress': 'assessment',
  'enter-marks': 'assessment',
  'scan-marks': 'assessment',
  reports: 'assessment',
  progress: 'assessment',
  library: 'library',
  discipline: 'discipline',
  'my-discipline': 'discipline',
  events: 'calendar',
  'school-events': 'calendar',
  attendance: 'calendar',
  'my-attendance': 'calendar',
  'my-timetable': 'calendar',
  transport: 'transport',
  trips: 'transport',
  'pocket-money': 'canteen',
  elearning: 'elearning',
  courses: 'elearning',
  meetings: 'meetings',
  'daily-attendance': 'security',
  'attendance-scanner': 'security',
  'gate-qr': 'security',
  'face-enroll': 'security',
  'class-lists': 'admin',
  approvals: 'admin',
  'school-overview': 'admin',
  'admin-students': 'admin',
  'admin-teachers': 'admin',
  'admin-parents': 'admin',
  'admit-student': 'admin',
  teachers: 'admin',
};

export function activeModules(selected: {enabledModules?:string[]|null}|null, schools:{enabledModules?:string[]|null}[]) {
  return (selected ?? (schools.length===1 ? schools[0] : null))?.enabledModules ?? null;
}

// Apply both the school module and the linked learner's audience switches on direct entry.
const screens: Record<string, [SchoolModuleKey,string?]> = {};
function register(module:SchoolModuleKey, key:string|undefined, names:string) {
  for(const name of names.split(' ')) screens[name] = [module,key];
}
register('accounts','fees','Accounts SchoolPaymentsPending ReceiptView AdminAccounts Bursary');
register('assessment','exams','Assessments StudentGrades StudentExamDetail EnterMarks EnterMarksEntry TeacherMarksheet ScanMarksheet');
register('assessment','reports','ParentReportForm ParentClassAnalysis TeacherReports TeacherProgress');
register('assessment','homework','StudentAssignments');
register('calendar','attendance','Attendance StudentAttendance ClassRegister');
register('calendar','timetable','TeacherTimetable');
register('calendar','calendar','Events');
register('discipline','discipline','Discipline DisciplineDetail DisciplineStudent EditDisciplineIncident RecordDiscipline');
register('library','library','Library');
register('transport','transport','Transport FleetMap');
register('canteen','canteen','StudentPocketMoney');
register('core','clubs','Clubs');
register('security',undefined,'SecurityHome SecurityFaceEnroll SecurityDailyAttendance FaceSelfEnroll GateQr GateCheckIn');
register('meetings',undefined,'Meetings MeetingRoom');
register('bulksms','messages','BulkSms');
const aliases:Record<string,string>={ fees:'Accounts','school-fees':'Accounts', accounts:'Accounts',deposit:'Accounts','other-payments':'Accounts',statements:'Accounts',bursary:'Bursary',reports:'ParentReportForm',
  grades:'StudentGrades','my-grades':'StudentGrades',assessment:'Assessments',assessments:'Assessments',assignments:'StudentAssignments',
  'pocket-money':'StudentPocketMoney',canteen:'StudentPocketMoney',discipline:'Discipline',transport:'Transport',
  attendance:'Attendance',library:'Library',events:'Events',calendar:'Events',timetable:'TeacherTimetable',meetings:'Meetings',
  security:'SecurityHome',bulksms:'BulkSms',clubs:'Clubs' };

export function screenAllowed(name:string, modules:unknown, flags: Record<string,boolean>={}, path='') {
  if(name==='DeskModule') {
    const segment=path.split(/[?#]/)[0].split('/').filter(p=>p && !['parent','teacher','student'].includes(p))[0];
    if (!segment) return true;
    if(!aliases[segment]) return schoolHasModule(modules,DASHBOARD_ACTION_MODULE[segment] ?? (['hostel','store','elearning'].includes(segment)?segment:'core'));
    name=aliases[segment];
  }
  const rule=screens[name];
  return !rule || (schoolHasModule(modules,rule[0]) && (!rule[1] || flags[rule[1]]!==false));
}
