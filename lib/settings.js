import { redis } from "./redis.js";

// Settings are edited from the admin website and stored in Redis.
// Environment variables still work as a fallback, so either way is fine.

const KEY = "settings";

// Your own WhatsApp number (country code + number, digits only). Messages from it get the
// assistant that can brief you on what other people said. Overrides the admin-page setting.
export const OWNER_NUMBER = "917034805017";

export const SECRET_FIELDS = ["anthropicKey", "whatsappToken", "appSecret", "verifyToken"];
export const TEXT_FIELDS = ["phoneNumberId", "ownerName", "model", "extraInstructions", "graphVersion", "replyTo", "ownerNumber", "mode"];

// Who the bot replies to:
//   "off"      nobody at all
//   "me"       only you (your own number)
//   "family"   you + the family list
//   "everyone" anyone who messages
export const MODES = ["off", "me", "family", "everyone"];
export const REPLY_TO = ["everyone", "family"]; // older setting, still read if "mode" was never saved
// Max replies per day to one number that is not in the family list.
export const STRANGER_DAILY_LIMIT = Number(process.env.STRANGER_DAILY_LIMIT || 30);

export const MODELS = [
  { id: "claude-haiku-5-5", label: "Haiku 5.5 (cheapest, fast)" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5 (balanced)" },
  { id: "claude-opus-5-5", label: "Opus 5.5 (smartest)" },
];

const ENV_DEFAULTS = {
  anthropicKey: process.env.ANTHROPIC_API_KEY,
  whatsappToken: process.env.WHATSAPP_TOKEN,
  appSecret: process.env.WHATSAPP_APP_SECRET,
  verifyToken: process.env.WHATSAPP_VERIFY_TOKEN,
  phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
  ownerName: process.env.OWNER_NAME || "John",
  model: process.env.CLAUDE_MODEL || "claude-opus-5-5",
  graphVersion: process.env.WHATSAPP_GRAPH_VERSION || "v23.0",
  extraInstructions: "",
  replyTo: process.env.REPLY_TO || "everyone",
  ownerNumber: process.env.OWNER_NUMBER || "",
  enabled: true,
  dailyBriefing: true,
};

// Exact digits only, no guessing. Used for numbers that come from WhatsApp, which always include
// the country code. Never add "91" here: a 10-digit foreign number (e.g. Singapore 65 + 8 digits)
// would otherwise be mixed up with an Indian number and share its chat memory.
export function digitsOnly(n) {
  return String(n || "").replace(/\D/g, "");
}

// Greeting times are "HH:MM" on the hour or half hour (India time), or "" for none.
export function halfHour(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || "").trim());
  if (!m) return "";
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return "";
  return `${String(h).padStart(2, "0")}:${min < 30 ? "00" : "30"}`;
}

// For numbers you type on the admin page: a 10-digit Indian mobile number gets "91" in front.
export function normalizeNumber(n) {
  const digits = String(n || "").replace(/\D/g, "").replace(/^0+/, "");
  return digits.length === 10 ? `91${digits}` : digits;
}

function contactsFromEnv() {
  return String(process.env.ALLOWED_CONTACTS || "")
    .split(",")
    .map((entry) => {
      const [num, ...name] = entry.split("=");
      return { number: normalizeNumber(num), name: name.join("=").trim() };
    })
    .filter((c) => c.number);
}

export async function getSettings() {
  const saved = (await redis.get(KEY)) || {};
  const s = { ...ENV_DEFAULTS, contacts: contactsFromEnv() };
  for (const [k, v] of Object.entries(saved)) {
    if (v !== undefined && v !== null && v !== "") s[k] = v;
  }
  if (typeof saved.enabled === "boolean") s.enabled = saved.enabled;
  if (typeof saved.dailyBriefing === "boolean") s.dailyBriefing = saved.dailyBriefing;
  if (Array.isArray(saved.contacts)) s.contacts = saved.contacts;
  s.contactMap = new Map(s.contacts.map((c) => [c.number, c.name || null]));
  if (OWNER_NUMBER) s.ownerNumber = normalizeNumber(OWNER_NUMBER);
  // One "mode" decides who gets replies. Older saves (on/off + replyTo) are translated.
  if (!MODES.includes(s.mode)) {
    s.mode = s.enabled === false ? "off" : s.replyTo === "family" ? "family" : "everyone";
  }
  s.enabled = s.mode !== "off";
  return s;
}

// Does the current mode let the bot message this (non-owner) number? Same rule as the webhook.
export function modeAllows(s, number) {
  if (s.mode === "off") return false;
  if (number === digitsOnly(s.ownerNumber)) return true; // you, in every mode except Off
  if (s.mode === "everyone") return true;
  if (s.mode === "family") return s.contactMap.has(number);
  return false;
}

// Only the fields present in `patch` change. Empty secret fields mean "keep the current value".
export async function saveSettings(patch) {
  const saved = (await redis.get(KEY)) || {};
  for (const f of SECRET_FIELDS) {
    if (typeof patch[f] === "string" && patch[f].trim()) saved[f] = patch[f].trim();
  }
  for (const f of TEXT_FIELDS) {
    if (typeof patch[f] === "string") saved[f] = patch[f].trim().slice(0, 2000);
  }
  if (typeof patch.enabled === "boolean") saved.enabled = patch.enabled;
  if (typeof patch.dailyBriefing === "boolean") saved.dailyBriefing = patch.dailyBriefing;
  if (Array.isArray(patch.contacts)) {
    const seen = new Set();
    saved.contacts = patch.contacts
      .map((c) => ({
        number: normalizeNumber(c?.number),
        name: String(c?.name || "").trim().slice(0, 60),
        morning: halfHour(c?.morning),
        night: halfHour(c?.night),
      }))
      .filter((c) => c.number.length >= 8 && !seen.has(c.number) && seen.add(c.number))
      .slice(0, 50);
  }
  if (saved.model && !MODELS.some((m) => m.id === saved.model)) delete saved.model;
  if (saved.replyTo && !REPLY_TO.includes(saved.replyTo)) delete saved.replyTo;
  if (saved.mode && !MODES.includes(saved.mode)) delete saved.mode;
  if (typeof saved.ownerNumber === "string") saved.ownerNumber = normalizeNumber(saved.ownerNumber);
  await redis.set(KEY, saved);
}

// Safe version for the browser: secrets are never sent back, only whether they are set.
export function publicView(s) {
  const out = { enabled: s.enabled, mode: s.mode, dailyBriefing: s.dailyBriefing !== false, contacts: s.contacts, models: MODELS };
  for (const f of TEXT_FIELDS) out[f] = s[f] ?? "";
  out.secrets = {};
  for (const f of SECRET_FIELDS) {
    const v = s[f];
    out.secrets[f] = v ? { set: true, hint: `…${String(v).slice(-4)}` } : { set: false };
  }
  return out;
}
