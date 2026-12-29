import { useEffect, useMemo, useState } from "react";
import type { StudentCardBranding, StudentCardItem } from "../../../shared/contracts/index";
import { createQrSvgDataUrl } from "../../../shared/utils/qrCode";
import { ProfileImage } from "../../../shared/media/ProfileImage";

export function StudentCard({
  branding,
  student,
  showProfileImage = false,
}: {
  branding: StudentCardBranding;
  student: StudentCardItem;
  showProfileImage?: boolean;
}) {
  const qrCode = useMemo(() => createQrSvgDataUrl(student.id), [student.id]);
  const tenantLogoUrl = branding.tenantLogoUrl;
  const configuredProfileImageUrl = student.profileImageUrl?.trim() || "";
  const [profileImageFailed, setProfileImageFailed] = useState(false);

  useEffect(() => {
    setProfileImageFailed(false);
  }, [configuredProfileImageUrl, showProfileImage]);

  const hasProfileImage =
    showProfileImage && Boolean(configuredProfileImageUrl) && !profileImageFailed;

  return (
    <article
      className={`student-id-card${hasProfileImage ? " has-profile-image-card" : ""}`}
      dir="rtl"
    >
      <header className="student-id-card-header">
        <div className="student-id-card-brand">
          <ProfileImage src={tenantLogoUrl} fallbackSrc="/quran-school-mark.svg"
            loading="eager" allowPublicFallback alt="شعار المؤسسة" />
          <div>
            <strong>{branding.tenantName}</strong>
            <span>بطاقة الطالب</span>
          </div>
        </div>
        <span className="student-id-card-code">{student.code}</span>
      </header>

      <div className={`student-id-card-body${hasProfileImage ? " has-profile-image" : ""}`}>
        {hasProfileImage && (
          <div className="student-id-card-photo">
            <ProfileImage
              loading="eager"
              src={configuredProfileImageUrl}
              alt={`صورة ${student.fullName}`}
              onError={() => setProfileImageFailed(true)}
            />
          </div>
        )}
        <div className="student-id-card-data">
          <h3>{student.fullName}</h3>
          <dl>
            <div><dt>المستوى القرآني</dt><dd>{student.quranLevel || "—"}</dd></div>
            <div><dt>المستوى الدراسي</dt><dd>{student.schoolLevel || "—"}</dd></div>
            <div><dt>الفوج</dt><dd>{student.groupName || "—"}</dd></div>
            <div><dt>هاتف الولي</dt><dd dir="ltr">{student.guardianPhone || "—"}</dd></div>
          </dl>
        </div>
        <div className="student-id-card-qr-column">
          <div className="student-id-card-qr">
            {qrCode ? <img src={qrCode} alt={`QR ${student.fullName}`} /> : <div className="student-id-card-qr-loading">...</div>}
            <small>امسح للوصول إلى ملف الطالب</small>
          </div>
        </div>
      </div>
    </article>
  );
}