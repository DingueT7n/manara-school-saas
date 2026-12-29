export type EntityId = string;
export type StudentStatus = "active" | "inactive";
export type TeacherStatus = "active" | "inactive";
export type TeacherMemorization = "asMuchAsPossible" | "quarter" | "half" | "moreThanHalf" | "completeQuran";
export type FeeStatus = "paid" | "pending" | "cancelled";
export type AttendanceStatus = "p" | "a" | "unknown";
export type QuranActivityType = "memorization" | "revision" | "matn";
export type QuranTargetType = "surah" | "hizb";
export type QuranProgressOutcome = "completed" | "partial" | "notCompleted";
export type SessionSubjectKind = "general" | "quran-memorization" | "quran-revision" | "matn";

export interface SessionOccurrence {
  id: EntityId | null; sessionId: EntityId; date: string;
  isPersisted: boolean; isScheduledDay: boolean; isCancelled: boolean;
  teacherId: EntityId | null; teacherName: string | null;
  startTime: string; durationMinutes: number; notes: string | null;
}

export interface QuranTargetInput {
  endSurahNumber?: number | null;
  matnName?: string | null;
  fromVerse?: number | null;
  toVerse?: number | null;
  activityType: QuranActivityType;
  targetType: QuranTargetType;
  surahNumber: number | null;
  fromAyah: number | null;
  toAyah: number | null;
  hizbNumber: number | null;
  notes: string | null;
}

export interface QuranProgressInput extends QuranTargetInput {
  outcome: QuranProgressOutcome;
}

export interface QuranTarget extends QuranTargetInput {
  id: EntityId;
  surahNameArabic: string | null;
  surahNameEnglish: string | null;
  displayReference: string;
  sortOrder: number;
}

export interface QuranProgress extends QuranProgressInput {
  id: EntityId;
  surahNameArabic: string | null;
  surahNameEnglish: string | null;
  displayReference: string;
  sortOrder: number;
}

export interface QuranSurahCatalogItem {
  number: number;
  nameArabic: string;
  nameEnglish: string;
  ayahCount: number;
}

export interface QuranHizbCatalogItem { number: number; }

export interface QuranCatalog {
  surahs: QuranSurahCatalogItem[];
  hizbs: QuranHizbCatalogItem[];
}

export interface BackupRestoreResponse {
  schemaVersion: string;
  mode: "replace" | "merge";
  dryRun: boolean;
  importedCounts: Record<string, number>;
  warnings: string[];
}

export interface ProfileImageResponse {
  fileId: EntityId | null;
  url: string;
  isDefault: boolean;
}


export interface GroupLookup {
  id: EntityId;
  name: string;
  level: string;
  room: string | null;
  teacherId: EntityId | null;
  teacherName: string | null;
  teacherIds?: EntityId[];
  canManageSessions?: boolean;
  canEditGroup?: boolean;
}

export interface TeacherLookup { id: EntityId; name: string; }

export interface StudentLevelLookup {
  id: EntityId;
  name: string;
  isActive: boolean;
  isDefault: boolean;
  sortOrder: number;
}

export interface SchoolSubjectLookup {
  id: EntityId;
  name: string;
  isActive: boolean;
  sortOrder: number;
}

export interface SessionSubjectLookup {
  id: EntityId;
  code: string;
  name: string;
  icon: string | null;
  kind: SessionSubjectKind;
  isActive: boolean;
  sortOrder: number;
}

export interface SessionSubject extends SessionSubjectLookup {
  description: string | null;
  sessionsCount: number;
  createdAtUtc: string;
  lastModifiedUtc: string | null;
}

export interface SchoolReferenceData {
  groups: GroupLookup[];
  teachers: TeacherLookup[];
  quranLevels: StudentLevelLookup[];
  schoolLevels: StudentLevelLookup[];
  subjects: SchoolSubjectLookup[];
  sessionSubjects: SessionSubjectLookup[];
}

export interface StudentLookup {
  id: EntityId;
  code: string;
  fullName: string;
  memorizedJuz: number;
  groupId: EntityId | null;
  groupName: string | null;
  quranLevel: string | null;
  schoolLevel: string | null;
}


