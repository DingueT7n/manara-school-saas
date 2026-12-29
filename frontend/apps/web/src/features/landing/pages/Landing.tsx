import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import mobileAssets from "virtual:mobile-assets";
import { MobileAppShowcase } from "../components/MobileAppShowcase";
import { StudentCard } from "../../students/components/StudentCard";
import { useAuth } from "../../../shared/session/useAuth";
import type { StudentCardBranding, StudentCardItem } from "../../../shared/contracts/index";
import { getPreferredApiLanguage } from "../../../shared/i18n/language";
import "../../../assets/landing.css";

type RegistrationRequest = {
  schoolName: string;
  managerName: string;
  email: string;
  phone: string;
  city: string;
  estimatedStudents: string;
  message: string;
  website: string;
  acceptedPrivacy: boolean;
};

type DeveloperProfile = {
  id: string;
  name: string;
  role: string;
  bio: string;
  image: string;
  skills: string[];
  location: string | null;
  email: string | null;
  links: {
    github: string | null;
    linkedin: string | null;
    website: string | null;
  };
  active: boolean;
  order: number;
};

type DeveloperContent = {
  version: number;
  updatedAt: string;
  developers: DeveloperProfile[];
};

type SubmitState = "idle" | "submitting" | "success" | "error";

const LANDING_LOGO_FALLBACK = "/quran-school-mark.svg";

const DEMO_CARD_BRANDING: StudentCardBranding = {
  tenantName: "مدرسة الإتقان القرآنية",
  tenantLogoUrl: null,
};

const DEMO_CARD_STUDENT: StudentCardItem = {
  id: "019f7fb0-707d-7a67-a0c3-c9651761fff4",
  code: "ST-2026-0142",
  firstName: "عبد الرحمن",
  lastName: "بن يوسف",
  fullName: "عبد الرحمن بن يوسف",
  dateOfBirth: "2013-04-18",
  sex: "ذكر",
  quranLevel: "المستوى المتوسط",
  schoolLevel: "السنة الثانية متوسط",
  groupId: null,
  groupName: "فوج الفجر",
  profileImageUrl: "/demo/student-profile.svg",
  guardianName: "محمد بن يوسف",
  guardianPhone: "0550 00 00 00",
};

const EMPTY_REQUEST: RegistrationRequest = {
  schoolName: "",
  managerName: "",
  email: "",
  phone: "",
  city: "",
  estimatedStudents: "",
  message: "",
  website: "",
  acceptedPrivacy: false,
};

const FEATURES = [
  {
    icon: "👥",
    title: "إدارة الطلاب والأفواج",
    description: "ملفات منظمة للطلاب والمعلمين، توزيع الأفواج، وربط كل مستخدم بالمؤسسة المناسبة.",
  },
  {
    icon: "📖",
    title: "متابعة الحفظ والمراجعة",
    description: "تخطيط عدة سور أو أحزاب للحفظ والمراجعة في الحصة نفسها، وتسجيل نتيجة كل طالب بوضوح.",
  },
  {
    icon: "✅",
    title: "الحضور والحصص",
    description: "جداول أسبوعية، حصص صباحية ومسائية، وتسجيل الحضور والغياب في مكان واحد.",
  },
  {
    icon: "📝",
    title: "الاختبارات والنتائج",
    description: "إنشاء التقييمات، إدخال العلامات، حساب المعدلات، وعرض ترتيب الطلاب.",
  },
  {
    icon: "💳",
    title: "المتابعة الإدارية",
    description: "إدارة الرسوم، المتابعة التربوية والعقوبات، الإعدادات، الأعضاء وسجل العمليات الإدارية.",
  },
  {
    icon: "🛡️",
    title: "عزل وأمان المؤسسات",
    description: "تحمي بيانات كل مدرسة وتمنح كل مستخدم الصلاحيات المناسبة لمسؤولياته.",
  },
];

