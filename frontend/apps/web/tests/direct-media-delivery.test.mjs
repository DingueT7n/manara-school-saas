import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const profileImage = readFileSync(new URL("../src/shared/media/ProfileImage.tsx", import.meta.url), "utf8");
const envExample = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
const students = readFileSync(new URL("../src/features/students/pages/Students.tsx", import.meta.url), "utf8");
const sidebar = readFileSync(new URL("../src/app/layout/Sidebar.tsx", import.meta.url), "utf8");
const settings = readFileSync(new URL("../src/features/settings/pages/Settings.tsx", import.meta.url), "utf8");

test("signed media remains preferred and fallback uses only the canonical authenticated client", () => {
  assert.match(envExample, /^VITE_PREFER_SIGNED_MEDIA_URLS=true$/m);
  assert.match(profileImage, /selectPrivateMedia\(USE_DIRECT_MEDIA, signedUrl, signedUrlExpiresAtUtc\)/);
  assert.doesNotMatch(profileImage, /getSignedMedia|directMediaEnabled|ALLOW_LEGACY/);
  assert.match(profileImage, /getLegacyImage\(imageFileId, viewer\)/);
  assert.match(profileImage, /if \(recoverPrivateMedia\(stage\) === "legacy"\) \{ void fallback\(\)/);
  const service = readFileSync(new URL("../src/shared/media/signedMedia.ts", import.meta.url), "utf8");
  assert.match(service, /tenantApi\.get<Blob>\(`\/files\/\$\{id\}`/);
  assert.match(service, /responseType: "blob"/);
  assert.doesNotMatch(service, /media-url|mediaCapabilities/);
  assert.match(profileImage, /URL\.revokeObjectURL/);
});

test("school logo uses same signed-image component and explicit public fallback", () => {
  for (const source of [sidebar, settings]) {
    assert.match(source, /<ProfileImage[\s\S]*?fileId=\{branding\.logoFileId\}/);
    assert.match(source, /allowPublicFallback/);
  }
});

test("student table does not request images per row", () => {
  const table = students.split("<DataTable headers=")[1]?.split("</DataTable>")[0];
  assert.ok(table);
  assert.doesNotMatch(table, /<ProfileImage\b/);
});