export interface SessionLookup {
  id: EntityId;
  groupId: EntityId;
  groupName: string;
  teacherId: EntityId | null;
  teacherName: string | null;
  day: string;
  startTime: string;
  durationMinutes: number;
  period: string;
  sessionSubjectId: EntityId | null;
  subject: string;
  subjectName: string;
  subjectIcon: string | null;
  subjectKind: SessionSubjectKind;
  surah: string | null;
}

export interface ExamLookup {
  id: EntityId;
  title: string;
  type: string;
  groupId: EntityId;
  groupName: string;
  examDate: string | null;
  maxScore: number;
}

export interface DashboardStudent {
  id: EntityId;
  fullName: string;
  groupName: string | null;
  memorizedJuz: number;
}

export interface DashboardSession {
  id: EntityId;
  groupId: EntityId;
  groupName: string;
  day: string;
  startTime: string;
  durationMinutes: number;
  period: string;
  sessionSubjectId: EntityId | null;
  subject: string;
  subjectName: string;
  subjectIcon: string | null;
  subjectKind: SessionSubjectKind;
  surah: string | null;
}

export interface DashboardAttendanceDay {
  date: string;
  present: number;
  absent: number;
  total: number;
  attendanceRate: number;
}

export interface DashboardBreakdown {
  key: string;
  label: string;
  value: number;
}

export interface SchoolDashboard {
  activeStudents: number;
  activeTeachers: number;
  groups: number;
  sessions: number;
  absentToday: number;
  presentToday: number;
  attendanceRecordedToday: number;
  attendanceRateToday: number;
  sessionsToday: number;
  studentsWithoutGroup: number;
  disciplineLast30Days: number;
  attendanceTrend: DashboardAttendanceDay[];
  studentsByQuranLevel: DashboardBreakdown[];
  sessionsBySubject: DashboardBreakdown[];
  topStudents: DashboardStudent[];
  recentSessions: DashboardSession[];
}

export interface TeacherGroupSummary {
  id: EntityId;
  name: string;
}

export interface Teacher {
  id: EntityId;
  name: string;
  phone: string | null;
  degree: string | null;
  position: string | null;
  memorization: TeacherMemorization;
  status: TeacherStatus;
  hireDate: string | null;
  salary: number | null;
  groups: TeacherGroupSummary[];
  createdAtUtc: string;
  lastModifiedUtc: string | null;
  profileImageUrl: string;
}

export interface Group {
  id: EntityId;
  name: string;
  level: string;
  teacherId: EntityId | null;
  teacherName: string | null;
  room: string | null;
  sessPerWeek: number;
  scheduleTime: string | null;
  studentsCount: number;
  sessionsCount: number;
  createdAtUtc: string;
  lastModifiedUtc: string | null;
  teachers: GroupTeacherAssignment[];
}

export interface GroupTeacherAssignment {
  teacherId: EntityId;
  teacherName: string;
  isPrimary: boolean;
  canManageAttendance: boolean;
  canManageAssessments: boolean;
  canManageSessions: boolean;
}


export type StudentLevelKind = "quran" | "school";

export interface StudentLevelDefinition {
  id: EntityId;
  kind: StudentLevelKind;
  code: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  isDefault: boolean;
  studentsCount: number;
  createdAtUtc: string;
  lastModifiedUtc: string | null;
}

export interface SchoolSubject {
  id: EntityId;
  code: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  gradesCount: number;
  createdAtUtc: string;
  lastModifiedUtc: string | null;
}

export interface StudentAcademicGradeInput {
  subjectId: EntityId;
  termNumber: number;
  score: number;
  maxScore: number;
  coefficient: number;
  notes: string | null;
}

export interface PrintBranding {
  tenantName: string;
  tenantLogoUrl: string | null;
}

export interface StudentPrintRow {
  id: EntityId;
  code: string;
  fullName: string;
  dateOfBirth: string | null;
  groupName: string | null;
  schoolLevel: string | null;
  quranLevel: string | null;
  sex: string;
  guardianName: string | null;
  guardianPhone: string | null;
  presentCount: number;
  absentCount: number;
  disciplineCount: number;
}

