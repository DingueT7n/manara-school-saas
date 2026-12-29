import type { RefObject } from "react";
import { useLocation } from "react-router-dom";
import { useApi } from "../../shared/hooks/useApi";
import type { SchoolDashboard } from "../../shared/contracts/index";

const TITLES: Record<string, string> = {
  "/dashboard": "لوحة التحكم", "/students": "الطلاب", "/teachers": "المعلمون",
  "/groups": "الأفواج", "/sessions": "الحصص الدراسية", "/schedule": "الجدول الأسبوعي",
  "/attendance": "الحضور والحفظ", "/quran": "متابعة التحفيظ", "/exams": "التقييمات",
  "/examscores": "نقاط الامتحانات", "/fees": "الرسوم الدراسية",
  "/discipline": "المتابعة التربوية والعقوبات", "/my-discipline": "سجل العقوبات", "/settings": "الإعدادات", "/audit": "سجل العمليات",
};

export function Topbar({ onMenu, menuOpen, menuTrigger }: { onMenu: () => void; menuOpen: boolean; menuTrigger: RefObject<HTMLButtonElement> }) {
  const loc = useLocation();
  const { data } = useApi<SchoolDashboard>("/dashboard/overview", { staleTimeMs: 30_000 });
  const d = new Date();
  const days = ["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"];
  const months = ["جانفي","فيفري","مارس","أفريل","ماي","جوان","جويلية","أوت","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];

  return (
    <div id="topbar">
      <button type="button" ref={menuTrigger} aria-expanded={menuOpen} aria-controls="sb" className="mobile-menu-trigger" onClick={onMenu} aria-label="فتح القائمة">☰</button>
      <div className="tb-title">{TITLES[loc.pathname] || (loc.pathname.startsWith("/students/") ? "ملف الطالب" : "")}</div>
      <div className="tb-r">
        <div className="tb-stats">
          <div className="tb-st">👦 <strong>{data?.activeStudents ?? "—"}</strong> طالب</div>
          <div className="tb-st">👨‍🏫 <strong>{data?.activeTeachers ?? "—"}</strong> معلم</div>
        </div>
        <div className="tb-date">{days[d.getDay()]} {d.getDate()} {months[d.getMonth()]} {d.getFullYear()}</div>
      </div>
    </div>
  );
}