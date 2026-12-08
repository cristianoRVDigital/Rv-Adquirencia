import test from "node:test";
import assert from "node:assert/strict";
import {
  clearSessionCookie,
  hashPassword,
  hashSessionToken,
  isValidEmail,
  isValidPassword,
  isValidRole,
  loginAttemptKey,
  normalizeEmail,
  readSessionCookie,
  sessionCookie,
  verifyPassword
} from "../netlify/functions/lib/security.mjs";

test("normalizes e-mail and accepts only known roles and valid account inputs", () => {
  assert.equal(normalizeEmail("  Pessoa@Empresa.com "), "pessoa@empresa.com");
  assert.equal(isValidEmail("pessoa@empresa.com"), true);
  assert.equal(isValidEmail("pessoa@"), false);
  assert.equal(isValidRole("admin"), true);
  assert.equal(isValidRole("owner"), false);
  assert.equal(isValidPassword("senha segura com doze"), true);
  assert.equal(isValidPassword("curta"), false);
});

test("password hashes are salted and verify without exposing the original value", async () => {
  const firstHash = await hashPassword("Senha forte com 12 caracteres!");
  const secondHash = await hashPassword("Senha forte com 12 caracteres!");
  assert.notEqual(firstHash, secondHash);
  assert.equal(await verifyPassword("Senha forte com 12 caracteres!", firstHash), true);
  assert.equal(await verifyPassword("senha incorreta", firstHash), false);
  assert.equal(await verifyPassword("qualquer senha", "invalid"), false);
  assert.equal(firstHash.includes("Senha forte"), false);
});

test("session cookies are HttpOnly, SameSite strict and readable by the API", () => {
  const cookie = sessionCookie("opaque-token", true);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Secure/);
  assert.equal(readSessionCookie(`other=1; ${cookie.split(";")[0]}`), "opaque-token");
  assert.match(clearSessionCookie(false), /Max-Age=0/);
  assert.notEqual(hashSessionToken("opaque-token"), "opaque-token");
});

test("login attempt keys are deterministic but do not reveal e-mail or address", () => {
  const key = loginAttemptKey("Pessoa@Empresa.com", "127.0.0.1");
  assert.equal(key, loginAttemptKey(" pessoa@empresa.com ", "127.0.0.1"));
  assert.notEqual(key, loginAttemptKey("pessoa@empresa.com", "127.0.0.2"));
  assert.doesNotMatch(key, /pessoa|127/);
});