export interface StudentListPrintReport {
  branding: PrintBranding;
  students: StudentPrintRow[];
  totalCount: number;
  isTruncated: boolean;
}

export interface GroupTeacherPrintRow {
  id: EntityId;
  name: string;
  phone: string | null;
  degree: string | null;
  position: string | null;
  memorization: TeacherMemorization;
}

export interface GroupPrintReport {
  branding: PrintBranding;
  groupId: EntityId;
  groupName: string;
  level: string;
  room: string | null;
  sessionsPerWeek: number;
  scheduleTime: string | null;
  teachers: GroupTeacherPrintRow[];
  students: StudentPrintRow[];
}

export interface TeacherPrintRow {
  id: EntityId;
  name: string;
  phone: string | null;
  degree: string | null;
  position: string | null;
  memorization: TeacherMemorization;
  status: string;
  hireDate: string | null;
  groups: string[];
}

export interface TeacherListPrintReport {
  branding: PrintBranding;
  teachers: TeacherPrintRow[];
}

export interface SchedulePrintRow {
  sessionId: EntityId;
  groupId: EntityId;
  groupName: string;
  day: string;
  startTime: string;
  durationMinutes: number;
  period: string;
  subjectName: string;
  subjectIcon: string | null;
  teacherName: string | null;
  room: string | null;
  notes: string | null;
}

export interface SchedulePrintReport {
  branding: PrintBranding;
  sessions: SchedulePrintRow[];
}

export interface SessionAttendancePrintRow {
  attendanceId: EntityId;
  studentId: EntityId;
  studentCode: string;
  studentName: string;
  date: string;
  status: AttendanceStatus;
  notes: string | null;
  memorization: QuranProgress[];
  revision: QuranProgress[];
  matn?: QuranProgress[];
}

export interface SessionAttendancePrintReport {
  branding: PrintBranding;
  sessionId: EntityId;
  groupName: string;
  day: string;
  startTime: string;
  durationMinutes: number;
  subjectName: string;
  teacherName: string | null;
  room: string | null;
  attendance: SessionAttendancePrintRow[];
  totalCount: number;
  isTruncated: boolean;
}

export interface StudentAttendanceHistoryItem {
  attendanceId: EntityId;
  date: string;
  status: AttendanceStatus;
  groupName: string;
  subjectName: string;
  sessionDay: string | null;
  sessionStartTime: string | null;
  attendanceNotes: string | null;
  memorization: QuranProgress[];
  revision: QuranProgress[];
  matn?: QuranProgress[];
  recordedBy: AttendanceRecordedBy | null;
}

export interface StudentAttendanceHistoryPrintReport {
  branding: PrintBranding;
  studentId: EntityId;
  studentCode: string;
  studentName: string;
  groupName: string | null;
  attendance: StudentAttendanceHistoryItem[];
  totalCount: number;
  isTruncated: boolean;
}

export interface StudentAcademicGrade extends StudentAcademicGradeInput {
  id: EntityId;
  subjectName: string;
  normalizedScore: number;
}

export interface AcademicTermSummary {
  termNumber: number;
  average: number | null;
  gradedSubjects: number;
}

export interface AcademicSubjectSummary {
  subjectId: EntityId;
  subjectName: string;
  average: number;
  termScores: Record<string, number>;
}

export interface StudentAcademicRecord {
  id: EntityId;
  studentId: EntityId;
  schoolLevelId: EntityId;
  schoolLevelName: string;
  academicYear: string;
  isCurrent: boolean;
  notes: string | null;
  overallAverage: number | null;
  termAverages: AcademicTermSummary[];
  bestSubjects: AcademicSubjectSummary[];
  weakestSubjects: AcademicSubjectSummary[];
  grades: StudentAcademicGrade[];
  createdAtUtc: string;
  lastModifiedUtc: string | null;
}

export interface SaveStudentAcademicRecord {
  schoolLevelId: EntityId;
  academicYear: string;
  isCurrent: boolean;
  notes: string | null;
  grades: StudentAcademicGradeInput[];
}

export interface StudentGroupSummary {
  id: EntityId;
  name: string;
  teacherId: EntityId | null;
  teacherName: string | null;
}

