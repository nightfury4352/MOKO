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

// Meta sometimes delivers the same webhook twice. Returns true only the first time we see a message id.
export async function markSeen(messageId) {
  const result = await redis.set(`seen:${messageId}`, 1, { nx: true, ex: 60 * 60 * 24 });
  return result === "OK";
}
