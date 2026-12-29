import type { ReportFormat } from "../../reports/printDocument";
import { Fragment, useEffect, useMemo, useState } from "react";
import { useExclusiveAction } from "../../../shared/hooks/useExclusiveAction";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { canEditLoadedData } from "../../../shared/hooks/scopedDraft";
import { useApi } from "../../../shared/hooks/useApi";
import { useSchoolReferenceData } from "../../reference-data/useSchoolReferenceData";
import { useAuth } from "../../../shared/session/useAuth";
import api from "../../../shared/api/api";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";
import { printScheduleReport } from "../../reports/printReports";
import type { SchoolConfigResponse, SessionLookup } from "../../../shared/contracts/index";
import { dayLabel, fmt12 } from "../../../shared/contracts/index";

const DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const DEFAULT_TIME_SLOTS = ["05:00", "06:00", "07:00", "08:00", "16:00", "17:00", "18:00", "19:00", "20:00"];
const CONFIG_KEY = "schedule_time_slots";

const SCHEDULE_CLASSES: Record<string, string> = {
  hifz: "sp-hifz", rev: "sp-rev", tila: "sp-tila",
  sira: "sp-sira", fiqh: "sp-fiqh", mtn: "sp-mtn", other: "sp-rev",
};

function normalizeTime(value: string): string | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function sortSlots(slots: string[]): string[] {
  return [...new Set(slots.map(normalizeTime).filter((value): value is string => Boolean(value)))]
    .sort((left, right) => left.localeCompare(right));
}

function parseConfiguredSlots(value?: string): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed)
      ? sortSlots(parsed.filter((item): item is string => typeof item === "string"))
      : [];
  } catch {
    return sortSlots(value.split(","));
  }
}

