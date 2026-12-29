import assert from "node:assert/strict";
import { test } from "node:test";
import { protectedFileId, brandingFileIdFromUrl, parseSignedMedia, mayUseLegacy, isSigningDisabled, acceptableImage, MAX_IMAGE_BYTES } from "../src/shared/media/mediaPolicy.ts";
const id = "12345678-1234-1234-1234-123456789abc";
const now = Date.parse("2026-01-01T00:00:00Z");
const expiry = "2026-01-01T00:02:00Z";
test("only exact canonical or tenant-routed file identifiers are extracted", () => {
  assert.equal(protectedFileId(`/api/files/${id}`, "https://school.example"), id);
  assert.equal(protectedFileId(`/api/t/school/files/${id}`, "https://school.example"), id);
  assert.equal(protectedFileId(`/api/t/school/v1/files/${id}`, "https://school.example"), id);
  for (const path of [`/api/files/${id}/download`, "/api/files/not-a-guid", "/images/profiles/student-profile.svg"]) assert.equal(protectedFileId(path, "https://school.example"), null);
});
test("valid capabilities must be HTTPS, credential-free and unexpired", () => {
  assert.deepEqual(parseSignedMedia("https://media.example/a?sig=abc", expiry, now), { url: "https://media.example/a?sig=abc", expiresAt: Date.parse(expiry) });
  for (const url of ["http://media.example/a", "https://user:pass@media.example/a", "javascript:alert(1)", "https://media.example/a#fragment"]) assert.equal(parseSignedMedia(url, expiry, now), null);
  assert.equal(parseSignedMedia("https://media.example/a", "2025-12-31T00:00:00Z", now), null);
  assert.equal(parseSignedMedia("https://media.example/a", "invalid", now), null);
});
test("fallback never bypasses authorization, not-found or rate-limited responses", () => {
  for (const status of [401,403,404,429,400]) assert.equal(mayUseLegacy(status), false);
  for (const status of [undefined,408,500,502,503,504]) assert.equal(mayUseLegacy(status), true);
});
test("only explicit disabled configuration permits a viewer-wide cooldown", () => {
  assert.equal(isSigningDisabled(503, "File.DirectMediaDisabled"), true);
  assert.equal(isSigningDisabled(503, "File.DirectMediaUnavailable"), false);
  assert.equal(isSigningDisabled(403, "File.DirectMediaDisabled"), false);
});
test("versioned school logo resolves to the authenticated file identity only in the current tenant", () => {
  const n = id.replaceAll("-", "");
  const base = "https://school.example";
  const url = `/api/t/school/tenant/branding/logo?v=${n}`;
  assert.equal(brandingFileIdFromUrl(url, base, "school"), id);
  for (const bad of [`https://evil.example${url}`, url.replace("/school/", "/other/"), url + "&extra=1", url + "#x", url.replace(n, "not-a-guid")])
    assert.equal(brandingFileIdFromUrl(bad, base, "school"), null);
  assert.equal(brandingFileIdFromUrl(url, base), null);
});
test("legacy responses reject oversized, empty and non-image payloads", () => {
  assert.equal(acceptableImage("image/jpeg", 1024), true);
  assert.equal(acceptableImage("image/png; charset=binary", 1024), true);
  for (const [type, size] of [["text/html", 1024],["application/problem+json", 1024],["image/svg+xml",1024],["image/jpeg",0],["image/jpeg",MAX_IMAGE_BYTES+1]]) assert.equal(acceptableImage(type,size), false);
});
