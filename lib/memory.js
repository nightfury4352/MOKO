import { redis } from "./redis.js";

const HISTORY_LIMIT = Number(process.env.HISTORY_LIMIT || 40);
const chatKey = (number) => `chat:${number}`;

// Each chat (phone number) has its own list of { role: "user" | "assistant", text, ts }.
export async function getHistory(number) {
  const items = await redis.lrange(chatKey(number), 0, -1);
  return items.map((i) => (typeof i === "string" ? JSON.parse(i) : i));
}

export async function addMessage(number, role, text) {
  const key = chatKey(number);
  await redis.rpush(key, JSON.stringify({ role, text, ts: Date.now() }));
  await redis.ltrim(key, -HISTORY_LIMIT, -1);
}

export async function clearHistory(number) {
  await redis.del(chatKey(number));
}

// ---------- Long-term memory: lasting facts about each person, kept separately per number ----------
// Each person's facts live under their own key. Code always picks the key from the sender's
// number, never from anything Claude or the person writes, so one person can't touch another's.

const FACTS_LIMIT = 40;
const factsKey = (number) => `facts:${number}`;

export async function getFacts(number) {
  const raw = await redis.get(factsKey(number));
  const list = typeof raw === "string" ? JSON.parse(raw) : raw;
  return Array.isArray(list) ? list : [];
}

export async function addFact(number, text) {
  const fact = String(text || "").trim().slice(0, 200);
  if (!fact) return "Nothing to save.";
  const facts = await getFacts(number);
  if (facts.some((f) => f.text.toLowerCase() === fact.toLowerCase())) return "Already saved.";
  facts.push({ text: fact, ts: Date.now() });
  await redis.set(factsKey(number), JSON.stringify(facts.slice(-FACTS_LIMIT)));
  return "Saved.";
}

export async function removeFact(number, text) {
  const target = String(text || "").trim().toLowerCase();
  if (!target) return "Nothing to remove.";
  const facts = await getFacts(number);
  const kept = facts.filter((f) => !f.text.toLowerCase().includes(target) && !target.includes(f.text.toLowerCase()));
  if (kept.length === facts.length) return "No saved fact matched.";
  await redis.set(factsKey(number), JSON.stringify(kept));
  return `Removed ${facts.length - kept.length}.`;
}

export async function clearFacts(number) {
  await redis.del(factsKey(number));
}

// ---------- WhatsApp 24-hour window: when did this person last message the bot? ----------
export async function markInbound(number) {
  await redis.set(`lastin:${number}`, Date.now(), { ex: 60 * 60 * 48 });
}
export async function lastInbound(number) {
  return Number(await redis.get(`lastin:${number}`)) || 0;
}
export const WINDOW_MS = 24 * 60 * 60 * 1000;

// ---------- Reminders, stored per person ----------
const remKey = (number) => `reminders:${number}`;
export const MAX_REMINDERS = 5;

export async function getReminders(number) {
  const raw = await redis.get(remKey(number));
  const list = typeof raw === "string" ? JSON.parse(raw) : raw;
  return (Array.isArray(list) ? list : []).sort((a, b) => a.at - b.at);
}
async function saveReminders(number, list) {
  if (list.length) await redis.set(remKey(number), JSON.stringify(list), { ex: 60 * 60 * 72 });
  else await redis.del(remKey(number));
}
export async function addReminder(number, at, text) {
  const list = await getReminders(number);
  const id = Math.random().toString(36).slice(2, 8);
  list.push({ id, at, text: String(text).slice(0, 300) });
  await saveReminders(number, list);
  return id;
}
export async function removeReminder(number, id) {
  const list = await getReminders(number);
  const kept = list.filter((r) => r.id !== id);
  await saveReminders(number, kept);
  return kept.length !== list.length;
}

// Remembers the display name for a chat, so summaries can say who it was.
export async function saveName(number, name) {
  if (name) await redis.set(`name:${number}`, name);
}

// Every chat with its messages, newest activity first. Used for the owner's summaries.
// sinceMs: only keep messages newer than this (0 = everything still in memory).
export async function getAllChats({ sinceMs = 0, exclude = [] } = {}) {
  const keys = [];
  let cursor = "0";
  do {
    const [next, batch] = await redis.scan(cursor, { match: "chat:*", count: 500 });
    keys.push(...batch);
    cursor = String(next);
  } while (cursor !== "0" && keys.length < 2000);

  const numbers = keys.map((k) => k.slice("chat:".length)).filter((n) => !exclude.includes(n));
  const chats = await Promise.all(
    numbers.map(async (number) => {
      const [messages, name, facts] = await Promise.all([
        getHistory(number),
        redis.get(`name:${number}`),
        getFacts(number),
      ]);
      return { number, name, facts, messages: messages.filter((m) => (m.ts || 0) >= sinceMs) };
    }),
  );
  return chats
    .filter((c) => c.messages.length)
    .sort((a, b) => b.messages.at(-1).ts - a.messages.at(-1).ts)
    .slice(0, 100);
}

// The owner's own conversation with the assistant (kept apart from the people's chats).
const ownerKey = "owner-chat";
export async function getOwnerHistory() {
  const items = await redis.lrange(ownerKey, 0, -1);
  return items.map((i) => (typeof i === "string" ? JSON.parse(i) : i));
}
export async function clearOwnerHistory() {
  await redis.del(ownerKey);
}
export async function addOwnerMessage(role, text) {
  await redis.rpush(ownerKey, JSON.stringify({ role, text, ts: Date.now() }));
  await redis.ltrim(ownerKey, -10, -1);
}

// Counts today's replies to one number. Returns true once the number goes over `limit`.
export async function overDailyLimit(number, limit) {
  const day = new Date().toISOString().slice(0, 10);
  const key = `daily:${day}:${number}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 60 * 60 * 26);
  return count > limit;
}

// Meta sometimes delivers the same webhook twice. Returns true only the first time we see a message id.
export async function markSeen(messageId) {
  const result = await redis.set(`seen:${messageId}`, 1, { nx: true, ex: 60 * 60 * 24 });
  return result === "OK";
}