const STEPS = [
  ["01", "أرسل طلب التسجيل", "أدخل بيانات المدرسة ووسيلة التواصل المناسبة."],
  ["02", "نراجع الطلب", "نتواصل معكم لفهم الاحتياجات والتأكد من جاهزية الإعداد."],
  ["03", "نجهز المؤسسة", "يُنشأ فضاء مستقل للمؤسسة مع حساب الإدارة الأول."],
  ["04", "ابدأ الاستخدام", "تُضاف الفرق التعليمية والطلاب وتبدأ المتابعة اليومية."],
] as const;

function normalizePhoneLink(value: string): string {
  return value.replace(/[^+\d]/g, "");
}

function whatsappLink(value: string): string {
  if (/^https?:\/\//i.test(value)) return value;
  return `https://wa.me/${value.replace(/\D/g, "")}`;
}

function resolveRequestEndpoint(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("/")) return trimmed;

  const apiRoot = (import.meta.env.VITE_API_ROOT || "/api").replace(/\/$/, "");
  return `${apiRoot}/${trimmed.replace(/^\//, "")}`;
}

export default function Landing() {
  const { isAuthenticated } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [form, setForm] = useState<RegistrationRequest>(EMPTY_REQUEST);
  const [submitState, setSubmitState] = useState<SubmitState>("idle");
  const [submitMessage, setSubmitMessage] = useState("");
  const [developers, setDevelopers] = useState<DeveloperProfile[]>([]);

  const organizationName = import.meta.env.VITE_PUBLIC_ORGANIZATION_NAME?.trim()
    || "منارة القرآن";
  const contactEmail = import.meta.env.VITE_PUBLIC_CONTACT_EMAIL?.trim() || "";
  const contactPhone = import.meta.env.VITE_PUBLIC_CONTACT_PHONE?.trim() || "";
  const contactAddress = import.meta.env.VITE_PUBLIC_CONTACT_ADDRESS?.trim() || "";
  const whatsapp = import.meta.env.VITE_PUBLIC_WHATSAPP?.trim() || "";
  const hasContact = Boolean(contactEmail || contactPhone || contactAddress || whatsapp);
  const donationUrl = import.meta.env.VITE_DONATION_URL?.trim() || "";
  const requestEndpoint = useMemo(
    () => resolveRequestEndpoint(import.meta.env.VITE_REGISTRATION_REQUEST_ENDPOINT || ""),
    [],
  );

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${organizationName} | إدارة المدارس القرآنية`;

    return () => {
      document.title = previousTitle;
    };
  }, [organizationName]);

  useEffect(() => {
    let active = true;

    void fetch("/content/developers.json", { cache: "no-cache" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Developer content failed with ${response.status}`);
        return response.json() as Promise<DeveloperContent>;
      })
      .then((content) => {
        if (!active) return;
        setDevelopers(
          (content.developers || [])
            .filter((developer) => developer.active)
            .sort((left, right) => left.order - right.order),
        );
      })
      .catch(() => {
        if (active) setDevelopers([]);
      });

    return () => { active = false; };
  }, []);

  const closeMenu = () => setMobileMenuOpen(false);

  const updateField = <K extends keyof RegistrationRequest>(
    field: K,
    value: RegistrationRequest[K],
  ) => {
    setForm((previous) => ({ ...previous, [field]: value }));
    if (submitState !== "idle") {
      setSubmitState("idle");
      setSubmitMessage("");
    }
  };

  const openEmailRequest = () => {
    const subject = encodeURIComponent(`طلب تسجيل مؤسسة: ${form.schoolName}`);
    const body = encodeURIComponent([
      `اسم المؤسسة: ${form.schoolName}`,
      `اسم المسؤول: ${form.managerName}`,
      `البريد الإلكتروني: ${form.email}`,
      `رقم الهاتف: ${form.phone}`,
      `المدينة/الولاية: ${form.city || "غير محدد"}`,
      `عدد الطلاب التقريبي: ${form.estimatedStudents || "غير محدد"}`,
      "",
      "تفاصيل إضافية:",
      form.message || "لا توجد تفاصيل إضافية.",
    ].join("\n"));

    window.location.href = `mailto:${contactEmail}?subject=${subject}&body=${body}`;
  };

  const submitRegistrationRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitState === "submitting") return;

    if (form.website) {
      setSubmitState("success");
      setSubmitMessage("تم استلام طلبكم بنجاح.");
      return;
    }

    if (!form.schoolName.trim() || !form.managerName.trim() || !form.email.trim() || !form.phone.trim()) {
      setSubmitState("error");
      setSubmitMessage("يرجى إدخال اسم المؤسسة، اسم المسؤول، البريد الإلكتروني ورقم الهاتف.");
      return;
    }

    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) {
      setSubmitState("error");
      setSubmitMessage("يرجى إدخال بريد إلكتروني صحيح.");
      return;
    }

    if (!form.acceptedPrivacy) {
      setSubmitState("error");
      setSubmitMessage("يجب الموافقة على استخدام بيانات التواصل لمعالجة الطلب.");
      return;
    }

    setSubmitState("submitting");
    setSubmitMessage("");

    const payload = {
      schoolName: form.schoolName.trim(),
      managerName: form.managerName.trim(),
      email: form.email.trim().toLowerCase(),
      phone: form.phone.trim(),
      city: form.city.trim() || null,
      estimatedStudents: form.estimatedStudents
        ? Number(form.estimatedStudents)
        : null,
      message: form.message.trim() || null,
      acceptedPrivacy: form.acceptedPrivacy,
      source: "public-landing-page",
      preferredLanguage: getPreferredApiLanguage(),
    };

    try {
      if (requestEndpoint) {
        const response = await fetch(requestEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Accept-Language": getPreferredApiLanguage(),
          },
          body: JSON.stringify(payload),
        });

        const responseBody = await response.json().catch(() => null) as {
          detail?: string;
          reference?: string;
        } | null;

        if (!response.ok) {
          throw new Error(responseBody?.detail || `تعذر إرسال الطلب (${response.status}).`);
        }

        setSubmitState("success");
        setSubmitMessage(responseBody?.reference
          ? `تم إرسال الطلب بنجاح. رقم المرجع: ${responseBody.reference}`
          : "تم إرسال طلب التسجيل. سنتواصل معكم بعد مراجعته بإذن الله.");
        setForm(EMPTY_REQUEST);
        return;
      }

      if (contactEmail) {
        openEmailRequest();
        setSubmitState("success");
        setSubmitMessage("تم تجهيز طلبكم في برنامج البريد. أرسل الرسالة لإتمام الطلب.");
        return;
      }

      setSubmitState("error");
      setSubmitMessage("لم تُضبط بعد جهة استقبال طلبات التسجيل. يرجى التواصل معنا من قسم الاتصال.");
    } catch (requestError) {
      setSubmitState("error");
      setSubmitMessage(requestError instanceof Error
        ? requestError.message
        : "تعذر إرسال الطلب حالياً. يرجى المحاولة لاحقاً أو التواصل معنا مباشرة.");
    }
  };

  return (
    <div className="landing-page" dir="rtl">
      <header className="landing-header">
        <div className="landing-container landing-nav">
          <a className="landing-brand" href="#home" onClick={closeMenu}>
            <img
              src="/quran-school-mark.svg"
              alt="شعار المنصة"
              onError={(event) => { event.currentTarget.src = LANDING_LOGO_FALLBACK; }}
            />
            <span>
              <strong>{organizationName}</strong>
              <small>إدارة المدارس القرآنية</small>
            </span>
          </a>

          <button
            type="button"
            className="landing-menu-button"
            aria-label="فتح قائمة التنقل"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((current) => !current)}
          >
            <span />
            <span />
            <span />
          </button>

          <nav className={`landing-links ${mobileMenuOpen ? "is-open" : ""}`} aria-label="التنقل الرئيسي">
            <a href="#about" onClick={closeMenu}>عن المشروع</a>
            <a href="#features" onClick={closeMenu}>المزايا</a>
            <a href="#student-card" onClick={closeMenu}>بطاقة الطالب</a>
            <a href="#developers" onClick={closeMenu}>فريق التطوير</a>
            <a href="#volunteer" onClick={closeMenu}>العمل التطوعي</a>
            <a href="#dedication" onClick={closeMenu}>إهداء ورحمة</a>
            {requestEndpoint || contactEmail
              ? <a href="#registration" onClick={closeMenu}>طلب التسجيل</a>
              : <Link to="/demo" onClick={closeMenu}>عرض تجريبي</Link>}
            {mobileAssets.apk && <a href="#mobile-app" onClick={closeMenu}>تطبيق الهاتف</a>}
            {hasContact && <a href="#contact" onClick={closeMenu}>تواصل معنا</a>}
            <Link className="landing-mobile-login-link" to={isAuthenticated ? "/dashboard" : "/login"} onClick={closeMenu}>
              {isAuthenticated ? "لوحة التحكم" : "تسجيل الدخول"}
            </Link>
          </nav>

          <Link className="landing-login-link" to={isAuthenticated ? "/dashboard" : "/login"}>
            {isAuthenticated ? "لوحة التحكم" : "تسجيل الدخول"}
          </Link>
        </div>
      </header>

      <main>
        <section id="home" className="landing-hero">
          <div className="landing-hero-pattern" aria-hidden="true" />
          <div className="landing-container landing-hero-grid">
            <div className="landing-hero-copy">
              <div className="landing-kicker"><span>✦</span> خدمة رقمية في خدمة كتاب الله</div>
              <h1>إدارة المدرسة القرآنية<br /><em>بوضوح، أمان وسهولة</em></h1>
              <p>
                منصة عربية تساعد المدارس والجمعيات القرآنية على تنظيم الطلاب والمعلمين،
                متابعة الحفظ والحضور، إدارة الحصص والتقييمات، وحماية بيانات المدرسة في مساحة خاصة بها.
              </p>
              <div className="landing-hero-actions">
                <Link className="landing-primary-action" to="/demo">جرّب لوحة المدرسة</Link>
                <a className="landing-secondary-action" href="#features">اكتشف المزايا</a>
              </div>
              <div className="landing-trust-row">
                <span>✓ واجهة عربية</span>
                <span>✓ خصوصية بيانات المدرسة</span>
                <span>✓ صلاحيات وأدوار</span>
              </div>
            </div>

            <Link to="/demo" className="landing-hero-visual">
              <img src="/demo/overview.png" width="1240" height="1116" alt="فتح لوحة المدرسة ببيانات تجريبية" />
            </Link>
          </div>
        </section>

        <section id="about" className="landing-section landing-about">
          <div className="landing-container landing-about-grid">
            <div className="landing-section-heading">
              <span>عن المنصة</span>
              <h2>تقنية عملية تخدم الإدارة والتعليم القرآني</h2>
              <p>
                صُممت المنصة لتجمع الأعمال اليومية المتفرقة في نظام واحد، مع المحافظة على بساطة الاستخدام
                واحترام خصوصية بيانات المدارس والطلاب.
              </p>
            </div>
            <div className="landing-about-cards">
              <article><strong>01</strong><h3>تنظيم أفضل</h3><p>تقليل السجلات الورقية وتوحيد المعلومات في مكان واضح.</p></article>
              <article><strong>02</strong><h3>متابعة أدق</h3><p>معرفة تقدم الطالب في الحفظ والحضور والاختبارات.</p></article>
              <article><strong>03</strong><h3>قرار أسرع</h3><p>إحصاءات عملية تساعد الإدارة والمعلمين في المتابعة.</p></article>
            </div>
          </div>
        </section>

        <section id="features" className="landing-section landing-features-section">
          <div className="landing-container">
            <div className="landing-section-heading landing-centered-heading">
              <span>مزايا النظام</span>
              <h2>كل ما تحتاجه المدرسة في مساحة واحدة</h2>
              <p>وظائف مترابطة تساعد الإدارة والمعلم على أداء العمل اليومي دون تعقيد.</p>
            </div>
            <div className="landing-feature-grid">
              {FEATURES.map((feature) => (
                <article className="landing-feature-card" key={feature.title}>
                  <div className="landing-feature-icon">{feature.icon}</div>
                  <h3>{feature.title}</h3>
                  <p>{feature.description}</p>
                  <span className="landing-feature-line" />
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="student-card" className="landing-section landing-student-card-section">
          <div className="landing-container landing-student-card-grid">
            <div className="landing-section-heading">
              <span>بطاقة الطالب</span>
              <h2>هوية مدرسية واضحة وجاهزة للطباعة</h2>
              <p>
                تُنشأ بطاقة واضحة لكل طالب تحمل اسمه، مستواه القرآني والدراسي، فوجه، رقم هاتف الولي
                ورمز QR يساعد الإدارة على الوصول السريع إلى ملفه.
              </p>
              <ul className="landing-student-card-benefits">
                <li>صورة الطالب اختيارية حسب إعدادات كل مؤسسة.</li>
                <li>بيانات الطالب والمدرسة في تصميم موحد.</li>
                <li>رمز QR خاص بكل طالب.</li>
                <li>جاهزة للعرض والطباعة من داخل النظام.</li>
              </ul>
            </div>
            <div className="landing-student-card-preview" aria-label="مثال كامل لبطاقة الطالب">
              <StudentCard branding={DEMO_CARD_BRANDING} student={DEMO_CARD_STUDENT} showProfileImage />
              <small>مثال توضيحي — تستخدم البطاقة الحقيقية بيانات المدرسة والطالب المسجلة.</small>
            </div>
          </div>
        </section>

        <section className="landing-section landing-process-section">
          <div className="landing-container">
            <div className="landing-section-heading landing-centered-heading">
              <span>طريقة الانضمام</span>
              <h2>من الطلب إلى بدء الاستخدام</h2>
            </div>
            <div className="landing-process-grid">
              {STEPS.map(([number, title, description]) => (
                <article key={number}>
                  <strong>{number}</strong>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="developers" className="landing-section landing-developers-section">
          <div className="landing-container">
            <div className="landing-section-heading landing-centered-heading">
              <span>فريق التطوير</span>
              <h2>أشخاص ومساهمون وراء منارة القرآن</h2>
              <p>فريق يساهم بخبرته ووقته في تطوير المنصة وتحسينها لخدمة المدارس القرآنية.</p>
            </div>
            <div className="landing-developers-grid">
              {developers.length ? developers.map((developer) => (
                <article className="landing-developer-card" key={developer.id}>
                  <img
                    src={developer.image}
                    alt={`صورة ${developer.name}`}
                    onError={(event) => { event.currentTarget.src = "/images/developers/core-team.svg"; }}
                  />
                  <div className="landing-developer-copy">
                    <h3>{developer.name}</h3>
                    <strong>{developer.role}</strong>
                    <p>{developer.bio}</p>
                    <div className="landing-developer-skills">
                      {developer.skills.map((skill) => <span key={skill}>{skill}</span>)}
                    </div>
                    <div className="landing-developer-meta">
                      {developer.location && <span>📍 {developer.location}</span>}
                      {developer.email && <a href={`mailto:${developer.email}`}>✉️ البريد</a>}
                      {developer.links.github && <a href={developer.links.github} target="_blank" rel="noreferrer">GitHub</a>}
                      {developer.links.linkedin && <a href={developer.links.linkedin} target="_blank" rel="noreferrer">LinkedIn</a>}
                      {developer.links.website && <a href={developer.links.website} target="_blank" rel="noreferrer">الموقع</a>}
                    </div>
                  </div>
                </article>
              )) : (
                <div className="landing-developers-empty">
                  سيتم عرض معلومات فريق التطوير قريباً.
                </div>
              )}
            </div>
          </div>
        </section>

        <section id="volunteer" className="landing-section landing-volunteer-section">
          <div className="landing-container landing-volunteer-grid">
            <div className="landing-volunteer-mark" aria-hidden="true">♥</div>
            <div className="landing-volunteer-copy">
              <span className="landing-light-kicker">عمل تطوعي لوجه الله</span>
              <h2>هذا المشروع غير ربحي، ولا نأخذ منه منفعة شخصية</h2>
              <p>
                تم تطوير هذا النظام كمبادرة تطوعية لخدمة المدارس القرآنية وتسهيل عمل القائمين عليها.
                لا تُوزع أي أرباح على فريق العمل، ولا يرتبط قبول التسجيل أو استخدام النظام بتقديم تبرع.
              </p>
              <ul>
                <li>التبرع اختياري بالكامل.</li>
                <li>تُستخدم المساهمات في الاستضافة، النسخ الاحتياطي، الحماية والصيانة.</li>
                <li>الهدف هو ضمان استمرارية الخدمة وتطويرها لخدمة عدد أكبر من المؤسسات.</li>
              </ul>
            </div>
            <div className="landing-donation-card">
              <span>🤲</span>
              <h3>ساهم في استمرارية المشروع</h3>
              <p>يمكنكم دعم تكاليف الخوادم والتطوير أو المساهمة بالخبرة والاقتراحات.</p>
              {donationUrl ? (
                <a href={donationUrl} target="_blank" rel="noreferrer">المساهمة في المشروع</a>
              ) : (
                hasContact && <a href="#contact">تواصل معنا للمساهمة</a>
              )}
              <small>المساهمة لا تمنح أي أولوية أو امتياز داخل النظام.</small>
            </div>
          </div>
        </section>

        <section id="dedication" className="landing-section landing-dedication-section" aria-labelledby="dedication-title">
          <div className="landing-container">
            <div className="landing-dedication-card">
              <div className="landing-dedication-symbol" aria-hidden="true">🌸</div>
              <div className="landing-dedication-copy">
                <span>إهداء ورحمة</span>
                <h2 id="dedication-title">هدية واصلة ورحمة نازلة</h2>
                <p>بالروح والريحان على أرواحهم الطاهرة النقية المطمئنة</p>
                <ol>
                  <li><strong>الجد</strong><span>الطاهر بن جلول قربوز</span></li>
                  <li><strong>الجدة</strong><span>خيرة بنت أحمد قربوز</span></li>
                  <li><strong>الجد</strong><span>موسى بن عبد القادر قربوز</span></li>
                  <li><strong>الجدة</strong><span>ربحة بنت بحوص بن خليفة</span></li>
                </ol>
                <div className="landing-dedication-prayer">اللهم اجعل هذا العمل صدقة جارية ونوراً ورحمة في قبورهم، وارفع درجاتهم في عليين.</div>
              </div>
            </div>
          </div>
        </section>

        {requestEndpoint || contactEmail ? (
        <section id="registration" className="landing-section landing-registration-section">
          <div className="landing-container landing-registration-grid">
            <div className="landing-registration-copy">
              <span>طلب التسجيل</span>
              <h2>عرّفنا بمؤسستك</h2>
              <p>
                أرسل البيانات الأساسية فقط. سنراجع الطلب ونتواصل مع المسؤول قبل إنشاء المؤسسة والحساب الإداري.
              </p>
              <div className="landing-privacy-note">
                <strong>خصوصيتكم مهمة</strong>
                <p>لا تطلب هذه الاستمارة كلمة مرور، وثائق هوية أو بيانات طلاب.</p>
              </div>
            </div>

            <form className="landing-request-form" onSubmit={submitRegistrationRequest} noValidate>
              <div className="landing-form-grid">
                <label>
                  <span>اسم المؤسسة أو المدرسة *</span>
                  <input
                    value={form.schoolName}
                    onChange={(event) => updateField("schoolName", event.target.value)}
                    placeholder="مثال: مدرسة النور القرآنية"
                    disabled={submitState === "submitting"}
                  />
                </label>
                <label>
                  <span>اسم المسؤول *</span>
                  <input
                    value={form.managerName}
                    onChange={(event) => updateField("managerName", event.target.value)}
                    placeholder="الاسم واللقب"
                    disabled={submitState === "submitting"}
                  />
                </label>
                <label>
                  <span>البريد الإلكتروني *</span>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(event) => updateField("email", event.target.value)}
                    placeholder="name@example.com"
                    autoComplete="email"
                    disabled={submitState === "submitting"}
                  />
                </label>
                <label>
                  <span>رقم الهاتف *</span>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(event) => updateField("phone", event.target.value)}
                    placeholder="رقم الهاتف أو واتساب"
                    autoComplete="tel"
                    disabled={submitState === "submitting"}
                  />
                </label>
                <label>
                  <span>المدينة / الولاية</span>
                  <input
                    value={form.city}
                    onChange={(event) => updateField("city", event.target.value)}
                    placeholder="الموقع التقريبي للمؤسسة"
                    disabled={submitState === "submitting"}
                  />
                </label>
                <label>
                  <span>عدد الطلاب التقريبي</span>
                  <input
                    type="number"
                    min="0"
                    max="100000"
                    value={form.estimatedStudents}
                    onChange={(event) => updateField("estimatedStudents", event.target.value)}
                    placeholder="مثال: 120"
                    disabled={submitState === "submitting"}
                  />
                </label>
                <label className="landing-form-full">
                  <span>ملاحظات أو احتياجات خاصة</span>
                  <textarea
                    value={form.message}
                    onChange={(event) => updateField("message", event.target.value)}
                    placeholder="أخبرنا باختصار عن المؤسسة وما الذي تحتاجونه من النظام..."
                    disabled={submitState === "submitting"}
                  />
                </label>
                <label className="landing-honeypot" aria-hidden="true">
                  <span>الموقع الإلكتروني</span>
                  <input
                    tabIndex={-1}
                    autoComplete="off"
                    value={form.website}
                    onChange={(event) => updateField("website", event.target.value)}
                  />
                </label>
              </div>

              <label className="landing-consent">
                <input
                  type="checkbox"
                  checked={form.acceptedPrivacy}
                  onChange={(event) => updateField("acceptedPrivacy", event.target.checked)}
                  disabled={submitState === "submitting"}
                />
                <span>أوافق على استخدام بيانات التواصل للرد على طلب التسجيل فقط.</span>
              </label>

              {submitMessage && (
                <div className={`landing-form-message is-${submitState}`} role="status">
                  {submitMessage}
                </div>
              )}

              <button type="submit" disabled={submitState === "submitting"}>
                {submitState === "submitting" ? "جارٍ إرسال الطلب..." : "إرسال طلب التسجيل"}
              </button>
              <small className="landing-form-footnote">
                إرسال الطلب لا ينشئ حساباً فورياً، وسيتم التواصل معكم قبل التفعيل.
              </small>
            </form>
          </div>
        </section>) : (
          <section id="registration" className="landing-section">
            <div className="landing-container">
              <h2>استكشف لوحة المدرسة</h2>
              <p>تصفّح بيانات تجريبية دون إنشاء حساب.</p>
              <Link className="landing-primary-action" to="/demo">فتح العرض التجريبي</Link>
            </div>
          </section>
        )}


        {mobileAssets.apk && (
        <section id="mobile-app" className="landing-section landing-mobile-app-section">
          <div className="landing-container">
            <div className="landing-mobile-app-intro">
              <div className="landing-mobile-app-copy">
                <span>تطبيق منارة القرآن</span>
                <h2>منصة المدرسة في متناول اليد</h2>
              </div>
              <p>
                يتيح تطبيق Android لإدارة المدرسة والفريق التربوي والمستخدمين المخوّلين الوصول
                السريع إلى الحضور، بيانات الطلاب، نتائج القرآن، الجداول والحصص من الهاتف.
              </p>
            </div>

            {!!mobileAssets.images.length && <MobileAppShowcase images={mobileAssets.images} />}

            <div className="landing-mobile-download">
              <div>
                <span>نسخة Android</span>
                <strong>ثبّت منارة القرآن على جهازك</strong>
                <p>حمّل ملف APK مباشرة واستخدم حسابك وفق الصلاحيات الممنوحة لك داخل المؤسسة.</p>
              </div>
                <a href={mobileAssets.apk} download="manaratquran.apk">
                  تحميل manaratquran
                  <small>ملف APK لنظام Android</small>
                </a>

            </div>
          </div>
        </section>)}

        {hasContact && (
        <section id="contact" className="landing-section landing-contact-section">
          <div className="landing-container">
            <div className="landing-section-heading landing-centered-heading">
              <span>تواصل معنا</span>
              <h2>نسعد بأسئلتكم واقتراحاتكم</h2>
              <p>للاستفسار عن التسجيل، الدعم أو المساهمة التطوعية، استخدموا إحدى وسائل التواصل المتاحة.</p>
            </div>
            <div className="landing-contact-grid">
              {contactEmail && (
                <a href={`mailto:${contactEmail}`}>
                  <span>✉️</span><strong>البريد الإلكتروني</strong><small>{contactEmail}</small>
                </a>
              )}
              {contactPhone && (
                <a href={`tel:${normalizePhoneLink(contactPhone)}`}>
                  <span>☎️</span><strong>الهاتف</strong><small>{contactPhone}</small>
                </a>
              )}
              {whatsapp && (
                <a href={whatsappLink(whatsapp)} target="_blank" rel="noreferrer">
                  <span>💬</span><strong>واتساب</strong><small>مراسلة فريق المشروع</small>
                </a>
              )}
              {contactAddress && (
                <div>
                  <span>📍</span><strong>العنوان</strong><small>{contactAddress}</small>
                </div>
              )}

            </div>
          </div>
        </section>)}
      </main>

      <footer className="landing-footer">
        <div className="landing-container landing-footer-grid">
          <div className="landing-footer-brand">
            <img
              src="/quran-school-mark.svg"
              alt="شعار المنصة"
              onError={(event) => { event.currentTarget.src = LANDING_LOGO_FALLBACK; }}
            />
            <div><strong>{organizationName}</strong><small>نظام تطوعي لخدمة المدارس القرآنية</small></div>
          </div>
          <nav aria-label="روابط التذييل">
            <a href="#about">عن المشروع</a>
            <a href="#developers">فريق التطوير</a>
            <a href="#volunteer">التطوع والتبرع</a>
            <a href="#dedication">إهداء ورحمة</a>
            <a href="#registration">{requestEndpoint || contactEmail ? "طلب التسجيل" : "عرض تجريبي"}</a>
            {mobileAssets.apk && <a href="#mobile-app">تطبيق الهاتف</a>}
            <Link to="/login">دخول المستخدمين</Link>
          </nav>
          <p>© {new Date().getFullYear()} {organizationName}. العمل تطوعي غير ربحي.</p>
        </div>
      </footer>
    </div>
  );
}
