import type {
  QuranActivityType,
  QuranCatalog,
  QuranProgressInput,
  QuranProgressOutcome,
  QuranTargetInput,
} from "../../../shared/contracts/index";
import { FALLBACK_QURAN_CATALOG } from "../../../shared/contracts/index";

const ACTIVITY_LABELS: Record<QuranActivityType, string> = {
  memorization: "حفظ جديد",
  revision: "مراجعة",
  matn: "متون",
};

const OUTCOME_LABELS: Record<QuranProgressOutcome, string> = {
  completed: "تم كاملاً",
  partial: "تم جزئياً",
  notCompleted: "لم يتم",
};

export function createQuranTarget(activityType: QuranActivityType = "memorization"): QuranTargetInput {
  return {
    activityType,
    targetType: "surah",
    endSurahNumber: null, matnName: null, fromVerse: null, toVerse: null,
    surahNumber: null,
    fromAyah: null,
    toAyah: null,
    hizbNumber: null,
    notes: null,
  };
}

export function createQuranProgress(activityType: QuranActivityType = "memorization"): QuranProgressInput {
  return {
    ...createQuranTarget(activityType),
    outcome: "notCompleted",
  };
}

function effectiveCatalog(catalog?: QuranCatalog | null): QuranCatalog {
  return catalog?.surahs?.length ? catalog : FALLBACK_QURAN_CATALOG;
}

export function validateQuranTargets(
  targets: Array<QuranTargetInput | QuranProgressInput>,
  catalog?: QuranCatalog | null,
): string | null {
  const availableCatalog = effectiveCatalog(catalog);
  const seen = new Set<string>();

  if (targets.length > 50) return "الحد الأقصى 50 نشاطاً.";
  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index];
    if ((target.notes?.length ?? 0) > 1000) return `الملاحظة في النشاط ${index + 1} تتجاوز 1000 حرف.`;
    if (target.activityType === "matn") {
      if (!target.matnName?.trim() || target.matnName.trim().length > 200) return `أدخل اسم المتن (حتى 200 حرف) في النشاط ${index + 1}.`;
      if (!Number.isInteger(target.fromVerse) || !Number.isInteger(target.toVerse) || (target.fromVerse ?? 0) < 1 || (target.toVerse ?? 0) < (target.fromVerse ?? 0)) return `نطاق أبيات المتن غير صحيح في النشاط ${index + 1}.`;
    } else if (target.targetType === "surah") {
      if (!target.surahNumber) return `اختر السورة في الهدف رقم ${index + 1}.`;
      const surah = availableCatalog.surahs.find((item) => item.number === target.surahNumber);
      if (!surah) return `السورة في الهدف رقم ${index + 1} غير صحيحة.`;
      const endSurah = availableCatalog.surahs.find(item => item.number === (target.endSurahNumber ?? target.surahNumber));
      if (!endSurah || endSurah.number < surah.number) return `نطاق السور غير صحيح في النشاط ${index + 1}.`;
      if ((target.fromAyah === null) !== (target.toAyah === null)) {
        return `يجب إدخال بداية ونهاية الآيات معاً في الهدف رقم ${index + 1}.`;
      }
      if (target.fromAyah !== null && target.toAyah !== null) {
        if (!Number.isInteger(target.fromAyah) || !Number.isInteger(target.toAyah) || target.fromAyah < 1 || target.toAyah < 1 || (surah.number === endSurah.number && target.toAyah < target.fromAyah)) {
          return `نطاق الآيات غير صحيح في الهدف رقم ${index + 1}.`;
        }
        if (target.fromAyah > surah.ayahCount || target.toAyah > endSurah.ayahCount) {
          return `سورة ${surah.nameArabic} تحتوي على ${surah.ayahCount} آية فقط.`;
        }
      }
    } else if (!target.hizbNumber || target.hizbNumber < 1 || target.hizbNumber > 60) {
      return `اختر حزباً صحيحاً من 1 إلى 60 في الهدف رقم ${index + 1}.`;
    }

    const key = [
      target.activityType,
      target.targetType,
      target.surahNumber ?? "",
      target.fromAyah ?? "",
      target.toAyah ?? "",
      target.hizbNumber ?? "", target.endSurahNumber ?? target.surahNumber ?? "", target.matnName?.trim() ?? "", target.fromVerse ?? "", target.toVerse ?? "",
    ].join("|");
    if (seen.has(key)) return `يوجد هدف مكرر في السطر رقم ${index + 1}.`;
    seen.add(key);
  }

  return null;
}