export default function Schedule() {
  const { isAdmin, user, tenant } = useAuth();
  const sessionsQuery = useApi<SessionLookup[]>("/lookups/sessions?limit=500", { staleTimeMs: 5 * 60_000 });
  const referencesQuery = useSchoolReferenceData();
  const groups = referencesQuery.data?.groups || [];
  const sessions = sessionsQuery.data;
  const configQuery = useApi<SchoolConfigResponse>("/config");
  const schoolConfig = configQuery.data;
  const [groupId, setGroupId] = useState("");
  const [timeSlots, setTimeSlots] = useState<string[]>(DEFAULT_TIME_SLOTS);
  const [newTime, setNewTime] = useState("09:00");
  const [slotsInitialized, setSlotsInitialized] = useState(false);
  const action = useExclusiveAction();
  const saving = action.busy;
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [reportPrinting, setReportPrinting] = useState(false);

  const sessionStartSlots = useMemo(
    () => sortSlots((sessions || []).map((session) => session.startTime.slice(0, 5))),
    [sessions],
  );

  useEffect(() => {
    if (slotsInitialized || !schoolConfig || !sessions || configQuery.loading || sessionsQuery.loading || configQuery.error || sessionsQuery.error) return;
    const configured = parseConfiguredSlots(schoolConfig.values?.[CONFIG_KEY]);
    setTimeSlots(configured.length ? configured : sessionStartSlots.length ? sessionStartSlots : DEFAULT_TIME_SLOTS);
    setSlotsInitialized(true);
  }, [schoolConfig, sessions, configQuery.loading, sessionsQuery.loading, configQuery.error, sessionsQuery.error, sessionStartSlots, slotsInitialized]);

  const canEdit = isAdmin && slotsInitialized && !saving && canEditLoadedData(configQuery, sessionsQuery) && (sessions?.length ?? 0) < 500;
  const filtered = sessions?.filter((session) => !groupId || session.groupId === groupId) || [];
  const displayTimeSlots = useMemo(
    () => sortSlots([...timeSlots, ...filtered.map((session) => session.startTime.slice(0, 5))]),
    [filtered, timeSlots],
  );

  const matches = (session: SessionLookup, day: string, time: string) =>
    session.day.trim().toLowerCase() === day.toLowerCase()
    && session.startTime.slice(0, 5) === time;

  const addTimeSlot = () => {
    if (!canEdit) return;
    const normalized = normalizeTime(newTime);
    if (!normalized) {
      setError("أدخل وقتاً صحيحاً.");
      return;
    }
    if (timeSlots.includes(normalized)) {
      setError("هذا الوقت موجود مسبقاً في الجدول.");
      return;
    }
    setTimeSlots((previous) => sortSlots([...previous, normalized]));
    setError("");
    setMessage("");
  };

  const removeTimeSlot = (slot: string) => {
    if (!canEdit) return;
    const linkedSessions = (sessions || []).filter((session) => session.startTime.slice(0, 5) === slot);
    if (linkedSessions.length) {
      setError(`لا يمكن حذف ${fmt12(slot)} لأن ${linkedSessions.length} حصة تبدأ في هذا الوقت. غيّر وقت الحصص أولاً.`);
      return;
    }
    if (timeSlots.length === 1) {
      setError("يجب أن يحتوي الجدول على وقت واحد على الأقل.");
      return;
    }
    setTimeSlots((previous) => previous.filter((item) => item !== slot));
    setError("");
    setMessage("");
  };

  const useSessionTimes = () => {
    if (!canEdit) return;
    if (!sessionStartSlots.length) {
      setError("لا توجد حصص حالية لاستخراج الأوقات منها.");
      return;
    }
    setTimeSlots(sessionStartSlots);
    setError("");
    setMessage("تم تجهيز الأوقات من الحصص الحالية. اضغط حفظ لاعتمادها للجميع.");
  };

  const saveTimeSlots = () => action.run(async () => {
    if (!canEdit) return;
    if (!timeSlots.length) {
      setError("أضف وقتاً واحداً على الأقل.");
      return;
    }

    try {
      await api.put<SchoolConfigResponse>("/config", {
        values: { [CONFIG_KEY]: JSON.stringify(sortSlots(timeSlots)) },
      });
      await configQuery.refetch();
      setMessage("✅ تم حفظ ساعات الجدول للمؤسسة.");
      setError("");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر حفظ ساعات الجدول"));
    }
  });

  const printSchedule = async (format: ReportFormat = "pdf") => {
    setReportPrinting(true);
    setError("");
    try {
      await printScheduleReport(groupId || null, {
        format,
        printedBy: user?.fullname || user?.username || "المستخدم",
        fallbackTenantName: tenant?.name,
      });
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر تجهيز الجدول للطباعة"));
    } finally {
      setReportPrinting(false);
    }
  };

  return (
    <div className="page act">
      <div className="bg-row responsive-toolbar schedule-toolbar">
        <select value={groupId} onChange={(event) => setGroupId(event.target.value)}>
          <option value="">كل الأفواج</option>
          {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select>
        <>
          <button className="btn btn-o" disabled={reportPrinting} onClick={() => void printSchedule()}>
          {reportPrinting ? "جارٍ تجهيز التقرير..." : "PDF — طباعة الجدول"}
        </button>
          <button className="btn btn-o" disabled={reportPrinting} onClick={() => void printSchedule("excel")}>Excel</button>
        </>
      </div>

      <QueryFeedback loading={sessionsQuery.loading || referencesQuery.loading || configQuery.loading}
        error={sessionsQuery.error || referencesQuery.error || configQuery.error}
        onRetry={() => Promise.all([sessionsQuery.refetch(), referencesQuery.refetch(), configQuery.refetch()])} />
      {(sessions?.length ?? 0) >= 500 && <div className="alert aw" role="alert">قد تكون قائمة الحصص غير كاملة (الحد 500). تم تعطيل تعديل ساعات الجدول لحماية الحصص غير المعروضة.</div>}
      {isAdmin && (
        <section className="card schedule-slot-editor" aria-labelledby="schedule-slot-title">
          <div className="schedule-slot-heading">
            <div>
              <h3 id="schedule-slot-title">🕐 ساعات الجدول</h3>
              <p>أضف فقط الساعات التي تستعملها المؤسسة. لا يمكن حذف ساعة مرتبطة بحصة قائمة حتى لا تختفي الحصة من الجدول.</p>
            </div>
            <button className="btn btn-o btn-sm" disabled={!canEdit} onClick={useSessionTimes}>استخدام أوقات الحصص الحالية</button>
          </div>

          <div className="schedule-slot-list">
            {timeSlots.map((slot) => (
              <span className="schedule-slot-chip" key={slot}>
                <b>{fmt12(slot)}</b>
                <button type="button" disabled={!canEdit} onClick={() => removeTimeSlot(slot)} aria-label={`حذف ${fmt12(slot)}`}>×</button>
              </span>
            ))}
          </div>

          <div className="schedule-slot-actions">
            <label>
              <span>وقت جديد</span>
              <input type="time" disabled={!canEdit} value={newTime} onChange={(event) => setNewTime(event.target.value)} />
            </label>
            <button className="btn btn-o" disabled={!canEdit} onClick={addTimeSlot}>+ إضافة الوقت</button>
            <button className="btn btn-p" disabled={!canEdit} onClick={() => void saveTimeSlots()}>
              {saving ? "جارٍ الحفظ..." : "💾 حفظ الساعات"}
            </button>
          </div>
        </section>
      )}

      {error && <div className="alert aw">⚠️ {error}</div>}
      {message && <div className="alert ag">{message}</div>}

      <div className="card schedule-card">
        <div className="sch-wrap">
          <div className="sch" style={{ gridTemplateColumns: `86px repeat(${DAYS.length}, minmax(130px, 1fr))` }}>
            <div className="sch-h">الوقت</div>
            {DAYS.map((day) => <div className="sch-h" key={day}>{dayLabel(day)}</div>)}
            {displayTimeSlots.map((time) => {
              const configured = timeSlots.includes(time);
              return (
              <Fragment key={time}>
                <div className="sch-t">
                  {fmt12(time)}
                  {!configured && <small className="schedule-unconfigured-label">وقت حصة غير محفوظ</small>}
                  {isAdmin && (configured
                    ? <button type="button" className="schedule-row-remove" disabled={!canEdit} onClick={() => removeTimeSlot(time)} aria-label={`حذف صف ${fmt12(time)}`}>×</button>
                    : <button type="button" className="schedule-row-add" disabled={!canEdit} onClick={() => { if (canEdit) setTimeSlots(previous => sortSlots([...previous, time])); }} aria-label={`إضافة صف ${fmt12(time)} إلى الإعدادات`}>+</button>)}
                </div>
                {DAYS.map((day) => {
                  const matchingSessions = filtered.filter((session) => matches(session, day, time));
                  return (
                    <div className="sch-c" key={`${day}-${time}`}>
                      {matchingSessions.map((session) => {
                        const group = groups.find((item) => item.id === session.groupId);
                        const subjectClass = session.subjectKind === "quran-memorization"
                          ? "sp-hifz"
                          : session.subjectKind === "quran-revision"
                            ? "sp-rev"
                            : session.subjectKind === "matn"
                              ? "sp-mtn"
                              : SCHEDULE_CLASSES[session.subject] || "sp-sira";
                        return (
                          <div className={`sch-pill ${subjectClass}`} key={session.id}>
                            <strong>{session.subjectIcon || "📚"} {session.subjectName || session.subject}</strong>
                            <small>{session.groupName}</small>
                            <small>{session.durationMinutes} د {group?.room ? `· ${group.room}` : ""}</small>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </Fragment>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
