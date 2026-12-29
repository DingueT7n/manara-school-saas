import { Link } from "react-router-dom";
import type { SchoolDashboard } from "../../../shared/contracts/index";
import { Overview } from "../Overview";

const attendanceTrend = [105, 121, 97, 135, 117, 129, 138].map((present, i) => {
  const absent = [10, 7, 12, 9, 15, 5, 6][i];
  const total = present + absent;
  return {date: `2026-10-${12+i}`, present, absent, total, attendanceRate: Math.round(1000*present/total)/10};
});
const today = attendanceTrend[6];
const groups = ["الفجر", "الكوثر", "النور", "الفتح", "الإحسان"];
const subjects = ["حفظ القرآن", "المراجعة", "التجويد", "المتون"];
const school: SchoolDashboard = {
  activeStudents: 248, activeTeachers: 16, groups: 12, sessions: 54, sessionsToday: 8,
  absentToday: today.absent, presentToday: today.present, attendanceRecordedToday: today.total,
  attendanceRateToday: today.attendanceRate, attendanceTrend, studentsWithoutGroup: 3, disciplineLast30Days: 2,
  studentsByQuranLevel: ["المبتدئ", "المتوسط", "المتقدم", "الإجازة"].map((label,i) =>
    ({key:label, label, value:[94,78,52,24][i]})),
  sessionsBySubject: subjects.map((label,i) => ({key:label, label, value:[24,16,10,4][i]})),
  topStudents: ["مريم سالم","ياسين ناصر","نور خالد","عمر فؤاد","سلمى حسن"].map((fullName,i) =>
    ({id:String(i), fullName, groupName:groups[i], memorizedJuz: [29,27,25,23,21][i]})),
  recentSessions: subjects.map((subject,i) => ({
    id:String(i), groupId:String(i), groupName:groups[i], day:["sunday","monday","tuesday","wednesday"][i],
    startTime:["08:00","10:00","14:00","16:00"][i], durationMinutes:60, period:i<2?"morning":"evening",
    sessionSubjectId:null, subject, subjectName:subject, subjectIcon:null, subjectKind:"general", surah:null,
  })),
};

export default function Demo() {
  return <div className="demo-shell">
    <header><div>
      <Link to="/"><img src="/quran-school-mark.svg" width="44" height="44" alt=""/>منارة القرآن</Link>
      <span>بيانات تجريبية</span>
      <Link to="/login">تسجيل الدخول ←</Link>
    </div></header>
    <main><Overview data={school}/></main>
  </div>;
}