interface QuranTargetEditorProps<T extends QuranTargetInput | QuranProgressInput> {
  value: T[];
  onChange: (targets: T[]) => void;
  catalog?: QuranCatalog | null;
  defaultActivity?: QuranActivityType;
  defaultMatnName?: string | null;
  withOutcome?: boolean;
  disabled?: boolean;
  compact?: boolean;
  emptyLabel?: string;
}

export function QuranTargetEditor<T extends QuranTargetInput | QuranProgressInput>({
  value,
  onChange,
  catalog,
  defaultActivity = "memorization",
  defaultMatnName = null,
  withOutcome = false,
  disabled = false,
  compact = false,
  emptyLabel = "لم تضف أهدافاً بعد.",
}: QuranTargetEditorProps<T>) {
  const availableCatalog = effectiveCatalog(catalog);

  const update = (index: number, patch: Partial<T>) => {
    onChange(value.map((target, currentIndex) => currentIndex === index
      ? { ...target, ...patch }
      : target));
  };

  const add = () => {
    const target = withOutcome
      ? createQuranProgress(defaultActivity)
      : createQuranTarget(defaultActivity);
    if (target.activityType === "matn") target.matnName = defaultMatnName;
    onChange([...value, target as T]);
  };

  const remove = (index: number) => onChange(value.filter((_, currentIndex) => currentIndex !== index));

  return (
    <div className={`quran-target-editor${compact ? " is-compact" : ""}`}>
      {value.length === 0 && <div className="quran-target-empty">{emptyLabel}</div>}

      {value.map((target, index) => {
        const surah = availableCatalog.surahs.find((item) => item.number === target.surahNumber);
        const endSurah = availableCatalog.surahs.find(item => item.number === (target.endSurahNumber ?? target.surahNumber));
        return (
          <div className="quran-target-row" key={`${index}-${target.activityType}-${target.targetType}`}>
            <div className="quran-target-row-head">
              <strong>النشاط {index + 1}</strong>
              <button
                type="button"
                className="quran-target-remove"
                onClick={() => remove(index)}
                disabled={disabled}
                aria-label={`حذف الهدف ${index + 1}`}
              >
                حذف
              </button>
            </div>

            <div className="quran-target-fields">
              <div className="quran-target-choice-group">
                <label>
                  <span>النشاط</span>
                  <select
                    value={target.activityType}
                    disabled={disabled}
                    onChange={(event) => {
                      const activityType = event.target.value as QuranActivityType;
                      const changesReference = (target.activityType === "matn") !== (activityType === "matn");
                      update(index, (changesReference
                        ? { ...createQuranTarget(activityType), notes: target.notes, matnName: activityType === "matn" ? defaultMatnName : null }
                        : { activityType }) as unknown as Partial<T>);
                    }}
                  >
                    {Object.entries(ACTIVITY_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>

                {target.activityType !== "matn" && <label>
                  <span>نوع الهدف</span>
                  <select
                    value={target.targetType}
                    disabled={disabled}
                    onChange={(event) => {
                      const targetType = event.target.value as "surah" | "hizb";
                      update(index, {
                        targetType,
                        endSurahNumber: null,
                        surahNumber: null,
                        fromAyah: null,
                        toAyah: null,
                        hizbNumber: null,
                      } as unknown as Partial<T>);
                    }}
                  >
                    <option value="surah">سورة أو آيات</option>
                    <option value="hizb">حزب</option>
                  </select>
                </label>}
              </div>

              {target.activityType === "matn" ? (
                <div className="quran-target-reference-panel">
                 <div className="quran-endpoints">
                  <label className="quran-target-surah"><span>اسم المتن</span>
                    <input value={target.matnName ?? ""} maxLength={200} disabled={disabled}
                      onChange={event => update(index, { matnName: event.target.value } as Partial<T>)} />
                  </label>
                  </div>
                  <div className="quran-endpoints">
                    <label><span>من البيت</span><input type="number" min={1} step={1} value={target.fromVerse ?? ""} disabled={disabled}
                      onChange={event => update(index, { fromVerse: event.target.value ? Number(event.target.value) : null } as Partial<T>)} /></label>
                    <label><span>إلى البيت</span><input type="number" min={target.fromVerse ?? 1} step={1} value={target.toVerse ?? ""} disabled={disabled}
                      onChange={event => update(index, { toVerse: event.target.value ? Number(event.target.value) : null } as Partial<T>)} /></label>
                  </div>
                </div>
              ) : target.targetType === "surah" ? (
                <div className="quran-target-reference-panel">
                  <div className="quran-endpoint">
                    <label><span>من سورة</span><select value={target.surahNumber ?? ""} disabled={disabled}
                      onChange={event => {
                        const number = event.target.value ? Number(event.target.value) : null;
                        const followsStart = !target.endSurahNumber || target.endSurahNumber === target.surahNumber;
                        update(index, { surahNumber: number, endSurahNumber: followsStart ? number : target.endSurahNumber,
                          fromAyah: null, toAyah: null } as Partial<T>);
                      }}>
                      <option value="">اختر سورة البداية</option>
                      {availableCatalog.surahs.map(item => <option key={item.number} value={item.number}>{item.number}. {item.nameArabic}</option>)}
                    </select></label>
                    <label><span>من الآية</span><input type="number" min={1} max={surah?.ayahCount} step={1} value={target.fromAyah ?? ""}
                      disabled={disabled || !surah} placeholder="1"
                      onChange={event => update(index, { fromAyah: event.target.value ? Number(event.target.value) : null } as Partial<T>)} /></label>
                  </div>
                  <div className="quran-endpoint">
                    <label><span>إلى سورة</span><select value={target.endSurahNumber ?? target.surahNumber ?? ""} disabled={disabled || !surah}
                      onChange={event => update(index, { endSurahNumber: Number(event.target.value), toAyah: null } as Partial<T>)}>
                      <option value="" disabled>اختر سورة النهاية</option>
                      {availableCatalog.surahs.map(item => <option key={item.number} value={item.number} disabled={!!surah && item.number < surah.number}>{item.number}. {item.nameArabic}</option>)}
                    </select></label>
                    <label><span>إلى الآية</span><input type="number" min={surah?.number === endSurah?.number ? target.fromAyah ?? 1 : 1}
                      max={endSurah?.ayahCount} step={1} value={target.toAyah ?? ""} disabled={disabled || !endSurah} placeholder={String(endSurah?.ayahCount ?? "")}
                      onChange={event => update(index, { toAyah: event.target.value ? Number(event.target.value) : null } as Partial<T>)} /></label>
                  </div>
                  <small>اترك رقمي الآيتين فارغين لتسجيل السور المحددة كاملة.</small>
                </div>
              ) : (
                <div className="quran-target-reference-panel is-hizb"><label><span>الحزب</span>
                  <select value={target.hizbNumber ?? ""} disabled={disabled}
                    onChange={event => update(index, { hizbNumber: event.target.value ? Number(event.target.value) : null } as Partial<T>)}>
                    <option value="">اختر الحزب</option>
                    {availableCatalog.hizbs.map(item => <option key={item.number} value={item.number}>الحزب {item.number}</option>)}
                  </select></label></div>
              )}

              <div className="quran-target-result-notes">
                {withOutcome && (
                  <label className="quran-target-outcome">
                    <span>النتيجة</span>
                    <select
                      value={(target as QuranProgressInput).outcome}
                      disabled={disabled}
                      onChange={(event) => update(index, { outcome: event.target.value as QuranProgressOutcome } as unknown as Partial<T>)}
                    >
                      {Object.entries(OUTCOME_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                  </label>
                )}

                <label className="quran-target-notes">
                  <span>ملاحظة</span>
                  <input
                    value={target.notes || ""}
                    disabled={disabled}
                    placeholder="ملاحظة اختيارية"
                    maxLength={1000}
                    onChange={(event) => update(index, { notes: event.target.value || null } as unknown as Partial<T>)}
                  />
                </label>
              </div>
            </div>
          </div>
        );
      })}

      <button type="button" className="btn btn-o quran-target-add" onClick={add} disabled={disabled || value.length >= 50}>
        + إضافة نشاط
      </button>
    </div>
  );
}