import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../shared/session/useAuth";
import { useTenantBranding } from "../../features/branding/useTenantBranding";
import { ProfileImage } from "../../shared/media/ProfileImage";

const NAV = [
  {
    sec: "الرئيسية",
    roles: ["admin", "teacher", "student", "viewer"],
    items: [{ page: "/dashboard", icon: "🏠", label: "لوحة التحكم" }],
  },
  {
    sec: "التنظيم",
    roles: ["admin", "teacher", "student", "viewer"],
    items: [
      { page: "/students", icon: "📚", label: "الطلاب" },
      { page: "/teachers", icon: "👨‍🏫", label: "المعلمون", roles: ["admin", "teacher", "viewer"] },
      { page: "/groups", icon: "👥", label: "الأفواج" },
    ],
  },
  {
    sec: "الحصص والتعليم",
    roles: ["admin", "teacher", "student", "viewer"],
    items: [
      { page: "/sessions", icon: "🕐", label: "الحصص" },
      { page: "/schedule", icon: "📅", label: "الجدول الأسبوعي" },
      { page: "/attendance", icon: "✅", label: "الحضور والحفظ" },
      { page: "/quran", icon: "📿", label: "متابعة التحفيظ" },
    ],
  },
  {
    sec: "المتابعة الإدارية",
    roles: ["admin", "teacher", "student", "viewer"],
    items: [
      { page: "/exams", icon: "📝", label: "التقييمات" },
      { page: "/examscores", icon: "🏅", label: "نقاط الامتحانات" },
      { page: "/fees", icon: "💰", label: "الرسوم الدراسية", roles: ["admin", "teacher", "viewer"] },
      { page: "/discipline", icon: "⚖️", label: "المتابعة التربوية", roles: ["admin", "teacher"] },
    ],
  },
  {
    sec: "الحساب",
    roles: ["admin", "teacher", "student", "viewer"],
    items: [
      { page: "/my-attendance", icon: "✅", label: "سجل الحضور", roles: ["student"] },
      { page: "/my-discipline", icon: "⚖️", label: "سجل العقوبات", roles: ["student"] },
      { page: "/settings", icon: "⚙️", label: "الإعدادات وكلمة المرور" },
    ],
  },
  {
    sec: "الإدارة",
    roles: ["admin"],
    items: [
      { page: "/audit", icon: "🔍", label: "سجل العمليات" },
    ],
  },
];

const ROLE_LABELS: Record<string, string> = {
  admin: "مدير النظام",
  teacher: "معلم",
  student: "طالب",
  viewer: "مستخدم للقراءة",
};

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, tenant, role, logout } = useAuth();
  const { branding } = useTenantBranding();
  const navigate = useNavigate();
  const location = useLocation();

  const signOut = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const goTo = (page: string) => {
    navigate(page);
    onClose();
  };

  return (
    <nav id="sb" className={open ? "is-open" : ""} aria-label="القائمة الرئيسية">
      <button type="button" className="sidebar-mobile-close" onClick={onClose} aria-label="إغلاق القائمة">✕</button>
      <div className="sb-brand">
        <ProfileImage
          loading="eager"
          src={branding.logoUrl || "/quran-school-mark.svg"}
          fileId={branding.logoFileId}
          signedUrl={branding.logoDirectUrl}
          signedUrlExpiresAtUtc={branding.logoDirectUrlExpiresAtUtc}
          fallbackSrc="/quran-school-mark.svg"
          allowPublicFallback
          alt={`شعار ${branding.displayName || tenant?.name || "المؤسسة"}`}
          style={{ width: 115, height: 115 }}
          className="circle-image"
        />
        <div className="sb-name">{branding.displayName || tenant?.name || "المؤسسة الحالية"}</div>
        <div className="sb-sub">منارة القرآن لإدارة المدارس القرآنية</div>
      </div>

      <div className="sb-db" title={tenant?.identifier}>
        <span className="db-dot" />
        <span>{tenant?.name || "المؤسسة الحالية"}</span>
      </div>

      {NAV.map((section) => {
        if (!section.roles.includes(role || "")) return null;

        const visibleItems = section.items.filter((item) =>
          !("roles" in item) || !item.roles || item.roles.includes(role || ""),
        );

        if (!visibleItems.length) return null;

        return (
          <div className="nav-sec" key={section.sec}>
            <div className="nav-lbl">{section.sec}</div>
            {visibleItems.map((item) => {
              const active = location.pathname === item.page
                || location.pathname.startsWith(`${item.page}/`);

              return (
                <button
                  type="button"
                  key={item.page}
                  className={`ni ${active ? "act" : ""}`}
                  aria-current={active ? "page" : undefined}
                  onClick={() => goTo(item.page)}
                >
                  <span className="ni-ic">{item.icon}</span>
                  {item.label}
                </button>
              );
            })}
          </div>
        );
      })}

      <div className="sb-actions">
        <div style={{ padding: "6px 4px 2px" }}>
          <div className="sidebar-user-card">
            <ProfileImage
              className="sidebar-user-avatar-image"
              src={user?.profileImageUrl}
              alt={`صورة ${user?.fullname || user?.username || "المستخدم"}`}
            />
            <div className="sidebar-user-info">
              <div className="sidebar-user-name">
                {user?.fullname || user?.username || "—"}
              </div>
              <div className="sidebar-user-role">
                {ROLE_LABELS[role || ""] || role}
              </div>
            </div>
            <button type="button" className="sidebar-logout" onClick={() => void signOut()}>
              خروج
            </button>
          </div>
        </div>
      </div>

      <div className="sb-foot">منارة القرآن © 2026</div>
    </nav>
  );
}