export interface Student {
  id: EntityId;
  code: string;
  firstName: string;
  lastName: string;
  dob: string | null;
  birthPlace: string | null;
  sex: string;
  groupId: EntityId | null;
  quranLevelId: EntityId | null;
  level: string | null;
  schoolLevelId: EntityId | null;
  schoolLevel: string | null;
  guardian: string | null;
  phone: string | null;
  address: string | null;
  status: StudentStatus;
  memorizedJuz: number;
  fatherJob: string | null;
  motherName: string | null;
  motherJob: string | null;
  motherStatus: string | null;
  siblingsCount: number;
  parentSpaceRegistered: boolean;
  healthStatus: string | null;
  group: StudentGroupSummary | null;
  createdAtUtc: string;
  lastModifiedUtc: string | null;
  profileImageUrl: string;
}

export interface Session {
  id: EntityId;
  groupId: EntityId;
  groupName: string;
  teacherId: EntityId | null;
  teacherName: string | null;
  day: string;
  startTime: string;
  durationMin: number;
  period: string | null;
  sessionSubjectId: EntityId | null;
  subject: string;
  subjectName: string;
  subjectIcon: string | null;
  subjectKind: SessionSubjectKind;
  surah: string | null;
  fromAya: string | null;
  toAya: string | null;
  mtnName: string | null;
  notes: string | null;
  createdAtUtc: string;
  lastModifiedUtc: string | null;
  quranTargets: QuranTarget[];
}

export interface AttendanceRecord {
  revision?: string | null;
  id: EntityId;
  sessionId: EntityId;
  studentId: EntityId;
  studentFirstName: string;
  studentLastName: string;
  date: string;
  status: AttendanceStatus;
  hifzSurah: string | null;
  hifzFrom: string | null;
  hifzTo: string | null;
  hifzNotes: string | null;
  createdAtUtc: string;
  lastModifiedUtc: string | null;
  quranProgress: QuranProgress[];
  sessionDay?: string | null;
  sessionStartTime?: string | null;
  sessionSubject?: string | null;
  recordedBy?: AttendanceRecordedBy | null;
}

export interface HifzLog {
  id: EntityId;
  studentId: EntityId;
  sessionId: EntityId;
  date: string;
  status: AttendanceStatus;
  hifzSurah: string | null;
  hifzFrom: string | null;
  hifzTo: string | null;
  hifzNotes: string | null;
  sessionDay: string | null;
  sessionStartTime: string | null;
  memorization: QuranProgress[];
  revision: QuranProgress[];
  matn?: QuranProgress[];
  recordedBy: AttendanceRecordedBy | null;
}

export interface StudentCardBranding {
  tenantName: string;
  tenantLogoUrl: string | null;
}

export interface StudentCardItem {
  id: EntityId;
  code: string;
  firstName: string;
  lastName: string;
  fullName: string;
  dateOfBirth: string | null;
  sex: string;
  quranLevel: string | null;
  schoolLevel: string | null;
  groupId: EntityId | null;
  groupName: string | null;
  profileImageUrl: string;
  guardianName: string | null;
  guardianPhone: string | null;
}

export interface StudentCardDocument {
  branding: StudentCardBranding;
  student: StudentCardItem;
}

export interface StudentCardPage {
  branding: StudentCardBranding;
  items: StudentCardItem[];
  nextCursor: string | null;
  hasNextPage: boolean;
  totalCount: number | null;
}

export interface StudentScanSession {
  mtnName?: string | null;
  id: EntityId;
  groupId: EntityId;
  groupName: string;
  teacherId: EntityId | null;
  teacherName: string | null;
  day: string;
  startTime: string;
  durationMinutes: number;
  period: string;
  sessionSubjectId: EntityId | null;
  subjectCode: string;
  subjectName: string;
  subjectIcon: string | null;
  subjectKind: SessionSubjectKind;
  quranTargets: QuranTarget[];
  currentAttendance: {
    attendanceId: EntityId;
    status: AttendanceStatus;
    hifzSurah: string | null;
    hifzFrom: string | null;
    hifzTo: string | null;
    notes: string | null;
    quranProgress: QuranProgress[];
    recordedBy: AttendanceRecordedBy | null;
  } | null;
  previousAttendance: {
    attendanceId: EntityId;
    date: string;
    status: AttendanceStatus;
    hifzSurah: string | null;
    hifzFrom: string | null;
    hifzTo: string | null;
    notes: string | null;
    quranProgress: QuranProgress[];
    recordedBy: AttendanceRecordedBy | null;
  } | null;
}

