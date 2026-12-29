import assert from "node:assert/strict";
import { test } from "node:test";
import { authStorage } from "../src/shared/session/authStorage.ts";
function storage() {
  const map = new Map();
  return { getItem: key => map.get(key) ?? null, setItem: (key,value) => map.set(key,value), removeItem: key => map.delete(key) };
}
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();
const session = (tenant, user, token = "token") => ({tenant:{id:tenant},user:{id:user},accessToken:token});
test("viewer generation survives refresh but changes on logout, same-user login, and tenant switch", () => {
  authStorage.clearSession();
  authStorage.writeSession(session("a", "u"));
  const initial = authStorage.viewerKey();
  authStorage.writeSession(session("a", "u", "new-token"));
  assert.equal(authStorage.viewerKey(), initial);
  authStorage.clearSession();
  assert.equal(authStorage.viewerKey(), null);
  authStorage.writeSession(session("a", "u"));
  assert.notEqual(authStorage.viewerKey(), initial);
  const next = authStorage.viewerKey();
  authStorage.writeSession(session("b", "u"));
  assert.notEqual(authStorage.viewerKey(), next);
});
