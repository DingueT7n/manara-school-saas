import { KeyboardEvent, TouchEvent, useEffect, useMemo, useRef, useState } from "react";

interface MobileAppShowcaseProps {
  images: string[];
}

type ScreenCopy = {
  title: string;
  description: string;
};

const SCREEN_COPY: ScreenCopy[] = [
  { title: "دخول آمن", description: "وصول واضح ومباشر إلى مساحة المدرسة." },
  { title: "الرئيسية", description: "ملخص يومي واختصارات لأهم المهام داخل المؤسسة." },
  { title: "الحضور", description: "اختيار الفوج والحصة والتاريخ من شاشة واحدة." },
  { title: "سجل الطالب", description: "آخر متابعة قرآنية وملاحظات الحضور والانضباط." },
  { title: "نتائج القرآن", description: "إضافة أهداف الحفظ والمراجعة وتوثيق نتيجتها." },
  { title: "الجدول", description: "حصص اليوم مرتبة حسب الفوج والوقت والمعلم." },
  { title: "اختيار الحصة", description: "انتقال سريع إلى الحصة المطلوبة قبل التسجيل." },
];

export function MobileAppShowcase({ images }: MobileAppShowcaseProps) {
  const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set());
  const [currentIndex, setCurrentIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);

  const availableImages = useMemo(
    () => images.filter((image) => !failedImages.has(image)),
    [failedImages, images],
  );

  useEffect(() => {
    setCurrentIndex((current) => Math.min(current, Math.max(availableImages.length - 1, 0)));
  }, [availableImages.length]);

  if (!availableImages.length) return null;

  const hasMultipleImages = availableImages.length > 1;
  const safeIndex = Math.min(currentIndex, availableImages.length - 1);
  const currentImage = availableImages[safeIndex];
  const currentCopy = SCREEN_COPY[safeIndex] ?? {
    title: `واجهة ${safeIndex + 1}`,
    description: "واجهة من تطبيق منارة القرآن للمعلمين.",
  };

  const showPrevious = () => {
    setCurrentIndex((current) => (current - 1 + availableImages.length) % availableImages.length);
  };

  const showNext = () => {
    setCurrentIndex((current) => (current + 1) % availableImages.length);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!hasMultipleImages) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      showNext();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      showPrevious();
    }
  };

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null) return;
    const endX = event.changedTouches[0]?.clientX ?? touchStartX.current;
    const distance = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(distance) < 45) return;
    if (distance < 0) showNext();
    else showPrevious();
  };

  const markImageAsFailed = (image: string) => {
    setFailedImages((previous) => {
      const next = new Set(previous);
      next.add(image);
      return next;
    });
  };

  return (
    <div
      className="landing-mobile-gallery"
      aria-label="صور تطبيق منارة القرآن"
      aria-roledescription="عارض صور"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="landing-mobile-gallery-stage">
        <div className="landing-mobile-device" aria-live="polite">
          <span className="landing-mobile-device-speaker" aria-hidden="true" />
          <img
            key={currentImage}
            src={currentImage}
            alt={`${currentCopy.title}: ${currentCopy.description}`}
            decoding="async"
            loading={safeIndex === 0 ? "eager" : "lazy"}
            onError={() => markImageAsFailed(currentImage)}
          />
        </div>

        <div className="landing-mobile-gallery-caption">
          <span>{String(safeIndex + 1).padStart(2, "0")}</span>
          <div>
            <strong>{currentCopy.title}</strong>
            <p>{currentCopy.description}</p>
          </div>
        </div>

        {hasMultipleImages && (
          <div className="landing-mobile-gallery-controls">
            <button type="button" onClick={showPrevious} aria-label="الصورة السابقة">→</button>
            <span>{safeIndex + 1} / {availableImages.length}</span>
            <button type="button" onClick={showNext} aria-label="الصورة التالية">←</button>
          </div>
        )}
      </div>

      {hasMultipleImages && (
        <div className="landing-mobile-gallery-thumbnails" aria-label="اختيار شاشة التطبيق">
          {availableImages.map((image, index) => {
            const screenCopy = SCREEN_COPY[index] ?? { title: `واجهة ${index + 1}`, description: "" };
            return (
              <button
                type="button"
                key={image}
                className={index === safeIndex ? "is-active" : ""}
                aria-label={`عرض شاشة ${screenCopy.title}`}
                aria-current={index === safeIndex ? "true" : undefined}
                onClick={() => setCurrentIndex(index)}
              >
                <img src={image} alt="" loading="lazy" onError={() => markImageAsFailed(image)} />
                <span>{screenCopy.title}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