export interface StudentScanContext {
  student: {
    id: EntityId;
    code: string;
    firstName: string;
    lastName: string;
    fullName: string;
    groupId: EntityId | null;
    groupName: string | null;
    quranLevel: string | null;
    schoolLevel: string | null;
    profileImageUrl: string;
  };
  requestedDate: string;
  suggestedSessionId: EntityId | null;
  sessions: StudentScanSession[];
  lastPerformance: {
    attendanceId: EntityId;
    sessionId: EntityId;
    date: string;
    attendanceStatus: AttendanceStatus;
    sessionSubject: string;
    hifzSurah: string | null;
    hifzFrom: string | null;
    hifzTo: string | null;
    notes: string | null;
    quranProgress: QuranProgress[];
    recordedBy: AttendanceRecordedBy | null;
  } | null;
  recentDiscipline: Array<{
    id: EntityId;
    sessionId: EntityId | null;
    occurredOn: string;
    punishment: string;
    method: string;
    reason: string;
    notes: string | null;
  }>;
  quranContinuation: {
    lastSurahNumber: number;
    lastSurahName: string;
    lastFromAyah: number | null;
    lastToAyah: number | null;
    lastOutcome: QuranProgressOutcome;
    suggestedSurahNumber: number;
    suggestedSurahName: string;
    suggestedFromAyah: number | null;
    advancedToNextSurah: boolean;
    notes: string | null;
  } | null;
}

export interface AttendanceRecordedBy {
  userId: EntityId;
  displayName: string | null;
  recordedAtUtc: string;
  isUpdate: boolean;
}

export interface DisciplineRecord {
  id: EntityId;
  studentId: EntityId;
  studentName: string;
  sessionId: EntityId | null;
  occurredOn: string;
  punishment: string;
  method: string;
  reason: string;
  notes: string | null;
  createdAtUtc: string;
  createdBy: EntityId;
  lastModifiedUtc: string | null;
}

export interface DisciplineMethodCount { method: string; count: number; }
export interface StudentDisciplineCount { studentId: EntityId; studentName: string; count: number; }
export interface DisciplineSummary {
  totalRecords: number;
  uniqueStudents: number;
  byMethod: DisciplineMethodCount[];
  topStudents: StudentDisciplineCount[];
}

export interface AttendanceReport {
  studentId: EntityId;
  studentName: string;
  presentCount: number;
  absentCount: number;
  totalCount: number;
}

export interface AbsentTodayResponse {
  count: number;
}

export interface Exam {
  id: EntityId;
  title: string;
  type: string;
  groupId: EntityId;
  groupName: string;
  examDate: string | null;
  maxScore: number;
  avgScore: number;
  result: string;
  createdAtUtc: string;
  lastModifiedUtc: string | null;
}

export interface ExamScore {
  id: EntityId;
  examId: EntityId;
  studentId: EntityId;
  studentFirstName: string;
  studentLastName: string;
  score: number;
  notes: string | null;
  createdAtUtc: string;
  lastModifiedUtc: string | null;
  examTitle?: string | null;
  examType?: string | null;
  examDate?: string | null;
  examMaxScore?: number | null;
}

export interface SaveExamScoresResponse {
  examId: EntityId;
  avgScore: number;
  result: string;
  scores: ExamScore[];
}

export interface Fee {
  id: EntityId;
  studentId: EntityId;
  studentFirstName: string;
  studentLastName: string;
  groupId: EntityId | null;
  groupName: string | null;
  month: string;
  status: FeeStatus;
  payDate: string | null;
  amount: number;
  method: string | null;
  createdAtUtc: string;
  lastModifiedUtc: string | null;
}

