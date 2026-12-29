import type { ReportFormat } from "../../reports/printDocument";
import { useExclusiveAction } from "../../../shared/hooks/useExclusiveAction";
import { useScopedDraft } from "../../../shared/hooks/useScopedDraft";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { captureViewer } from "../../../shared/api/viewerRequest";
import { localDate } from "../../../shared/utils/localDate";
import { canRestore, type RestoreApproval, validateBackupFile } from "../backupSafety";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../../shared/session/useAuth";
import { useTenantBranding } from "../../branding/useTenantBranding";
import { useCursorPagination } from "../../../shared/hooks/useCursorPagination";
import { useApi } from "../../../shared/hooks/useApi";
import { useSchoolReferenceData } from "../../reference-data/useSchoolReferenceData";
import { useDebouncedValue } from "../../../shared/hooks/useDebouncedValue";
import { CursorPaginationControls } from "../../../shared/ui/CursorPaginationControls";
import { AcademicReferenceSettings } from "../components/AcademicReferenceSettings";
import { ProfileImage, validateProfileImageFile } from "../../../shared/media/ProfileImage";
import api, { tenantApi } from "../../../shared/api/api";
import {
  BackupRestoreResponse,
  SchoolConfigResponse,
  StudentLookup,
  TenantInvitation,
  TenantInvitationCreatedResponse,
  TenantMember,
  CursorPagedResponse,
  TenantBranding,
  ProfileImageResponse,
} from "../../../shared/contracts/index";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";
import { printQuranEducationStatisticsReport } from "../../reports/printReports";

const ROLE_LABELS: Record<string, string> = {
  superadmin: "👑 مالك المؤسسة",
  admin: "🔑 مدير",
  teacher: "👨‍🏫 معلم",
  student: "📚 طالب",
  basic: "👤 مستخدم",
};

const normalizeRole = (role: string) => role.trim().toLowerCase();
const STRONG_PASSWORD = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*(),.?"':{}|<>]).{8,}$/;

const toDateInputValue = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const createDefaultSchoolReportPeriod = () => {
  const today = new Date();
  const quarterStartMonth = Math.floor(today.getMonth() / 3) * 3;
  return {
    fromDate: toDateInputValue(new Date(today.getFullYear(), quarterStartMonth, 1)),
    toDate: toDateInputValue(today),
  };
};

const BACKUP_SECTION_LABELS: Record<string, string> = {
  studentLevels: "المستويات القابلة للتهيئة",
  schoolSubjects: "المواد الدراسية",
  teachers: "المعلمون",
  groups: "الأفواج",
  students: "الطلاب",
  sessions: "الحصص",
  sessionQuranTargets: "أهداف الحفظ والمراجعة",
  attendance: "الحضور",
  studentQuranProgress: "نتائج القرآن",
  disciplineRecords: "المتابعة التربوية",
  exams: "الامتحانات",
  examScores: "العلامات",
  fees: "الرسوم",
  studentAcademicRecords: "السنوات الدراسية",
  studentAcademicGrades: "علامات الفصول",
  configuration: "الإعدادات",
};

const EMPTY_ACCOUNT = {
  firstName: "",
  lastName: "",
  email: "",
  password: "",
  confirmPassword: "",
  role: "Teacher",
  teacherId: "",
  studentId: "",
};

const EMPTY_PASSWORD = {
  currentPassword: "",
  newPassword: "",
  confirmNewPassword: "",
};

type SettingsSection = "profile" | "password" | "school" | "reports" | "branding" | "academic" | "admin" | "system";

const SETTINGS_SECTIONS: Array<{ id: SettingsSection; icon: string; label: string; adminOnly?: boolean }> = [
  { id: "profile", icon: "👤", label: "الصورة الشخصية" },
  { id: "password", icon: "🔑", label: "كلمة المرور" },
  { id: "school", icon: "🏫", label: "بيانات المدرسة" },
  { id: "reports", icon: "🖨️", label: "تقارير المدرسة", adminOnly: true },
  { id: "branding", icon: "🎨", label: "هوية المؤسسة" },
  { id: "academic", icon: "🎓", label: "المستويات والمواد", adminOnly: true },
  { id: "admin", icon: "👥", label: "المستخدمون والنسخ", adminOnly: true },
  { id: "system", icon: "⚙️", label: "معلومات النظام" },
];

