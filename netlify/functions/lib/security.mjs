import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);
const passwordKeyLength = 64;

export const roles = ["supervisor", "support", "manager", "admin"];
export const passwordMinLength = 12;

export function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isValidEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isValidRole(value) {
  return typeof value === "string" && roles.includes(value);
}

export function isValidPassword(value) {
  return typeof value === "string" && value.length >= passwordMinLength && value.length <= 128;
}

export async function hashPassword(password) {
  if (!isValidPassword(password)) throw new Error("A senha deve ter entre 12 e 128 caracteres.");
  const salt = randomBytes(16);
  const derivedKey = await scrypt(password, salt, passwordKeyLength, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${salt.toString("base64url")}$${derivedKey.toString("base64url")}`;
}

export async function verifyPassword(password, encodedHash) {
  if (typeof password !== "string" || typeof encodedHash !== "string") return false;
  const [algorithm, encodedSalt, encodedKey, extra] = encodedHash.split("$");
  if (algorithm !== "scrypt" || !encodedSalt || !encodedKey || extra) return false;
  try {
    const salt = Buffer.from(encodedSalt, "base64url");
    const expected = Buffer.from(encodedKey, "base64url");
    if (salt.length !== 16 || expected.length !== passwordKeyLength) return false;
    const actual = await scrypt(password, salt, expected.length, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function createSessionToken() {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export function sessionCookie(token, secure, maxAge = 60 * 60 * 24 * 7) {
  return `rv_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

export function clearSessionCookie(secure) {
  return sessionCookie("", secure, 0);
}

export function readSessionCookie(cookieHeader = "") {
  const cookie = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith("rv_session="));
  return cookie ? cookie.slice("rv_session=".length) : "";
}

export function loginAttemptKey(email, ipAddress = "unknown") {
  return createHash("sha256").update(`${normalizeEmail(email)}\0${ipAddress}`).digest("hex");
}