export interface StudentDetail extends Student {
  /** Stable file identity; short-lived URLs must never be persisted. */
  profileImageFileId?: EntityId | null;
  /** Pre-authorized URL for the detail view, when private media is enabled. */
  profileImageDirectUrl?: string | null;
  profileImageDirectUrlExpiresAtUtc?: string | null;
  attendances: AttendanceRecord[];
  fees: Fee[];
  examScores: ExamScore[];
  disciplineRecords: DisciplineRecord[];
  disciplineTotalCount: number;
  academicRecords: StudentAcademicRecord[];
}

export interface SchoolConfigResponse {
  values: Record<string, string>;
}

export interface TenantMember {
  userId: EntityId;
  displayName: string;
  email: string | null;
  role: string;
  isDeleted: boolean;
  isOwner: boolean;
}

export interface TenantInvitation {
  id: EntityId;
  email: string;
  role: string;
  expiresAtUtc: string;
  createdAtUtc: string;
  acceptedAtUtc: string | null;
  revokedAtUtc: string | null;
}

export type TenantInvitationListResponse = CursorPagedResponse<TenantInvitation>;

export interface TenantInvitationCreatedResponse {
  email: string;
  role: string;
  invitationToken: string;
  expiresAtUtc: string;
}

export interface AuditLogEntry {
  id: EntityId;
  userId: EntityId | null;
  username: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  details: string | null;
  endpoint: string | null;
  succeeded: boolean;
  failureReason: string | null;
  createdAtUtc: string;
}

export interface AuditLogListResponse {
  data: AuditLogEntry[];
  nextCursor: string | null;
  hasNextPage: boolean;
  totalCount: number | null;
}

export const STUDENT_STATUS_LABELS: Record<StudentStatus, string> = {
  active: "نشط",
  inactive: "غير نشط",
};

export const TEACHER_STATUS_LABELS: Record<TeacherStatus, string> = {
  active: "نشط",
  inactive: "غير نشط",
};

export const TEACHER_MEMORIZATION_LABELS: Record<TeacherMemorization, string> = {
  asMuchAsPossible: "ما تيسر",
  quarter: "الربع",
  half: "النصف",
  moreThanHalf: "أكثر من النصف",
  completeQuran: "القرآن الكريم كاملاً",
};

export const FEE_STATUS_LABELS: Record<FeeStatus, string> = {
  paid: "مدفوع",
  pending: "غير مدفوع",
  cancelled: "ملغي",
};

export function nullableDate(value: string): string | null {
  return value.trim() ? value : null;
}

export const SUBJ: Record<string, { icon: string; label: string; cls: string }> = {
  hifz:  { icon: "📖", label: "تحفيظ القرآن",  cls: "s-hifz" },
  rev:   { icon: "🔄", label: "مراجعة",         cls: "s-rev"  },
  tila:  { icon: "🎵", label: "أحكام التلاوة",  cls: "s-tila" },
  sira:  { icon: "🌙", label: "السيرة النبوية", cls: "s-sira" },
  fiqh:  { icon: "📐", label: "فقه وعقيدة",     cls: "s-fiqh" },
  mtn:   { icon: "📜", label: "متون علمية",     cls: "s-mtn"  },
  other: { icon: "📝", label: "أخرى",           cls: "s-other"},
};

export const SURAHS = [
  "الفاتحة","البقرة","آل عمران","النساء","المائدة","الأنعام","الأعراف","الأنفال",
  "التوبة","يونس","هود","يوسف","الرعد","إبراهيم","الحجر","النحل","الإسراء","الكهف",
  "مريم","طه","الأنبياء","الحج","المؤمنون","النور","الفرقان","الشعراء","النمل","القصص",
  "العنكبوت","الروم","لقمان","السجدة","الأحزاب","سبأ","فاطر","يس","الصافات","ص",
  "الزمر","غافر","فصلت","الشورى","الزخرف","الدخان","الجاثية","الأحقاف","محمد","الفتح",
  "الحجرات","ق","الذاريات","الطور","النجم","القمر","الرحمن","الواقعة","الحديد","المجادلة",
  "الحشر","الممتحنة","الصف","الجمعة","المنافقون","التغابن","الطلاق","التحريم","الملك",
  "القلم","الحاقة","المعارج","نوح","الجن","المزمل","المدثر","القيامة","الإنسان","المرسلات",
  "النبأ","النازعات","عبس","التكوير","الانفطار","المطففين","الانشقاق","البروج","الطارق",
  "الأعلى","الغاشية","الفجر","البلد","الشمس","الليل","الضحى","الشرح","التين","العلق",
  "القدر","البينة","الزلزلة","العاديات","القارعة","التكاثر","العصر","الهمزة","الفيل",
  "قريش","الماعون","الكوثر","الكافرون","النصر","المسد","الإخلاص","الفلق","الناس",
];

