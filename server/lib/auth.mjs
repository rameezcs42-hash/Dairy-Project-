// Phone + PIN accounts. Replaces the ChatGPT pair-code handshake entirely.
//
// A rider installs the app, types their name, mobile and a 4-digit PIN, and is
// signing in. Nothing else is needed - no browser, no third-party account.
//
// PINs are stored as scrypt hashes with a per-user salt. A 4-digit PIN is only
// 10,000 guesses; the real protection is the per-phone attempt counter below,
// which locks an account for 15 minutes after 5 wrong tries.
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const PIN_RE = /^\d{4}$/;
const THROTTLE_WINDOW = 15 * 60 * 1000;
const THROTTLE_MAX = 5;

export class AuthError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function hashPin(pin, salt = randomBytes(16).toString("hex")) {
  const hash = scryptSync(pin, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPin(pin, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, hash] = stored.split(":");
  const expected = Buffer.from(hash, "hex");
  const given = scryptSync(pin, salt, 64);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function normalisePhone(raw) {
  const v = String(raw ?? "").replace(/[\s()-]/g, "")
    .replace(/^\+92/, "0").replace(/^923/, "03").replace(/^0092/, "0");
  return /^03\d{9}$/.test(v) ? v : null;
}

// Deterministic user id from the phone number, so the same person gets the same
// profile on every device without a lookup table.
export function userIdFor(phone) {
  return "u" + phone.slice(-10);
}

export function newSessionToken() {
  return randomBytes(32).toString("base64url");
}

// --- login throttle -------------------------------------------------------
// Kept in memory: a restart clearing it is acceptable, and it avoids a write
// per failed attempt. Keyed by phone so rotating devices does not help.
const attempts = new Map();

export function throttled(phone, now = Date.now()) {
  const entry = attempts.get(phone);
  if (!entry) return false;
  if (now - entry.first > THROTTLE_WINDOW) { attempts.delete(phone); return false; }
  return entry.count >= THROTTLE_MAX;
}

export function noteFailure(phone, now = Date.now()) {
  const entry = attempts.get(phone);
  if (!entry || now - entry.first > THROTTLE_WINDOW) {
    attempts.set(phone, { count: 1, first: now });
    return;
  }
  entry.count += 1;
}

export function clearFailures(phone) { attempts.delete(phone); }

export function checkPin(pin) {
  if (!PIN_RE.test(String(pin ?? ""))) {
    throw new AuthError("PIN 4 digit ka hona chahiye.", 400);
  }
  if (/^(\d)\1{3}$/.test(pin) || ["1234", "0000", "1111", "1212"].includes(pin)) {
    throw new AuthError("Yeh PIN bohat aasan hai. Koi aur 4 digit chunein.", 400);
  }
}
