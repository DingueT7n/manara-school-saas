import type { ReportFormat } from "../../reports/printDocument";
import { studentApi } from "../api/studentApi";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { QuranTargetSummary } from "../../quran/components/QuranTargetSummary";
import { Modal } from "../../../shared/ui/Modal";
import {
  AcademicRecordEditor,
  createAcademicRecordDraft,
  toAcademicRecordPayload,
  validateAcademicRecordDraft,
  type AcademicRecordDraft,
} from "../components/AcademicRecordEditor";
import { ProfileImage, validateProfileImageFile } from "../../../shared/media/ProfileImage";
import { useApi } from "../../../shared/hooks/useApi";
import { useAuth } from "../../../shared/session/useAuth";
import { useSchoolReferenceData } from "../../reference-data/useSchoolReferenceData";
import type { StudentDetail } from "../../../shared/contracts/index";
import { FEE_STATUS_LABELS, SUBJ, dayLabel, fmt12 } from "../../../shared/contracts/index";
import type { StudentAcademicRecord } from "../../../shared/contracts/index";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";
import { printStudentAttendanceHistoryReport } from "../../reports/printReports";

const attendanceLabels: Record<string, string> = {
  p: "حاضر",
  a: "غائب",
  unknown: "غير محدد",
};

const attendanceClasses: Record<string, string> = {
  p: "bg",
  a: "br",
  unknown: "bgy",
};

