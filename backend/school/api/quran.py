from uuid import uuid4
from rest_framework.exceptions import ValidationError
from .catalog import SURAHS
from .common import array, integer, optional, text


def choice(value, choices):
    key = str(value).strip().lower()
    for name, aliases in choices.items():
        if key in aliases.split("|"):
            return name
    raise ValidationError("Invalid Quran activity, target or outcome.")


def targets(value, matn=None, progress=False):
    items = array(value)
    if len(items) > 50:
        raise ValidationError("At most 50 entries are permitted.")
    result = []
    for i, raw in enumerate(items):
        row = {
            k: raw.get(k)
            for k in (
                "surahNumber",
                "endSurahNumber",
                "fromAyah",
                "toAyah",
                "hizbNumber",
                "matnName",
                "fromVerse",
                "toVerse",
            )
        }
        act = choice(
            raw.get("activityType"),
            {
                "memorization": "memorization|hifz|tahfiz|حفظ|تحفيظ",
                "revision": "revision|review|murajaa|مراجعة|المراجعة",
                "matn": "matn|mtn|متون",
            },
        )
        kind = (
            "surah"
            if act == "matn"
            else choice(
                raw.get("targetType"), {"surah": "surah|sura|سورة", "hizb": "hizb|حزب"}
            )
        )
        qfields = ("surahNumber", "endSurahNumber", "fromAyah", "toAyah")
        start = None
        if act == "matn":
            if any(row[k] is not None for k in (*qfields, "hizbNumber")):
                raise ValidationError("Matn cannot contain Quran coordinates.")
            row["matnName"] = text(row["matnName"] or matn)
            for k in ("fromVerse", "toVerse"):
                row[k] = integer(row[k], 1, 2147483647)
            if row["fromVerse"] > row["toVerse"]:
                raise ValidationError("Invalid verse range.")
            label = f"{row['matnName']} {row['fromVerse']}–{row['toVerse']}"
        else:
            if any(row[k] is not None for k in ("matnName", "fromVerse", "toVerse")):
                raise ValidationError("Quran target cannot contain Matn fields.")
            if kind == "hizb":
                if any(row[k] is not None for k in qfields):
                    raise ValidationError("Hizb cannot contain Surah coordinates.")
                row["hizbNumber"] = integer(row["hizbNumber"], 1, 60)
                label = f"Hizb {row['hizbNumber']}"
            else:
                if row["hizbNumber"] is not None:
                    raise ValidationError("Invalid Surah coordinates.")
                n = row["surahNumber"] = integer(row["surahNumber"], 1, 114)
                end = (
                    n
                    if row["endSurahNumber"] is None
                    else integer(row["endSurahNumber"], n, 114)
                )
                start = SURAHS[n - 1]
                label = start["nameArabic"]
                if row["fromAyah"] is not None or row["toAyah"] is not None:
                    row["fromAyah"] = integer(row["fromAyah"], 1, start["ayahCount"])
                    row["toAyah"] = integer(
                        row["toAyah"],
                        row["fromAyah"] if n == end else 1,
                        SURAHS[end - 1]["ayahCount"],
                    )
                    label = f"{label} {row['fromAyah']} – {SURAHS[end - 1]['nameArabic']} {row['toAyah']}"
                elif end != n:
                    label += " – " + SURAHS[end - 1]["nameArabic"]
        row.update(
            id=str(uuid4()),
            sortOrder=i,
            activityType=act,
            targetType=kind,
            notes=optional(raw.get("notes"), 1000),
            displayReference=label,
            surahNameArabic=start["nameArabic"] if start else None,
            surahNameEnglish=start["nameEnglish"] if start else None,
        )
        if progress:
            row["outcome"] = choice(
                raw.get("outcome"),
                {
                    "completed": "completed|complete|memorized|done|تم|مكتمل|حفظ",
                    "partial": "partial|partiallycompleted|partially-completed|جزئي|جزئيا",
                    "notCompleted": "notcompleted|not-completed|notmemorized|failed|لم يحفظ|غير مكتمل",
                },
            )
        result.append(row)
    return result
