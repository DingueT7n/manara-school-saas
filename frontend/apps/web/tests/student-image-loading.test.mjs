import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const students = readFileSync(new URL("../src/features/students/pages/Students.tsx", import.meta.url), "utf8");
const studentDetail = readFileSync(new URL("../src/features/students/pages/StudentDetail.tsx", import.meta.url), "utf8");

// Regression: a protected image makes an additional authenticated API request
// per student when a ProfileImage is mounted in the 25-row student table.
test("student list does not mount protected profile images", () => {
  const table = students.split("<DataTable headers=")[1]?.split("</DataTable>")[0];
  assert.ok(table, "Student table must exist");
  assert.doesNotMatch(table, /<ProfileImage\b/);
  assert.doesNotMatch(table, /student\.profileImageUrl/);
  assert.match(table, /<Link to=\{`\/students\/\$\{student\.id\}`\}/);
});

test("student edit dialog does not implicitly fetch a profile photo", () => {
  assert.doesNotMatch(students, /<ProfileImage\b/);
  assert.match(students, /validateProfileImageFile/);
  assert.match(students, /studentApi\.uploadProfileImage/);
  const studentApi = readFileSync(new URL("../src/features/students/api/studentApi.ts", import.meta.url), "utf8");
  assert.match(studentApi, /profile-image`/);
});

test("single student detail still renders the student profile image", () => {
  assert.match(studentDetail, /<ProfileImage[\s\S]*?src=\{student\.profileImageUrl\}/);
});

// The detail payload includes one authorized capability. No second signing GET
// is necessary when it is still valid; the stable reference supports renewal.
test("detail view passes the pre-issued capability to the avatar component", () => {
  assert.match(studentDetail, /signedUrl=\{student\.profileImageDirectUrl\}/);
  assert.match(studentDetail, /signedUrlExpiresAtUtc=\{student\.profileImageDirectUrlExpiresAtUtc\}/);
  const imageComponent = readFileSync(new URL("../src/shared/media/ProfileImage.tsx", import.meta.url), "utf8");
  assert.match(imageComponent, /if \(preissued\) show\(preissued.url, "signed"\)/);
});

test("missing or expired signed capability calls the authenticated student profile endpoint, even without a file id", () => {
  const image = readFileSync(new URL("../src/shared/media/ProfileImage.tsx", import.meta.url), "utf8");
  const service = readFileSync(new URL("../src/shared/media/signedMedia.ts", import.meta.url), "utf8");
  assert.match(studentDetail, /studentProfileId=\{student\.id\}/);
  assert.match(image, /const requiresAuth = Boolean\(imageFileId \|\| studentId\)/);
  assert.match(image, /if \(preissued\)[^\n]+\n\s*else [^\n]+void fallback/);
  assert.match(image, /if \(studentId && viewer\)[\s\S]*?getStudentProfileImage\(studentId, viewer\)[\s\S]*?if \(!blob\) \{ show\(fallbackSrc, "placeholder"\); return; \}/);
  assert.match(service, /api\.get<Blob>\(`\/students\/\$\{id\}\/profile-image`, \{[\s\S]*?\.\.\.requestConfig\(viewer\), responseType: "blob"/);
  assert.match(service, /if \(response\.status === 204\) return null/);
  assert.match(service, /acceptableImage\(blob\.type, blob\.size\)/);
  assert.match(image, /URL\.revokeObjectURL\(objectUrl\)/);
  assert.match(readFileSync(new URL("../public/profiles/default-avatar.svg", import.meta.url), "utf8"), /<svg/);
});

import { selectPrivateMedia, recoverPrivateMedia } from "../src/shared/media/mediaPolicy.ts";
test("skip nearly expired media and recover from a failed signed image only once", () => {
  const now = Date.now();
  const url = "https://media.example/image";
  const expiry = new Date(now + 60000).toISOString();
  assert.equal(selectPrivateMedia(true,url,expiry,now)?.url,url);
  assert.equal(selectPrivateMedia(false,url,expiry,now),null);
  assert.equal(selectPrivateMedia(true,url,expiry,now+50000),null);
  assert.equal(recoverPrivateMedia("signed"),"legacy");
  assert.equal(recoverPrivateMedia("legacy"),"placeholder");
});
