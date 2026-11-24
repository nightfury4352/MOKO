import crypto from "node:crypto";
import { redis } from "./redis.js";

// The admin website is protected by one password: the ADMIN_PASSWORD environment variable in Vercel.
const COOKIE = "mybot_session";
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

const adminPassword = () => process.env.ADMIN_PASSWORD || "";
const signingKey = () => crypto.createHash("sha256").update(`mybot-admin:${adminPassword()}`).digest();
const sign = (data) => crypto.createHmac("sha256", signingKey()).update(data).digest("base64url");

function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export const isPasswordConfigured = () => adminPassword().length >= 6;

export function checkPassword(given) {
  return isPasswordConfigured() && safeEqual(given, adminPassword());
}

export function sessionCookie() {
  const exp = String(Math.floor(Date.now() / 1000) + MAX_AGE);
  return `${COOKIE}=${exp}.${sign(exp)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${MAX_AGE}`;
}

export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export function isLoggedIn(request) {
  if (!isPasswordConfigured()) return false;
  const cookie = request.headers.get("cookie") || "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!match) return false;
  const [exp, sig] = match[1].split(".");
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  return safeEqual(sig, sign(exp));
}

// Max 10 wrong passwords per 15 minutes per IP.
export async function tooManyAttempts(request) {
  const ip = (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
  const key = `login-attempts:${ip}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 15 * 60);
  return count > 10;
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}

// Blocks requests from other websites (the browser always sends JSON from our own page).
export function isSameOriginJson(request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  let okOrigin = !origin;
  try {
    if (origin) okOrigin = new URL(origin).host === host;
  } catch {
    okOrigin = false;
  }
  return okOrigin && (request.headers.get("content-type") || "").includes("application/json");
}