export const SURAH_AYAH_COUNT: Record<string, number> = {
  "الفاتحة":7,"البقرة":286,"آل عمران":200,"النساء":176,"المائدة":120,"الأنعام":165,
  "الأعراف":206,"الأنفال":75,"التوبة":129,"يونس":109,"هود":123,"يوسف":111,
  "الرعد":43,"إبراهيم":52,"الحجر":99,"النحل":128,"الإسراء":111,"الكهف":110,
  "مريم":98,"طه":135,"الأنبياء":112,"الحج":78,"المؤمنون":118,"النور":64,
  "الفرقان":77,"الشعراء":227,"النمل":93,"القصص":88,"العنكبوت":69,"الروم":60,
  "لقمان":34,"السجدة":30,"الأحزاب":73,"سبأ":54,"فاطر":45,"يس":83,
  "الصافات":182,"ص":88,"الزمر":75,"غافر":85,"فصلت":54,"الشورى":53,
  "الزخرف":89,"الدخان":59,"الجاثية":37,"الأحقاف":35,"محمد":38,"الفتح":29,
  "الحجرات":18,"ق":45,"الذاريات":60,"الطور":49,"النجم":62,"القمر":55,
  "الرحمن":78,"الواقعة":96,"الحديد":29,"المجادلة":22,"الحشر":24,"الممتحنة":13,
  "الصف":14,"الجمعة":11,"المنافقون":11,"التغابن":18,"الطلاق":12,"التحريم":12,
  "الملك":30,"القلم":52,"الحاقة":52,"المعارج":44,"نوح":28,"الجن":28,
  "المزمل":20,"المدثر":56,"القيامة":40,"الإنسان":31,"المرسلات":50,"النبأ":40,
  "النازعات":46,"عبس":42,"التكوير":29,"الانفطار":19,"المطففين":36,"الانشقاق":25,
  "البروج":22,"الطارق":17,"الأعلى":19,"الغاشية":26,"الفجر":30,"البلد":20,
  "الشمس":15,"الليل":21,"الضحى":11,"الشرح":8,"التين":8,"العلق":19,
  "القدر":5,"البينة":8,"الزلزلة":8,"العاديات":11,"القارعة":11,"التكاثر":8,
  "العصر":3,"الهمزة":9,"الفيل":5,"قريش":4,"الماعون":7,"الكوثر":3,
  "الكافرون":6,"النصر":3,"المسد":5,"الإخلاص":4,"الفلق":5,"الناس":6,
};

/**
 * Local catalog used when the API catalog is temporarily unavailable. The API remains
 * authoritative, but session and attendance forms must never render an empty Surah list.
 */
export const FALLBACK_QURAN_CATALOG: QuranCatalog = {
  surahs: SURAHS.map((nameArabic, index) => ({
    number: index + 1,
    nameArabic,
    nameEnglish: "",
    ayahCount: SURAH_AYAH_COUNT[nameArabic] || 0,
  })),
  hizbs: Array.from({ length: 60 }, (_, index) => ({ number: index + 1 })),
};

export function fmt12(t?: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const ampm = h < 12 ? "ص" : "م";
  const hh = h % 12 || 12;
  return `${hh}:${String(m).padStart(2, "0")} ${ampm}`;
}

