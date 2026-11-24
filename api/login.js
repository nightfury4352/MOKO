import { checkPassword, clearCookie, isLoggedIn, isPasswordConfigured, isSameOriginJson, json, sessionCookie, tooManyAttempts } from "../lib/auth.js";
import { hasRedis } from "../lib/redis.js";

// GET: am I logged in? (also tells the page what is missing in Vercel)
export function GET(request) {
  return json({ loggedIn: isLoggedIn(request), passwordConfigured: isPasswordConfigured(), hasRedis });
}

// POST { password }: log in.  DELETE: log out.
export async function POST(request) {
  if (!isSameOriginJson(request)) return json({ error: "Bad request" }, 400);
  if (!hasRedis) return json({ error: "Connect Upstash Redis in Vercel → Storage first." }, 500);
  if (!isPasswordConfigured()) return json({ error: "Set ADMIN_PASSWORD (6+ characters) in Vercel first." }, 500);
  if (await tooManyAttempts(request)) return json({ error: "Too many tries. Wait 15 minutes." }, 429);

  const { password } = await request.json().catch(() => ({}));
  if (!checkPassword(password || "")) return json({ error: "Wrong password" }, 401);
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie() });
}

export function DELETE() {
  return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
}
