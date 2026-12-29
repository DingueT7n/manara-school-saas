from school.models import Reference

SESSION_SUBJECTS = [
    ("hifz", "تحفيظ القرآن", "📖", "quran-memorization"),
    ("rev", "مراجعة القرآن", "🔄", "quran-revision"),
    ("tila", "أحكام التلاوة", "🎵", "general"),
    ("sira", "السيرة النبوية", "🌙", "general"),
    ("fiqh", "فقه وعقيدة", "📐", "general"),
    ("mtn", "متون علمية", "📜", "matn"),
    ("other", "أخرى", "📝", "general"),
]


def seed_references():
    for index, (code, name, icon, kind) in enumerate(SESSION_SUBJECTS):
        Reference.objects.get_or_create(
            family="session",
            code=code,
            defaults={
                "name": name,
                "details": {"icon": icon, "kind": kind, "sortOrder": index * 10},
            },
        )
    for family, names in (
        ("quran", ["براعم", "كبار"]),
        ("school", ["ابتدائي", "متوسط", "ثانوي", "جامعي"]),
        (
            "subject",
            [
                "اللغة العربية",
                "الرياضيات",
                "العلوم",
                "الفيزياء",
                "اللغة الإنجليزية",
                "اللغة الفرنسية",
                "التاريخ والجغرافيا",
                "التربية الإسلامية",
            ],
        ),
    ):
        for index, name in enumerate(names):
            Reference.objects.get_or_create(
                family=family,
                code=f"{family}-{index + 1}",
                defaults={
                    "name": name,
                    "details": {"sortOrder": index * 10, "isDefault": index == 0},
                },
            )
