import { useState } from "react";
import { dayLabel, fmt12, type SchoolDashboard } from "../../shared/contracts/index";
import "./overview.css";

const dateLabel = new Intl.DateTimeFormat("ar-DZ", {weekday:"long", day:"numeric", month:"long"});
const weekday = new Intl.DateTimeFormat("ar-DZ", {weekday:"long"});
const localDate = (date: string) => new Date(date+"T12:00:00");

function Attendance({days}: {days: SchoolDashboard["attendanceTrend"]}) {
  const [selected, select] = useState("");
  const day = days.find(d => d.date === selected) ?? days.at(-1);
  const max = Math.max(1,...days.map(d => d.total));
  return <section className="ov-card">
    <div className="ov-title"><h2>الحضور والغياب</h2><small>آخر ٧ أيام</small></div>
    <div className="ov-summary" aria-live="polite">
      {day && <><strong>{dateLabel.format(localDate(day.date))}</strong>
        <span>حاضر {day.present}</span><span>غائب {day.absent}</span></>}
    </div>
    {days.length ? <div className="ov-week">
      {days.map(d => <button key={d.date} type="button" aria-pressed={day?.date === d.date}
        aria-label={dateLabel.format(localDate(d.date)) + "، حاضر " + d.present + "، غائب " + d.absent}
        onClick={() => select(d.date)}>
        <b>{d.total || "—"}</b>
        <i style={{height:112*d.absent/max}}/><i style={{height:112*d.present/max}}/>
        <span>{weekday.format(localDate(d.date))}</span>
      </button>)}
    </div> : <p>لا توجد سجلات حضور.</p>}
  </section>;
}

function Distribution({data}: {data: SchoolDashboard}) {
  const [levels, showLevels] = useState(true);
  const rows = levels ? data.studentsByQuranLevel : data.sessionsBySubject;
  const max = Math.max(1,...rows.map(row => row.value));
  return <section className="ov-card">
    <div className="ov-title"><h2>التوزيع</h2><div className="ov-switch">
      <button aria-pressed={levels} onClick={() => showLevels(true)}>المستويات</button>
      <button aria-pressed={!levels} onClick={() => showLevels(false)}>المواد</button>
    </div></div>
    <div aria-live="polite">
      {rows.map(row => <div className="ov-level" key={row.key}>
        <span>{row.label}</span><b>{row.value} {levels ? "طالب" : "حصة"}</b>
        <div><i style={{width:100*row.value/max+"%"}}/></div>
      </div>)}
      {!rows.length && <p>لا توجد بيانات بعد.</p>}
    </div>
  </section>;
}

export function Overview({data}: {data: SchoolDashboard}) {
  const today = data.attendanceTrend.at(-1);
  const rate = data.attendanceRateToday;
  return <div className="overview">
    <div className="ov-banner">
      <div>
        <small>{today && dateLabel.format(localDate(today.date))}</small>
        <h1>نظرة عامة على المدرسة</h1>
        <div className="ov-counts">
          {[[data.activeStudents,"طالب نشط"],[data.activeTeachers,"معلّم نشط"],[data.groups,"فوج"],[data.sessionsToday,"حصص اليوم"]].map(([value,label]) =>
            <div key={label}><b>{value}</b>{label}</div>)}
        </div>
      </div>
      <div className="ov-today">
        <div className="ov-ring" style={{background:`conic-gradient(#f2cf86 ${rate}%,#ffffff26 0)`}}>
          <b dir="ltr">{data.attendanceRecordedToday ? rate+"%" : "—"}</b>
        </div>
        <div><strong>حضور اليوم</strong><p>{data.attendanceRecordedToday ? `${data.presentToday} حاضر · ${data.absentToday} غائب` : "لم يُسجّل بعد"}</p></div>
      </div>
    </div>
    <div className="ov-grid">
      <Attendance days={data.attendanceTrend}/>
      <Distribution data={data}/>
      <section className="ov-card">
        <div className="ov-title"><h2>الطلاب الأكثر حفظًا</h2><small>عدد الأجزاء</small></div>
        {data.topStudents.map((s,i) => <div className="ov-row" key={s.id}>
          <b>{i+1}</b><strong>{s.fullName}</strong><small>{s.groupName || "دون فوج"}</small><em>{s.memorizedJuz}</em>
        </div>)}
        {!data.topStudents.length && <p>لا توجد بيانات حفظ.</p>}
      </section>
      <section className="ov-card">
        <div className="ov-title"><h2>أحدث الحصص</h2><small>{data.sessions} إجمالًا</small></div>
        {data.recentSessions.map(s => <div className="ov-row" key={s.id}>
          <strong>{s.subjectName || s.subject}<small>{s.groupName} · {s.durationMinutes} د {s.surah}</small></strong>
          <span>{dayLabel(s.day)}<small>{fmt12(s.startTime)}</small></span>
        </div>)}
        {!data.recentSessions.length && <p>لا توجد حصص مبرمجة.</p>}
      </section>
    </div>
    <p className="ov-note">طلاب دون فوج <b>{data.studentsWithoutGroup}</b> · مخالفات آخر ٣٠ يومًا <b>{data.disciplineLast30Days}</b></p>
  </div>;
}