const DAY_LABELS: Record<string, string> = {
  sunday: "الأحد",
  monday: "الاثنين",
  tuesday: "الثلاثاء",
  wednesday: "الأربعاء",
  thursday: "الخميس",
  friday: "الجمعة",
  saturday: "السبت",
  "الأحد": "الأحد",
  "الاحد": "الأحد",
  "الاثنين": "الاثنين",
  "الإثنين": "الاثنين",
  "الثلاثاء": "الثلاثاء",
  "الأربعاء": "الأربعاء",
  "الاربعاء": "الأربعاء",
  "الخميس": "الخميس",
  "الجمعة": "الجمعة",
  "السبت": "السبت",
};

export function dayLabel(day?: string | null): string {
  if (!day) return "";
  return DAY_LABELS[day.trim().toLowerCase()] || day;
}
export interface CursorPagedResponse<T> {
  items: T[];
  nextCursor: string | null;
  hasNextPage: boolean;
  totalCount: number | null;
}
export interface TenantBranding {
  displayName: string;
  logoUrl: string | null;
  primaryColor: string | null;
  supportEmail: string | null;
  logoFileId: string | null;
  logoDirectUrl?: string | null;
  logoDirectUrlExpiresAtUtc?: string | null;
}
export interface AttendanceDisciplinePrintItem {
  id: EntityId;
  occurredOn: string;
  punishment: string;
  method: string;
  reason: string;
  notes: string | null;
}

export interface AttendanceSessionDetailPrintRow {
  sessionId: EntityId;
  attendanceId: EntityId | null;
  date: string;
  status: AttendanceStatus;
  isMarked: boolean;
  groupName: string;
  sessionDay: string;
  sessionStartTime: string;
  durationMinutes: number;
  subjectName: string;
  teacherName: string | null;
  room: string | null;
  sessionNotes: string | null;
  attendanceNotes: string | null;
  memorization: QuranProgress[];
  revision: QuranProgress[];
  matn?: QuranProgress[];
  discipline: AttendanceDisciplinePrintItem[];
}

export interface StudentAttendanceDetailPrintReport {
  branding: PrintBranding;
  studentId: EntityId;
  studentCode: string;
  studentName: string;
  groupName: string | null;
  fromDate: string;
  toDate: string;
  sessions: AttendanceSessionDetailPrintRow[];
}

export interface GroupAttendanceDetailStudent {
  studentId: EntityId;
  studentCode: string;
  studentName: string;
  status: StudentStatus;
  sessions: AttendanceSessionDetailPrintRow[];
}

export interface GroupAttendanceDetailPrintReport {
  branding: PrintBranding;
  groupId: EntityId;
  groupName: string;
  fromDate: string;
  toDate: string;
  students: GroupAttendanceDetailStudent[];
}

export interface GenderCount {
  male: number;
  female: number;
}

export interface TeacherEducationSummary {
  teacherId: EntityId;
  teacherName: string;
  position: string | null;
  studentsCount: number;
  memorization: TeacherMemorization;
}

export interface QuranMemorizationPoint {
  date: string;
  surahNumber: number;
  surahName: string;
  ayah: number | null;
}

export interface TeacherQuranStudentFollowUp {
  studentId: EntityId;
  firstName: string;
  lastName: string;
  sex: string;
  fromPoint: QuranMemorizationPoint | null;
  toPoint: QuranMemorizationPoint | null;
}

export interface TeacherQuranFollowUp {
  teacherId: EntityId;
  teacherName: string;
  position: string | null;
  degree: string | null;
  trimesterNumber: number;
  trimesterLabel: string;
  year: number;
  monthsArabic: string[];
  students: TeacherQuranStudentFollowUp[];
  maleCount: number;
  femaleCount: number;
}

export interface QuranEducationStatisticsReport {
  branding: PrintBranding;
  directorateTitle: string;
  documentTitle: string;
  previousYear: number;
  currentYear: number;
  fromDate: string;
  toDate: string;
  summary: {
    schoolName: string;
    city: string;
    classesCount: number;
    groupsCount: number;
  };
  youngChildren: {
    underFive: GenderCount;
    fiveToSix: GenderCount;
  };
  enrolledStudents: {
    primary: GenderCount;
    middle: GenderCount;
    secondary: GenderCount;
    university: GenderCount;
  };
  teachers: TeacherEducationSummary[];
  teacherFollowUps: TeacherQuranFollowUp[];
}