export default function Settings() {
  const { isAdmin, logout, tenant, user, refreshProfile, updateTenantDisplayName } = useAuth();
  const { branding, setBranding } = useTenantBranding();
  const navigate = useNavigate();
  const [activeSection, setActiveSection] = useState<SettingsSection>("profile");
  const { busy: settingsBusy, run: runSettingsAction } = useExclusiveAction();
  const configQuery = useApi<SchoolConfigResponse>(activeSection === "school" ? "/config" : null, { staleTimeMs: 0 });
  const configDraft = useScopedDraft("school", configQuery.data, configQuery.data?.values ?? {});
  const config = configDraft.value;
  const setConfig = configDraft.update;
  const configReady = Boolean(configQuery.data && !configQuery.loading && !configQuery.error);
  const [configMessage, setConfigMessage] = useState("");
  const [statisticsPrinting, setStatisticsPrinting] = useState(false);
  const [schoolReportPeriod, setSchoolReportPeriod] = useState(createDefaultSchoolReportPeriod);
  const [brandingMessage, setBrandingMessage] = useState("");
  const [brandingForm, setBrandingForm] = useState({
    displayName: "",
    logoUrl: "",
    primaryColor: "#1a7a4a",
    supportEmail: "",
  });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [savingBranding, setSavingBranding] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [profileImageFile, setProfileImageFile] = useState<File | null>(null);
  const [uploadingProfileImage, setUploadingProfileImage] = useState(false);
  const [profileImageMessage, setProfileImageMessage] = useState("");
  const [accountMessage, setAccountMessage] = useState("");
  const [error, setError] = useState("");
  const [account, setAccount] = useState({ ...EMPTY_ACCOUNT });
  const [passwordForm, setPasswordForm] = useState({ ...EMPTY_PASSWORD });
  const [changingPassword, setChangingPassword] = useState(false);
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [invitation, setInvitation] = useState({ email: "", role: "Teacher" });
  const [lastInvitationToken, setLastInvitationToken] = useState("");
  const [selectedMember, setSelectedMember] = useState<TenantMember | null>(null);
  const [memberForm, setMemberForm] = useState({ role: "Teacher", teacherId: "", studentId: "" });
  const [restoreInputVersion, setRestoreInputVersion] = useState(0);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreMode, setRestoreMode] = useState<"replace" | "merge">("replace");
  const [restorePreview, setRestorePreview] = useState<BackupRestoreResponse | null>(null);
  const [restoreApproval, setRestoreApproval] = useState<RestoreApproval | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreMessage, setRestoreMessage] = useState("");
  const [studentLookupSearch, setStudentLookupSearch] = useState("");
  const debouncedStudentLookupSearch = useDebouncedValue(studentLookupSearch.trim(), 250);

  const adminSectionActive = isAdmin && activeSection === "admin";
  const { data: references } = useSchoolReferenceData(false, adminSectionActive);
  const teachers = adminSectionActive ? references?.teachers || [] : [];
  const needsStudentLookup = adminSectionActive && (
    account.role === "Student" || normalizeRole(memberForm.role) === "student"
  );
  const studentLookupUrl = needsStudentLookup
    ? `/lookups/students?limit=100${debouncedStudentLookupSearch ? `&search=${encodeURIComponent(debouncedStudentLookupSearch)}` : ""}`
    : null;
  const { data: students } = useApi<StudentLookup[]>(studentLookupUrl, { staleTimeMs: 30_000 });
  const membersPagination = useCursorPagination<TenantMember>(adminSectionActive ? "/members" : null, 25, tenantApi);
  const invitationsPagination = useCursorPagination<TenantInvitation>(adminSectionActive ? "/identity/invitations" : null, 25, tenantApi);
  const members = membersPagination.items;
  const invitations = invitationsPagination.items;

  useEffect(() => {
    setBrandingForm({
      displayName: branding.displayName || tenant?.name || "",
      logoUrl: branding.logoFileId ? "" : (branding.logoUrl || ""),
      primaryColor: branding.primaryColor || "#1a7a4a",
      supportEmail: branding.supportEmail || "",
    });
  }, [branding, tenant?.name]);

  const saveConfig = async () => {
    if (!isAdmin || !configReady) return;
    setConfigMessage("");
    try {
      const response = await api.put<SchoolConfigResponse>("/config", { values: config });
      configDraft.reset();
      await configQuery.refetch();
      const schoolName = response.data.values.school_name || response.data.values.tenant_name;
      if (schoolName?.trim()) updateTenantDisplayName(schoolName);
      setConfigMessage("✅ تم حفظ الإعدادات");
      setError("");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر حفظ الإعدادات"));
    }
  };


  const printStatistics = async (format: ReportFormat = "pdf") => {
    if (!schoolReportPeriod.fromDate || !schoolReportPeriod.toDate) {
      setError("حدد تاريخ البداية وتاريخ النهاية للتقرير.");
      return;
    }
    if (schoolReportPeriod.fromDate > schoolReportPeriod.toDate) {
      setError("تاريخ البداية يجب أن يكون قبل تاريخ النهاية أو مساوياً له.");
      return;
    }

    setStatisticsPrinting(true);
    setError("");
    try {
      await printQuranEducationStatisticsReport(
        schoolReportPeriod,
        {
          format,
        printedBy: user?.fullname || user?.username || "المستخدم",
          fallbackTenantName: tenant?.name,
        },
      );
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر تجهيز بطاقة الإحصاء والمتابعة"));
    } finally {
      setStatisticsPrinting(false);
    }
  };

  const saveBranding = async () => {
    if (!brandingForm.displayName.trim()) {
      setError("اسم المؤسسة مطلوب.");
      return;
    }

    setSavingBranding(true);
    setBrandingMessage("");
    try {
      const response = await tenantApi.put<TenantBranding>("/tenant/branding", {
        displayName: brandingForm.displayName.trim(),
        logoUrl: branding.logoFileId ? null : (brandingForm.logoUrl.trim() || null),
        primaryColor: brandingForm.primaryColor.trim() || null,
        supportEmail: brandingForm.supportEmail.trim() || null,
      });
      setBranding(response.data);
      setBrandingMessage("✅ تم حفظ هوية المؤسسة");
      setError("");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر حفظ هوية المؤسسة"));
    } finally {
      setSavingBranding(false);
    }
  };

  const uploadTenantLogo = async () => {
    if (!logoFile) {
      setError("اختر صورة الشعار أولاً.");
      return;
    }
    if (!logoFile.type.startsWith("image/")) {
      setError("الملف المختار ليس صورة صالحة.");
      return;
    }
    if (logoFile.size > 5_000_000) {
      setError("حجم صورة الشعار يجب ألا يتجاوز 5 ميغابايت.");
      return;
    }

    setUploadingLogo(true);
    setBrandingMessage("");
    try {
      const data = new FormData();
      data.append("image", logoFile);
      // Do not set Content-Type manually. Axios/browser adds the multipart
      // boundary automatically; the shared API interceptor also removes the
      // global JSON content type for FormData requests.
      const response = await tenantApi.post<TenantBranding>(
        "/tenant/branding/logo",
        data,
      );
      setBranding(response.data);
      setLogoFile(null);
      setBrandingMessage("✅ تم تحديث شعار المؤسسة");
      setError("");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر رفع شعار المؤسسة"));
    } finally {
      setUploadingLogo(false);
    }
  };

  const removeTenantLogo = async () => {
    if (!branding.logoFileId || !confirm("حذف شعار المؤسسة الحالي؟")) return;

    try {
      const response = await tenantApi.delete<TenantBranding>("/tenant/branding/logo");
      setBranding(response.data);
      setBrandingMessage("✅ تم حذف شعار المؤسسة");
      setError("");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر حذف شعار المؤسسة"));
    }
  };

  const uploadMyProfileImage = async () => {
    const validation = validateProfileImageFile(profileImageFile);
    if (validation) {
      setError(validation);
      return;
    }

    setUploadingProfileImage(true);
    setProfileImageMessage("");
    setError("");
    try {
      const data = new FormData();
      data.append("image", profileImageFile as File);
      await tenantApi.put<ProfileImageResponse>("/users/me/profile-image", data);
      setProfileImageFile(null);
      await refreshProfile();
      setProfileImageMessage("✅ تم تحديث صورتك الشخصية");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر تحديث الصورة الشخصية"));
    } finally {
      setUploadingProfileImage(false);
    }
  };

  const resetMyProfileImage = async () => {
    if (!confirm("إعادة الصورة الشخصية إلى الصورة الافتراضية؟")) return;

    setUploadingProfileImage(true);
    setProfileImageMessage("");
    setError("");
    try {
      await tenantApi.delete<ProfileImageResponse>("/users/me/profile-image");
      setProfileImageFile(null);
      await refreshProfile();
      setProfileImageMessage("✅ تم الرجوع إلى الصورة الافتراضية");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إعادة الصورة الافتراضية"));
    } finally {
      setUploadingProfileImage(false);
    }
  };

  const createAccount = async () => {
    setError("");
    setAccountMessage("");

    if (!account.firstName.trim() || !account.lastName.trim() || !account.email.trim()) {
      setError("الاسم واللقب والبريد الإلكتروني مطلوبة.");
      return;
    }
    if (!STRONG_PASSWORD.test(account.password)) {
      setError("كلمة المرور يجب أن تحتوي على 8 أحرف على الأقل، وحرف كبير وصغير، ورقم ورمز خاص.");
      return;
    }
    if (account.password !== account.confirmPassword) {
      setError("تأكيد كلمة المرور غير مطابق.");
      return;
    }

    setCreatingAccount(true);
    const email = account.email.trim().toLowerCase();

    try {
      const viewer = captureViewer();
      await tenantApi.post("/identity/register/email", {
        email,
        firstName: account.firstName.trim(),
        lastName: account.lastName.trim(),
        password: account.password,
        role: account.role,
      }, viewer);

      let linkWarning = "";
      try {
        if ((account.role === "Teacher" && account.teacherId) || (account.role === "Student" && account.studentId)) {
          const memberLookup = await tenantApi.get<CursorPagedResponse<TenantMember>>(
            `/members?search=${encodeURIComponent(email)}&pageSize=1`, viewer,
          );
          const createdMember = memberLookup.data.items.find(member => member.email?.toLowerCase() === email);
          if (!createdMember) throw new Error("لم يتم العثور على الحساب الجديد للربط.");
          if (account.role === "Teacher") await api.patch(`/teachers/${account.teacherId}`, { identityUserId: createdMember.userId }, viewer);
          else await api.patch(`/students/${account.studentId}`, { identityUserId: createdMember.userId }, viewer);
        }
      } catch (linkError) {
        linkWarning = getApiErrorMessage(linkError, "تعذر ربط الحساب بالملف المختار");
      }
      await membersPagination.refetch();

      setAccount({ ...EMPTY_ACCOUNT });
      setAccountMessage(linkWarning
        ? `✅ تم إنشاء الحساب وتجهيز رسالة الدخول، لكن الربط يحتاج إلى إعادة المحاولة: ${linkWarning}`
        : "✅ تم إنشاء الحساب وتعيين دوره، وسيحاول النظام إرسال رسالة الدخول إلى المستخدم");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إنشاء الحساب"));
    } finally {
      setCreatingAccount(false);
    }
  };

  const changePassword = async () => {
    setError("");
    if (!passwordForm.currentPassword || !passwordForm.newPassword) {
      setError("أدخل كلمة المرور الحالية والجديدة.");
      return;
    }
    if (!STRONG_PASSWORD.test(passwordForm.newPassword)) {
      setError("كلمة المرور الجديدة يجب أن تحتوي على 8 أحرف على الأقل، وحرف كبير وصغير، ورقم ورمز خاص.");
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmNewPassword) {
      setError("تأكيد كلمة المرور الجديدة غير مطابق.");
      return;
    }
    if (passwordForm.currentPassword === passwordForm.newPassword) {
      setError("يجب أن تختلف كلمة المرور الجديدة عن الحالية.");
      return;
    }

    setChangingPassword(true);
    try {
      await tenantApi.put("/identity/password", passwordForm);
      window.alert("تم تغيير كلمة المرور. يجب تسجيل الدخول من جديد.");
      await logout();
      navigate("/login", { replace: true });
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر تغيير كلمة المرور. تحقق من كلمة المرور الحالية."));
    } finally {
      setChangingPassword(false);
    }
  };

  const createInvitation = async () => {
    if (!invitation.email.trim()) {
      setError("البريد الإلكتروني مطلوب.");
      return;
    }

    try {
      const response = await tenantApi.post<TenantInvitationCreatedResponse>("/identity/invitations", {
        email: invitation.email.trim().toLowerCase(),
        role: invitation.role,
      });
      setLastInvitationToken(response.data.invitationToken);
      setInvitation({ email: "", role: "Teacher" });
      await invitationsPagination.refetch();
      setError("");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إنشاء الدعوة"));
    }
  };

  const resendInvitation = async (id: string) => {
    try {
      const response = await tenantApi.post<TenantInvitationCreatedResponse>(`/identity/invitations/${id}/resend`);
      setLastInvitationToken(response.data.invitationToken);
      await invitationsPagination.refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إعادة إرسال الدعوة"));
    }
  };

  const revokeInvitation = async (id: string) => {
    if (!confirm("إلغاء هذه الدعوة؟")) return;
    try {
      await tenantApi.post(`/identity/invitations/${id}/revoke`);
      await invitationsPagination.refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إلغاء الدعوة"));
    }
  };

  const openMemberEditor = (member: TenantMember) => {
    if (member.isOwner) return;

    const normalized = normalizeRole(member.role);
    const role = normalized === "teacher" ? "Teacher" : normalized === "student" ? "Student" : normalized === "admin" ? "Admin" : "";

    setSelectedMember(member);
    setMemberForm({ role, teacherId: "", studentId: "" });
  };

  const saveMember = async () => {
    if (!selectedMember || selectedMember.isOwner || !memberForm.role) return;
    let roleSaved = false;

    try {
      const viewer = captureViewer();
      await tenantApi.patch(`/members/${selectedMember.userId}/role`, { role: memberForm.role }, viewer);
      roleSaved = true;

      const role = normalizeRole(memberForm.role);
      if (role === "teacher" && memberForm.teacherId) {
        await api.patch(`/teachers/${memberForm.teacherId}`, { identityUserId: selectedMember.userId }, viewer);
      }
      if (role === "student" && memberForm.studentId) {
        await api.patch(`/students/${memberForm.studentId}`, { identityUserId: selectedMember.userId }, viewer);
      }

      setSelectedMember(null);
      await membersPagination.refetch();
      setError("");
    } catch (requestError) {
      if (roleSaved) {
        await membersPagination.refetch();
        setError("تم تحديث الدور، لكن ربط الملف لم يكتمل. تحقق من الربط قبل إعادة المحاولة.");
      } else setError(getApiErrorMessage(requestError, "تعذر تحديث المستخدم"));
    }
  };

  const removeMember = async (member: TenantMember) => {
    if (member.isOwner) {
      setError("لا يمكن حذف مالك المؤسسة.");
      return;
    }
    if (!confirm(`إزالة ${member.displayName} من المؤسسة؟ سيتم تعطيل تسجيل دخوله وإلغاء جلساته.`)) return;

    try {
      await tenantApi.delete(`/members/${member.userId}`);
      await membersPagination.refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إزالة المستخدم"));
    }
  };

  const exportBackup = async () => {
    try {
      const response = await api.get<Blob>("/backup/export", { responseType: "blob" });
      const blob = response.data;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `school-backup-${localDate()}.json`;
      document.body.appendChild(link);
      try { link.click(); } finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 30_000); }
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر تصدير النسخة الاحتياطية"));
    }
  };

  const restoreReady = canRestore(restoreApproval, restoreFile, restoreMode);

  const restoreBackup = async (dryRun: boolean) => {
    const file = restoreFile;
    if (!file) { setError("اختر ملف النسخة الاحتياطية أولاً."); return; }
    const invalid = validateBackupFile(file);
    if (invalid) { setError(invalid); return; }
    if (!dryRun && !canRestore(restoreApproval, file, restoreMode)) {
      setError("يجب تنفيذ المعاينة بنجاح بعد اختيار الملف وطريقة الاستعادة الحالية.");
      return;
    }

    if (!dryRun) {
      const warning = restoreMode === "replace"
        ? "سيتم حذف بيانات المدرسة الحالية واستبدالها بالنسخة بعد إعادة إنشاء جميع المعرفات. هل أنت متأكد؟"
        : "سيتم دمج النسخة مع البيانات الحالية وإنشاء معرفات جديدة. هل تريد المتابعة؟";
      if (!confirm(warning)) return;
    }

    setRestoring(true);
    setRestoreApproval(null);
    setRestorePreview(null);
    setRestoreMessage("");
    setError("");
    try {
      const data = new FormData();
      data.append("file", file, file.name);
      data.append("mode", restoreMode);
      data.append("dryRun", String(dryRun));
      const response = await api.post<BackupRestoreResponse>("/backup/restore", data);

      if (response.data.dryRun !== dryRun || response.data.mode !== restoreMode) {
        throw new Error("نتيجة الاستعادة لا تطابق العملية المطلوبة. تحقق من حالة البيانات قبل المتابعة.");
      }
      if (dryRun) {
        setRestorePreview(response.data);
        setRestoreApproval({ file, mode: restoreMode });
        setRestoreMessage("✅ اجتاز الملف الفحص، وتم تجهيز خريطة معرفات جديدة دون تغيير قاعدة البيانات.");
      } else {
        setRestorePreview(response.data);
        setRestoreApproval(null);
        setRestoreMessage("✅ تمت الاستعادة بنجاح. حدّث الصفحة لعرض جميع البيانات المستعادة.");
        setRestoreFile(null);
        setRestoreInputVersion(version => version + 1);
      }
    } catch (requestError) {
      setRestorePreview(null);
      setRestoreApproval(null);
      setError(getApiErrorMessage(requestError, dryRun ? "فشل فحص النسخة الاحتياطية" : "فشلت استعادة النسخة الاحتياطية"));
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="page act">
      {error && <div className="alert aw" role="alert">⚠️ {error}</div>}

      <nav className="settings-section-nav" aria-label="أقسام الإعدادات">
        {SETTINGS_SECTIONS.filter((section) => !section.adminOnly || isAdmin).map((section) => (
          <button
            key={section.id}
            type="button"
            className={`settings-section-tab${activeSection === section.id ? " is-active" : ""}`}
            aria-current={activeSection === section.id ? "page" : undefined}
            disabled={settingsBusy}
            onClick={() => {
              if (section.id !== activeSection && activeSection === "school" && configDraft.dirty && !confirm("تجاهل تغييرات إعدادات المدرسة غير المحفوظة؟")) return;
              if (section.id !== activeSection) { configDraft.reset(); setLastInvitationToken(""); setAccount({ ...EMPTY_ACCOUNT }); setPasswordForm({ ...EMPTY_PASSWORD }); setError(""); setConfigMessage(""); }
              setActiveSection(section.id);
            }}
          >
            <span>{section.icon}</span>
            <strong>{section.label}</strong>
          </button>
        ))}
      </nav>
      {settingsBusy && <div role="status" className="query-feedback">جارٍ تنفيذ العملية...</div>}
      <fieldset className="settings-fields modal-fields" disabled={settingsBusy} aria-busy={settingsBusy}>

      {activeSection === "profile" && (<>
      <div className="stitle">👤 الصورة الشخصية</div>
      <div className="card profile-image-settings">
        <div className="profile-image-settings-preview">
          <ProfileImage
            src={user?.profileImageUrl}
            alt={`صورة ${user?.fullname || user?.username || "المستخدم"}`}
          />
          <div>
            <strong>{user?.fullname || user?.username || "المستخدم"}</strong>
            <p>تظهر هذه الصورة في حسابك، وتُزامن تلقائياً مع ملف الطالب أو المعلم المرتبط بالحساب.</p>
          </div>
        </div>
        <div className="profile-image-settings-actions">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={(event) => setProfileImageFile(event.target.files?.[0] || null)}
          />
          <button className="btn btn-p" disabled={uploadingProfileImage || !profileImageFile} onClick={() => void runSettingsAction(() => uploadMyProfileImage())}>
            {uploadingProfileImage ? "جارٍ الرفع..." : "⬆️ تحديث الصورة"}
          </button>
          <button className="btn btn-o" disabled={uploadingProfileImage} onClick={() => void runSettingsAction(() => resetMyProfileImage())}>
            الصورة الافتراضية
          </button>
        </div>
        <small className="profile-image-help">الصيغ المدعومة: JPG وPNG وWEBP وGIF، بحد أقصى 10 ميغابايت.</small>
        {profileImageMessage && <div className="alert ag">{profileImageMessage}</div>}
      </div>

      </>)}

      {activeSection === "password" && (<>
      <div className="stitle">🔑 تغيير كلمة المرور</div>
      <div className="card">
        <div className="fg">
          <div className="fgg"><label>كلمة المرور الحالية *</label><input type="password" autoComplete="current-password" value={passwordForm.currentPassword} onChange={(event) => setPasswordForm({ ...passwordForm, currentPassword: event.target.value })} /></div>
          <div className="fgg"><label>كلمة المرور الجديدة *</label><input type="password" autoComplete="new-password" value={passwordForm.newPassword} onChange={(event) => setPasswordForm({ ...passwordForm, newPassword: event.target.value })} /></div>
          <div className="fgg"><label>تأكيد كلمة المرور الجديدة *</label><input type="password" autoComplete="new-password" value={passwordForm.confirmNewPassword} onChange={(event) => setPasswordForm({ ...passwordForm, confirmNewPassword: event.target.value })} /></div>
        </div>
        <div className="alert ai">يجب أن تحتوي كلمة المرور على 8 أحرف على الأقل، وحرف كبير وصغير، ورقم ورمز خاص. سيتم إنهاء جميع الجلسات بعد التغيير.</div>
        <div style={{ display: "flex", justifyContent: "flex-end" }}><button className="btn btn-p" disabled={changingPassword} onClick={() => void runSettingsAction(() => changePassword())}>{changingPassword ? "جارٍ التغيير..." : "🔐 تغيير كلمة المرور"}</button></div>
      </div>

      </>)}

      {activeSection === "school" && (<>
      <div className="stitle">🏫 بيانات المدرسة</div>
      <QueryFeedback loading={configQuery.loading} error={configQuery.error} empty={false} onRetry={configQuery.refetch} />
      <div className="card">
        <div className="fg">
          {([
            ["school_name", "اسم المدرسة"],
            ["city", "المدينة"],
            ["phone", "الهاتف"],
            ["year", "السنة الدراسية"],
            ["monthly_fee", "الرسوم الشهرية (دج)"],
          ] as const).map(([key, label]) => (
            <div key={key} className="fgg">
              <label>{label}</label>
              <input value={config[key] || ""} onChange={(event) => setConfig((previous) => ({ ...previous, [key]: event.target.value }))} disabled={!isAdmin || !configReady} />
            </div>
          ))}
          <div className="fgg full">
            <label className="settings-toggle-row">
              <input
                type="checkbox"
                checked={(config.student_card_show_profile_image || "").toLowerCase() === "true"}
                onChange={(event) => setConfig((previous) => ({
                  ...previous,
                  student_card_show_profile_image: event.target.checked ? "true" : "false",
                }))}
                disabled={!isAdmin || !configReady}
              />
              <span>
                <strong>إظهار صورة الطالب في البطاقة المطبوعة</strong>
                <small>يمكن للمؤسسة اختيار بطاقة بصورة شخصية أو بدونها. الصفحة التعريفية تعرض المثال بالصورة دائماً.</small>
              </span>
            </label>
          </div>
        </div>
        {configMessage && <div className="alert ag">{configMessage}</div>}
        {isAdmin && (
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button className="btn btn-p" disabled={!configReady || !configDraft.dirty} onClick={() => void runSettingsAction(() => saveConfig())}>💾 حفظ الإعدادات</button>
          </div>
        )}
      </div>

      </>)}

      {activeSection === "reports" && isAdmin && (
        <>
          <div className="stitle">🖨️ تقارير المدرسة</div>
          <div className="card">
            <div className="fg">
              <div className="fgg">
                <label>من تاريخ *</label>
                <input
                  type="date"
                  value={schoolReportPeriod.fromDate}
                  onChange={(event) => setSchoolReportPeriod((previous) => ({ ...previous, fromDate: event.target.value }))}
                />
              </div>
              <div className="fgg">
                <label>إلى تاريخ *</label>
                <input
                  type="date"
                  value={schoolReportPeriod.toDate}
                  onChange={(event) => setSchoolReportPeriod((previous) => ({ ...previous, toDate: event.target.value }))}
                />
              </div>
            </div>
            <div className="alert ai">
              بطاقة الإحصاء والمتابعة تشمل إحصاء الطلاب، ملخص المؤطرين والحفظ، ثم صفحة متابعة مستقلة لكل مؤطر ضمن الفترة المحددة.
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <>
                <button className="btn btn-p" disabled={statisticsPrinting} onClick={() => void runSettingsAction(() => printStatistics())}>
                {statisticsPrinting ? "جارٍ تجهيز التقرير..." : "PDF — طباعة تقرير التعليم القرآني"}
              </button>
                <button className="btn btn-p" disabled={statisticsPrinting} onClick={() => void runSettingsAction(() => printStatistics("excel"))}>Excel</button>
              </>
            </div>
          </div>
        </>
      )}

      {activeSection === "academic" && isAdmin && (
        <>
          <div className="stitle">🎓 المستويات والمواد الدراسية</div>
          <div className="card"><AcademicReferenceSettings /></div>
        </>
      )}

      {activeSection === "branding" && (<>
      <div className="stitle">🎨 هوية المؤسسة</div>
      <div className="card">
        <div className="tenant-branding-settings">
          <div className="tenant-logo-editor">
            <ProfileImage
              src={branding.logoUrl || "/quran-school-mark.svg"}
              fileId={branding.logoFileId}
              signedUrl={branding.logoDirectUrl}
              signedUrlExpiresAtUtc={branding.logoDirectUrlExpiresAtUtc}
              fallbackSrc="/quran-school-mark.svg"
              allowPublicFallback
              alt="شعار المؤسسة"
            />
            <div>
              <strong>{branding.displayName || tenant?.name || "المؤسسة الحالية"}</strong>
              <p>يُستخدم الشعار في واجهة المؤسسة وبطاقات الطلاب والمطبوعات الخاصة بها.</p>
            </div>
          </div>

          <div className="fg">
            <div className="fgg">
              <label>اسم المؤسسة الظاهر *</label>
              <input
                value={brandingForm.displayName}
                onChange={(event) => setBrandingForm({ ...brandingForm, displayName: event.target.value })}
                disabled={!isAdmin}
              />
            </div>
            <div className="fgg">
              <label>بريد الدعم</label>
              <input
                type="email"
                value={brandingForm.supportEmail}
                onChange={(event) => setBrandingForm({ ...brandingForm, supportEmail: event.target.value })}
                disabled={!isAdmin}
              />
            </div>
            <div className="fgg">
              <label>اللون الرئيسي</label>
              <input
                type="color"
                value={brandingForm.primaryColor}
                onChange={(event) => setBrandingForm({ ...brandingForm, primaryColor: event.target.value })}
                disabled={!isAdmin}
              />
            </div>
            {!branding.logoFileId && (
              <div className="fgg">
                <label>رابط شعار خارجي (اختياري)</label>
                <input
                  type="url"
                  value={brandingForm.logoUrl}
                  onChange={(event) => setBrandingForm({ ...brandingForm, logoUrl: event.target.value })}
                  disabled={!isAdmin}
                  placeholder="https://..."
                />
              </div>
            )}
          </div>

          {isAdmin && (
            <div className="tenant-logo-actions">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(event) => setLogoFile(event.target.files?.[0] || null)}
              />
              <button className="btn btn-o" disabled={uploadingLogo || !logoFile} onClick={() => void runSettingsAction(() => uploadTenantLogo())}>
                {uploadingLogo ? "جارٍ الرفع..." : "⬆️ رفع شعار جديد"}
              </button>
              {branding.logoFileId && (
                <button className="btn btn-r" onClick={() => void runSettingsAction(() => removeTenantLogo())}>حذف الشعار</button>
              )}
              <button className="btn btn-p" disabled={savingBranding} onClick={() => void runSettingsAction(() => saveBranding())}>
                {savingBranding ? "جارٍ الحفظ..." : "💾 حفظ الهوية"}
              </button>
            </div>
          )}
          {brandingMessage && <div className="alert ag">{brandingMessage}</div>}
        </div>
      </div>

      </>)}

      {activeSection === "admin" && isAdmin && (
        <>
          <div className="stitle">➕ إنشاء حساب مستخدم</div>
          <div className="card">
            <div className="alert ai">يُنشأ الحساب داخل المؤسسة الحالية بالدور المحدد، وتصل للمستخدم رسالة تتضمن اسم المدرسة وبيانات الدخول الأساسية. لا تُرسل كلمة المرور نفسها عبر البريد حفاظاً على الأمان.</div>
            <div className="fg">
              <div className="fgg"><label>الاسم *</label><input value={account.firstName} onChange={(event) => setAccount({ ...account, firstName: event.target.value })} /></div>
              <div className="fgg"><label>اللقب *</label><input value={account.lastName} onChange={(event) => setAccount({ ...account, lastName: event.target.value })} /></div>
              <div className="fgg full"><label>البريد الإلكتروني *</label><input type="email" value={account.email} onChange={(event) => setAccount({ ...account, email: event.target.value })} /></div>
              <div className="fgg"><label>كلمة المرور *</label><input type="password" autoComplete="new-password" value={account.password} onChange={(event) => setAccount({ ...account, password: event.target.value })} /></div>
              <div className="fgg"><label>تأكيد كلمة المرور *</label><input type="password" autoComplete="new-password" value={account.confirmPassword} onChange={(event) => setAccount({ ...account, confirmPassword: event.target.value })} /></div>
              <div className="fgg"><label>الدور *</label><select value={account.role} onChange={(event) => setAccount({ ...account, role: event.target.value, teacherId: "", studentId: "" })}><option value="Teacher">معلم</option><option value="Student">طالب</option><option value="Admin">مدير</option></select></div>
              {account.role === "Teacher" && <div className="fgg"><label>ربط بملف معلم (اختياري)</label><select value={account.teacherId} onChange={(event) => setAccount({ ...account, teacherId: event.target.value })}><option value="">بدون ربط الآن</option>{teachers?.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</select></div>}
              {account.role === "Student" && <><div className="fgg"><label>بحث عن الطالب</label><input value={studentLookupSearch} onChange={(event) => setStudentLookupSearch(event.target.value)} placeholder="الاسم أو رقم التسجيل" /></div><div className="fgg"><label>ربط بملف طالب (اختياري)</label><select value={account.studentId} onChange={(event) => setAccount({ ...account, studentId: event.target.value })}><option value="">بدون ربط الآن</option>{account.studentId && !students?.some(student => student.id === account.studentId) && <option value={account.studentId}>الطالب المحدد</option>}{students?.map((student) => <option key={student.id} value={student.id}>{student.fullName} — {student.code}</option>)}</select></div></>}
            </div>
            {accountMessage && <div className="alert ag">{accountMessage}</div>}
            <button className="btn btn-p" disabled={creatingAccount} onClick={() => void runSettingsAction(() => createAccount())}>{creatingAccount ? "جارٍ الإنشاء..." : "✅ إنشاء الحساب"}</button>
          </div>

          <div className="stitle">✉️ إنشاء دعوة بدلاً من كلمة مرور مؤقتة</div>
          <div className="card">
            <div className="fg">
              <div className="fgg"><label>البريد الإلكتروني *</label><input type="email" value={invitation.email} onChange={(event) => setInvitation({ ...invitation, email: event.target.value })} /></div>
              <div className="fgg"><label>الدور</label><select value={invitation.role} onChange={(event) => setInvitation({ ...invitation, role: event.target.value })}><option value="Teacher">معلم</option><option value="Student">طالب</option><option value="Admin">مدير</option></select></div>
            </div>
            <button className="btn btn-o" onClick={() => void runSettingsAction(() => createInvitation())}>إنشاء الدعوة</button>
            {lastInvitationToken && <div className="alert ag" style={{ marginTop: 12, wordBreak: "break-all" }}><div style={{ flex: 1 }}><strong>رمز الدعوة:</strong> {lastInvitationToken}</div><button className="btn btn-o btn-sm" onClick={() => { if (!navigator.clipboard) { setError("تعذر نسخ الرمز. يمكنك تحديده ونسخه يدوياً."); return; } void navigator.clipboard.writeText(lastInvitationToken).catch(() => setError("تعذر نسخ الرمز. يمكنك تحديده ونسخه يدوياً.")); }}>نسخ</button></div>}
          </div>

          <div className="stitle">📨 الدعوات النشطة</div>
          <div className="card" style={{ padding: 0 }}>
            <div className="tw"><table><thead><tr><th>البريد</th><th>الدور</th><th>تاريخ الانتهاء</th><th>إجراءات</th></tr></thead><tbody>{invitations.length ? invitations.map((item) => <tr key={item.id}><td>{item.email}</td><td>{ROLE_LABELS[normalizeRole(item.role)] || item.role}</td><td>{new Date(item.expiresAtUtc).toLocaleString("ar-DZ")}</td><td style={{ display: "flex", gap: 4 }}><button className="btn btn-o btn-sm" onClick={() => void runSettingsAction(() => resendInvitation(item.id))}>إعادة</button><button className="btn btn-r btn-sm" onClick={() => void runSettingsAction(() => revokeInvitation(item.id))}>إلغاء</button></td></tr>) : !invitationsPagination.loading && !invitationsPagination.error ? <tr><td colSpan={4} style={{ textAlign: "center", color: "var(--muted)" }}>لا توجد دعوات نشطة</td></tr> : null}</tbody></table></div>
            <div style={{ padding: "0 16px 16px" }}>
              <QueryFeedback loading={invitationsPagination.loading} error={invitationsPagination.error} empty={false} onRetry={invitationsPagination.refetch} />
              <CursorPaginationControls
                page={invitationsPagination.page}
                pageSize={invitationsPagination.pageSize}
                onPageSizeChange={invitationsPagination.setPageSize}
                totalCount={invitationsPagination.totalCount}
                canPrevious={invitationsPagination.canPrevious}
                hasNextPage={invitationsPagination.hasNextPage}
                loading={invitationsPagination.loading}
                onPrevious={invitationsPagination.previousPage}
                onNext={invitationsPagination.nextPage}
              />
            </div>
          </div>

          <div className="stitle" style={{ marginTop: 16 }}>👥 أعضاء المؤسسة</div>
          <div className="card" style={{ padding: 0 }}>
            <div className="tw"><table><thead><tr><th>الاسم</th><th>البريد</th><th>الدور</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>{members.length ? members.map((member) => <tr key={member.userId}><td><strong>{member.displayName}</strong>{member.isOwner && <span className="b bo" style={{ marginInlineStart: 6 }}>محمي</span>}</td><td>{member.email || "—"}</td><td>{member.isOwner ? ROLE_LABELS.superadmin : ROLE_LABELS[normalizeRole(member.role)] || member.role}</td><td><span className={`b ${member.isDeleted ? "br" : "bg"}`}>{member.isDeleted ? "محذوف" : "نشط"}</span></td><td style={{ display: "flex", gap: 4 }}>{member.isOwner ? <span className="b bgy">لا يمكن التعديل أو الحذف</span> : <><button className="btn btn-o btn-sm" onClick={() => openMemberEditor(member)}>تعديل وربط</button><button className="btn btn-r btn-sm" onClick={() => void runSettingsAction(() => removeMember(member))}>إزالة</button></>}</td></tr>) : !membersPagination.loading && !membersPagination.error ? <tr><td colSpan={5} style={{ textAlign: "center", color: "var(--muted)" }}>لا يوجد أعضاء</td></tr> : null}</tbody></table></div>
            <div style={{ padding: "0 16px 16px" }}>
              <QueryFeedback loading={membersPagination.loading} error={membersPagination.error} empty={false} onRetry={membersPagination.refetch} />
              <CursorPaginationControls
                page={membersPagination.page}
                pageSize={membersPagination.pageSize}
                onPageSizeChange={membersPagination.setPageSize}
                totalCount={membersPagination.totalCount}
                canPrevious={membersPagination.canPrevious}
                hasNextPage={membersPagination.hasNextPage}
                loading={membersPagination.loading}
                onPrevious={membersPagination.previousPage}
                onNext={membersPagination.nextPage}
              />
            </div>
          </div>

          {selectedMember && !selectedMember.isOwner && (
            <div className="card">
              <div className="stitle">تعديل {selectedMember.displayName}</div>
              <div className="fg">
                <div className="fgg"><label>الدور</label><select value={memberForm.role} onChange={(event) => setMemberForm({ ...memberForm, role: event.target.value, teacherId: "", studentId: "" })}><option value="" disabled>اختر الدور صراحة</option><option value="Admin">مدير</option><option value="Teacher">معلم</option><option value="Student">طالب</option></select></div>
                {normalizeRole(memberForm.role) === "teacher" && <div className="fgg"><label>ربط بملف معلم</label><select value={memberForm.teacherId} onChange={(event) => setMemberForm({ ...memberForm, teacherId: event.target.value })}><option value="">بدون تغيير الربط</option>{teachers?.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</select></div>}
                {normalizeRole(memberForm.role) === "student" && <><div className="fgg"><label>بحث عن الطالب</label><input value={studentLookupSearch} onChange={(event) => setStudentLookupSearch(event.target.value)} placeholder="الاسم أو رقم التسجيل" /></div><div className="fgg"><label>ربط بملف طالب</label><select value={memberForm.studentId} onChange={(event) => setMemberForm({ ...memberForm, studentId: event.target.value })}><option value="">بدون تغيير الربط</option>{memberForm.studentId && !students?.some(student => student.id === memberForm.studentId) && <option value={memberForm.studentId}>الطالب المحدد</option>}{students?.map((student) => <option key={student.id} value={student.id}>{student.fullName} — {student.code}</option>)}</select></div></>}
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}><button className="btn btn-o" onClick={() => setSelectedMember(null)}>إلغاء</button><button className="btn btn-p" disabled={!memberForm.role} onClick={() => void runSettingsAction(() => saveMember())}>💾 حفظ</button></div>
            </div>
          )}

          {import.meta.env.VITE_ENABLE_BACKUPS === "true" && <>
          <div className="stitle">💾 النسخ الاحتياطي والاستعادة الذكية</div>
          <div className="backup-management-grid">
            <section className="card backup-export-card">
              <h3>⬇️ تصدير نسخة حالية</h3>
              <p>تنزيل نسخة احتياطية خاصة بالمؤسسة تشمل المستويات والمواد الدراسية والسنوات الدراسية وعلامات الفصول، إضافة إلى بقية بيانات المدرسة والمتابعة القرآنية والتربوية.</p>
              <button className="btn btn-p" onClick={() => void runSettingsAction(() => exportBackup())}>تحميل نسخة احتياطية</button>
            </section>

            <section className="card backup-restore-card">
              <h3>♻️ استعادة نسخة قديمة أو حالية</h3>
              <p>تُنشئ الاستعادة معرفات جديدة وتعيد ربط المستويات والمواد والطلاب والسنوات الدراسية وعلامات الفصول وبقية العلاقات تلقائياً. النسخ القديمة التي تحتوي أسماء مستويات نصية فقط تُحوّل بأمان إلى مستويات خاصة بالمؤسسة.</p>

              <div className="backup-restore-fields">
                <label>
                  <span>ملف النسخة الاحتياطية</span>
                  <input
                    type="file"
                    key={restoreInputVersion}
                    accept="application/json,.json"
                    onChange={(event) => {
                      setRestoreFile(event.target.files?.[0] || null);
                      setRestorePreview(null);
                      setRestoreApproval(null);
                      setRestoreMessage("");
                    }}
                  />
                </label>
                <label>
                  <span>طريقة الاستعادة</span>
                  <select
                    value={restoreMode}
                    onChange={(event) => {
                      setRestoreMode(event.target.value as "replace" | "merge");
                      setRestorePreview(null);
                      setRestoreApproval(null);
                      setRestoreMessage("");
                    }}
                  >
                    <option value="replace">استبدال بيانات المدرسة الحالية</option>
                    <option value="merge">دمج مع البيانات الحالية</option>
                  </select>
                </label>
              </div>

              <div className={`backup-mode-note ${restoreMode}`}>
                {restoreMode === "replace"
                  ? "وضع الاستبدال: يُفحص كامل الملف وعلاقات المستويات والمواد والسجلات الدراسية أولاً، ثم يتم الاستبدال داخل معاملة واحدة. الحسابات وتسجيل الدخول لا تُحذف."
                  : "وضع الدمج: تبقى البيانات الحالية، وتُطابق المستويات والمواد الموجودة بالرمز أو الاسم، وتُحل تعارضات رمز الطالب واسم الفوج دون استعمال معرفات النسخة القديمة."}
              </div>

              <div className="backup-restore-actions">
                <button className="btn btn-o" disabled={restoring || !restoreFile} onClick={() => void runSettingsAction(() => restoreBackup(true))}>
                  {restoring ? "جارٍ الفحص..." : "🔍 فحص ومعاينة"}
                </button>
                <button
                  className="btn btn-r"
                  disabled={restoring || !restoreFile || !restoreReady}
                  onClick={() => void runSettingsAction(() => restoreBackup(false))}
                >
                  {restoring ? "جارٍ التنفيذ..." : restoreMode === "replace" ? "تنفيذ الاستبدال" : "تنفيذ الدمج"}
                </button>
              </div>

              {restoreMessage && <div className="alert ag backup-restore-message">{restoreMessage}</div>}
              {restorePreview && (
                <div className="backup-preview">
                  <div className="backup-preview-head">
                    <strong>{restorePreview.dryRun ? "نتيجة المعاينة" : "نتيجة الاستعادة"}</strong>
                    <span>{restorePreview.schemaVersion} · {restorePreview.mode === "replace" ? "استبدال" : "دمج"}</span>
                  </div>
                  <div className="backup-preview-counts">
                    {Object.entries(restorePreview.importedCounts).map(([section, count]) => (
                      <span key={section}><b>{count.toLocaleString("ar-DZ")}</b>{BACKUP_SECTION_LABELS[section] || section}</span>
                    ))}
                  </div>
                  {restorePreview.warnings.length > 0 && (
                    <ul className="backup-preview-warnings">
                      {restorePreview.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                    </ul>
                  )}
                </div>
              )}
            </section>
          </div>
          </>}
        </>
      )}

      {activeSection === "system" && (<>
      <div className="stitle">⚙️ معلومات النظام</div>
      <div className="card"><div style={{ textAlign: "center" }}><div style={{ fontSize: 28 }}>🕌</div><div style={{ color: "var(--muted)" }}>الإصدار</div><strong>v1.0</strong></div></div>
      </>)}
      </fieldset>
    </div>
  );
}