export default function StudentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { isAdmin, isTeacher, isStudent, canWrite, refreshProfile, user, tenant } = useAuth();
  const canViewDiscipline = isAdmin || isTeacher;
  const { data: student, loading, error, refetch: refetchStudent } = useApi<StudentDetail>(id ? `/students/${id}` : null);
  const { data: references } = useSchoolReferenceData(true);
  const schoolLevels = references?.schoolLevels || [];
  const subjects = references?.subjects || [];
  const [academicOpen, setAcademicOpen] = useState(false);
  const [academicEdit, setAcademicEdit] = useState<StudentAcademicRecord | null>(null);
  const [academicDraft, setAcademicDraft] = useState<AcademicRecordDraft>(() => createAcademicRecordDraft([]));
  const [academicError, setAcademicError] = useState("");
  const [academicSaving, setAcademicSaving] = useState(false);
  const [profileImageFile, setProfileImageFile] = useState<File | null>(null);
  const [profileImageSaving, setProfileImageSaving] = useState(false);
  const [profileImageMessage, setProfileImageMessage] = useState("");
  const [reportPrinting, setReportPrinting] = useState(false);
  const [reportError, setReportError] = useState("");

  const openAcademicAdd = () => {
    setAcademicEdit(null);
    setAcademicDraft(createAcademicRecordDraft(
      (subjects || []).filter((item) => item.isActive),
      null,
      student?.schoolLevelId || (schoolLevels || []).find((level) => level.isDefault)?.id || "",
    ));
    setAcademicError("");
    setAcademicOpen(true);
  };

  const openAcademicEdit = (record: StudentAcademicRecord) => {
    setAcademicEdit(record);
    setAcademicDraft(createAcademicRecordDraft(
      (subjects || []).filter((item) => item.isActive || record.grades.some((grade) => grade.subjectId === item.id)),
      record,
    ));
    setAcademicError("");
    setAcademicOpen(true);
  };

  const saveAcademic = async () => {
    if (!id) return;
    const validation = validateAcademicRecordDraft(academicDraft);
    if (validation) return setAcademicError(validation);
    setAcademicSaving(true);
    setAcademicError("");
    try {
      const payload = toAcademicRecordPayload(academicDraft);
      await studentApi.saveAcademicRecord(id, academicEdit?.id, payload);
      setAcademicOpen(false);
      await refetchStudent();
    } catch (requestError) {
      setAcademicError(getApiErrorMessage(requestError, "تعذر حفظ البيانات الدراسية"));
    } finally {
      setAcademicSaving(false);
    }
  };

  const removeAcademic = async (record: StudentAcademicRecord) => {
    if (!id || !confirm(`حذف نتائج السنة ${record.academicYear}؟`)) return;
    try {
      await studentApi.removeAcademicRecord(id, record.id);
      await refetchStudent();
    } catch (requestError) {
      setAcademicError(getApiErrorMessage(requestError, "تعذر حذف السنة الدراسية"));
    }
  };

  const updateProfileImage = async () => {
    if (!id) return;
    const validation = validateProfileImageFile(profileImageFile);
    if (validation) {
      setProfileImageMessage(validation);
      return;
    }

    setProfileImageSaving(true);
    setProfileImageMessage("");
    try {
      const data = new FormData();
      data.append("image", profileImageFile as File);
      await studentApi.uploadProfileImage(isStudent ? "me" : id, data);
      setProfileImageFile(null);
      await refetchStudent();
      if (isStudent) await refreshProfile();
      setProfileImageMessage("✅ تم تحديث صورة الطالب");
    } catch (requestError) {
      setProfileImageMessage(getApiErrorMessage(requestError, "تعذر تحديث صورة الطالب"));
    } finally {
      setProfileImageSaving(false);
    }
  };

  const resetProfileImage = async () => {
    if (!id || !confirm("إعادة صورة الطالب إلى الصورة الافتراضية؟")) return;

    setProfileImageSaving(true);
    setProfileImageMessage("");
    try {
      await studentApi.resetProfileImage(isStudent ? "me" : id);
      setProfileImageFile(null);
      await refetchStudent();
      if (isStudent) await refreshProfile();
      setProfileImageMessage("✅ تم الرجوع إلى الصورة الافتراضية");
    } catch (requestError) {
      setProfileImageMessage(getApiErrorMessage(requestError, "تعذر إعادة الصورة الافتراضية"));
    } finally {
      setProfileImageSaving(false);
    }
  };

  const printAttendanceHistory = async (format: ReportFormat = "pdf") => {
    if (!id) return;
    setReportPrinting(true);
    setReportError("");
    try {
      await printStudentAttendanceHistoryReport(id, {
        format,
        printedBy: user?.fullname || user?.username || "المستخدم",
        fallbackTenantName: tenant?.name,
      });
    } catch (requestError) {
      setReportError(getApiErrorMessage(requestError, "تعذر تجهيز سجل الحضور للطباعة"));
    } finally {
      setReportPrinting(false);
    }
  };

  if (loading) return <div className="card empty-state">جاري التحميل...</div>;
  if (error || !student) return <div className="alert aw query-feedback" role="alert">{error || "الطالب غير موجود"}<button type="button" className="btn btn-o btn-sm" onClick={() => void refetchStudent()}>إعادة المحاولة</button></div>;

  const presentCount = student.attendances.filter((item) => item.status === "p").length;
  const absentCount = student.attendances.filter((item) => item.status === "a").length;
  const attendanceRate = student.attendances.length
    ? Math.round((presentCount / student.attendances.length) * 100)
    : 0;
  const paidFees = student.fees.filter((fee) => fee.status === "paid");
  const pendingFees = student.fees.filter((fee) => fee.status === "pending");
  const totalPaid = paidFees.reduce((sum, fee) => sum + fee.amount, 0);
  const averageScore = student.examScores.length
    ? (student.examScores.reduce((sum, score) => sum + score.score, 0) / student.examScores.length).toFixed(2)
    : "—";

  return (
    <div className="page act">
      <div className="bg-row">
        <Link className="btn btn-o" to="/students">← العودة إلى الطلاب</Link>
        {canViewDiscipline && <Link className="btn btn-o" to={`/discipline?studentId=${student.id}`}>⚖️ سجل المتابعة التربوية</Link>}
        {(isAdmin || isTeacher || isStudent) && (
          <>
            <button className="btn btn-o" disabled={reportPrinting} onClick={() => void printAttendanceHistory()}>
            {reportPrinting ? "جارٍ تجهيز التقرير..." : "PDF — طباعة سجل الحضور"}
          </button>
            <button className="btn btn-o" disabled={reportPrinting} onClick={() => void printAttendanceHistory("excel")}>Excel</button>
          </>
        )}
      </div>

      {reportError && <div className="alert aw">⚠️ {reportError}</div>}

      <div className="card student-profile-header">
        <div className="student-profile-identity">
          <ProfileImage
            className="student-profile-avatar"
            loading="eager"
            src={student.profileImageUrl}
            studentProfileId={student.id}
            fileId={student.profileImageFileId}
            signedUrl={student.profileImageDirectUrl}
            signedUrlExpiresAtUtc={student.profileImageDirectUrlExpiresAtUtc}
            alt={`صورة ${student.firstName} ${student.lastName}`}
          />
          <div>
            <h2>{student.firstName} {student.lastName}</h2>
            <div className="muted-text">{student.code}</div>
            <div className="student-group-line">
              {student.group ? `👥 ${student.group.name}` : "بدون فوج"}
              {student.group?.teacherName ? ` · 👨‍🏫 ${student.group.teacherName}` : ""}
            </div>
          </div>
        </div>
        <div className="student-profile-side">
          <div className="quran-overview-number"><strong>{student.memorizedJuz}</strong><span>جزء محفوظ</span></div>
          {(canWrite || isStudent) && (
            <div className="student-profile-image-editor">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(event) => setProfileImageFile(event.target.files?.[0] || null)}
              />
              <div>
                <button className="btn btn-p btn-sm" disabled={profileImageSaving || !profileImageFile} onClick={() => void updateProfileImage()}>
                  {profileImageSaving ? "جارٍ الرفع..." : "تحديث الصورة"}
                </button>
                <button className="btn btn-o btn-sm" disabled={profileImageSaving} onClick={() => void resetProfileImage()}>
                  الافتراضية
                </button>
              </div>
              {profileImageMessage && <small className="profile-image-inline-message">{profileImageMessage}</small>}
            </div>
          )}
        </div>
      </div>

      <div className="sg student-detail-stats">
        <div className="sc"><div className="si">✅</div><div><div className="sv">{presentCount}</div><div className="sl">حضور</div></div></div>
        <div className="sc red"><div className="si">❌</div><div><div className="sv">{absentCount}</div><div className="sl">غياب</div></div></div>
        <div className="sc teal"><div className="si">📊</div><div><div className="sv">{attendanceRate}%</div><div className="sl">نسبة الحضور</div></div></div>
        <div className="sc blue"><div className="si">🏅</div><div><div className="sv">{averageScore}</div><div className="sl">متوسط النقاط</div></div></div>
        <div className="sc gold"><div className="si">💰</div><div><div className="sv">{paidFees.length}</div><div className="sl">رسوم مدفوعة</div></div></div>
        <div className="sc red"><div className="si">⚠️</div><div><div className="sv">{pendingFees.length}</div><div className="sl">رسوم متبقية</div></div></div>
        {canViewDiscipline && <div className="sc red"><div className="si">⚖️</div><div><div className="sv">{student.disciplineTotalCount}</div><div className="sl">سجلات تربوية</div></div></div>}
      </div>

      <div className="card student-information-grid">
        <div><small>ولي الأمر</small><div>{student.guardian || "—"}</div></div>
        <div><small>الهاتف</small><div>{student.phone || "—"}</div></div>
        <div><small>العنوان</small><div>{student.address || "—"}</div></div>
        <div><small>تاريخ الميلاد</small><div>{student.dob ? new Date(student.dob).toLocaleDateString("ar-DZ") : "—"}</div></div>
        <div><small>مهنة الأب</small><div>{student.fatherJob || "—"}</div></div>
        <div><small>اسم الأم</small><div>{student.motherName || "—"}</div></div>
        <div><small>مهنة الأم</small><div>{student.motherJob || "—"}</div></div>
        <div><small>الحالة الصحية</small><div>{student.healthStatus || "—"}</div></div>
      </div>

      <div className="stitle">🎓 المسار والنتائج الدراسية</div>
      <div className="bg-row">
        {canWrite && <button className="btn btn-p" onClick={openAcademicAdd}>➕ إضافة سنة دراسية</button>}
        <span className="b bb">المستوى الحالي: {student.schoolLevel || "غير محدد"}</span>
      </div>
      {academicError && !academicOpen && <div className="alert aw">⚠️ {academicError}</div>}
      <div className="academic-record-list">
        {student.academicRecords?.length ? student.academicRecords.map((record) => (
          <article className={`card academic-record-card${record.isCurrent ? " is-current" : ""}`} key={record.id}>
            <header className="academic-record-head">
              <div>
                <div><strong>{record.schoolLevelName}</strong> · {record.academicYear} {record.isCurrent && <span className="b bg">السنة الحالية</span>}</div>
                <small>{record.notes || "بدون ملاحظات عامة"}</small>
              </div>
              <div className="academic-overall"><strong>{record.overallAverage ?? "—"}</strong><span>/ 20</span></div>
              {canWrite && <div className="table-actions"><button className="btn btn-o btn-sm" onClick={() => openAcademicEdit(record)}>تعديل</button>{isAdmin && <button className="btn btn-r btn-sm" onClick={() => void removeAcademic(record)}>حذف</button>}</div>}
            </header>
            <div className="academic-term-grid">
              {record.termAverages.map((term) => <div key={term.termNumber}><span>الفصل {term.termNumber}</span><strong>{term.average ?? "—"}</strong><small>{term.gradedSubjects} مادة</small></div>)}
            </div>
            <div className="academic-strength-grid">
              <section><h5>🏆 أفضل المواد</h5>{record.bestSubjects.length ? record.bestSubjects.map((item) => <div className="academic-subject-rank" key={item.subjectId}><span>{item.subjectName}</span><strong>{item.average}/20</strong></div>) : <small>لا توجد علامات كافية</small>}</section>
              <section className="is-weak"><h5>🎯 مواد تحتاج متابعة</h5>{record.weakestSubjects.length ? record.weakestSubjects.map((item) => <div className="academic-subject-rank" key={item.subjectId}><span>{item.subjectName}</span><strong>{item.average}/20</strong></div>) : <small>لا توجد علامات كافية</small>}</section>
            </div>
            {record.grades.length > 0 && <details className="academic-grade-details"><summary>عرض علامات الفصول</summary><div className="tw"><table><thead><tr><th>المادة</th><th>الفصل</th><th>العلامة</th><th>المعدل /20</th><th>ملاحظة</th></tr></thead><tbody>{record.grades.map((grade) => <tr key={grade.id}><td>{grade.subjectName}</td><td>{grade.termNumber}</td><td>{grade.score}/{grade.maxScore}</td><td><strong>{grade.normalizedScore}</strong></td><td>{grade.notes || "—"}</td></tr>)}</tbody></table></div></details>}
          </article>
        )) : <div className="card empty-state">لم تُسجّل سنوات أو نتائج مدرسية بعد.</div>}
      </div>

      <div className="stitle">✅ سجل الحضور والحفظ ({student.attendances.length} جلسة)</div>
      <div className="student-attendance-list">
        {student.attendances.length ? student.attendances.map((attendance) => {
          const subject = attendance.sessionSubject ? (SUBJ[attendance.sessionSubject] || SUBJ.other) : null;
          return (
            <article className="card student-attendance-card" key={attendance.id}>
              <header>
                <div><strong>{new Date(attendance.date).toLocaleDateString("ar-DZ")}</strong><span>{subject ? `${subject.icon} ${subject.label}` : "حصة"} · {attendance.sessionDay ? `${dayLabel(attendance.sessionDay)} ${fmt12(attendance.sessionStartTime)}` : ""}</span></div>
                <span className={`b ${attendanceClasses[attendance.status] || "bgy"}`}>{attendanceLabels[attendance.status] || attendance.status}</span>
              </header>
              <QuranTargetSummary
                items={attendance.quranProgress || []}
                showOutcome
                emptyText={attendance.hifzSurah ? `${attendance.hifzSurah} ${attendance.hifzFrom || ""}–${attendance.hifzTo || ""}` : "لا توجد نتيجة حفظ أو مراجعة"}
              />
              {attendance.recordedBy && (
                <small className="attendance-recorded-by">
                  👤 {attendance.recordedBy.isUpdate ? "آخر تحديث بواسطة" : "سجله"}: {attendance.recordedBy.displayName || "مستخدم سابق"}
                </small>
              )}
            </article>
          );
        }) : <div className="card empty-state">لا توجد سجلات حضور.</div>}
      </div>

      <div className="tc student-detail-columns">
        <div>
          <div className="stitle">💰 الرسوم الدراسية · {totalPaid.toLocaleString()} دج مدفوع</div>
          <div className="card" style={{ padding: 0 }}>
            <div className="tw"><table><thead><tr><th>الشهر</th><th>المبلغ</th><th>الحالة</th><th>تاريخ الدفع</th></tr></thead><tbody>{student.fees.length ? student.fees.map((fee) => <tr key={fee.id}><td>{fee.month}</td><td>{fee.amount.toLocaleString()} دج</td><td><span className={`b ${fee.status === "paid" ? "bg" : fee.status === "pending" ? "br" : "bgy"}`}>{FEE_STATUS_LABELS[fee.status]}</span></td><td>{fee.payDate ? new Date(fee.payDate).toLocaleDateString("ar-DZ") : "—"}</td></tr>) : <tr><td colSpan={4} className="empty-table-cell">لا توجد رسوم</td></tr>}</tbody></table></div>
          </div>
        </div>

        <div>
          <div className="stitle">🏅 نتائج التقييمات</div>
          <div className="card" style={{ padding: 0 }}>
            <div className="tw"><table><thead><tr><th>التقييم</th><th>النوع</th><th>النقطة</th><th>التاريخ</th></tr></thead><tbody>{student.examScores.length ? student.examScores.map((score) => {
              const maxScore = score.examMaxScore || 20;
              const passed = score.score >= maxScore * 0.5;
              return <tr key={score.id}><td>{score.examTitle || score.examId}</td><td><span className="b bgy">{score.examType || "—"}</span></td><td><strong style={{ color: passed ? "var(--g)" : "var(--red)" }}>{score.score} / {maxScore}</strong></td><td>{score.examDate ? new Date(score.examDate).toLocaleDateString("ar-DZ") : "—"}</td></tr>;
            }) : <tr><td colSpan={4} className="empty-table-cell">لا توجد نتائج</td></tr>}</tbody></table></div>
          </div>
        </div>
      </div>

      {canViewDiscipline && (
        <>
          <div className="stitle">⚖️ المتابعة التربوية والعقوبات</div>
          <div className="card" style={{ padding: 0 }}>
            <div className="tw"><table><thead><tr><th>التاريخ</th><th>الإجراء</th><th>الطريقة</th><th>السبب</th><th>ملاحظات</th></tr></thead><tbody>{student.disciplineRecords.length ? student.disciplineRecords.map((record) => <tr key={record.id}><td>{new Date(record.occurredOn).toLocaleDateString("ar-DZ")}</td><td>{record.punishment}</td><td><span className="b bo">{record.method}</span></td><td>{record.reason}</td><td>{record.notes || "—"}</td></tr>) : <tr><td colSpan={5} className="empty-table-cell">لا توجد سجلات تربوية.</td></tr>}</tbody></table></div>
          </div>
        </>
      )}

      <Modal
        open={academicOpen}
        onClose={() => setAcademicOpen(false)}
        title={academicEdit ? "✏️ تعديل السنة الدراسية" : "🎓 إضافة سنة دراسية"}
        wide
        footer={<><button className="btn btn-o" onClick={() => setAcademicOpen(false)}>إلغاء</button><button className="btn btn-p" disabled={academicSaving} onClick={() => void saveAcademic()}>{academicSaving ? "جارٍ الحفظ..." : "💾 حفظ النتائج"}</button></>}
      >
        {academicError && <div className="alert aw">⚠️ {academicError}</div>}
        <AcademicRecordEditor
          value={academicDraft}
          onChange={setAcademicDraft}
          schoolLevels={(schoolLevels || []).filter((level) => level.isActive || level.id === academicDraft.schoolLevelId)}
          subjects={(subjects || []).filter((subject) => subject.isActive || academicEdit?.grades.some((grade) => grade.subjectId === subject.id))}
        />
      </Modal>
    </div>
  );
}
