import { Redis } from "@upstash/redis";
import { config } from "./config.js";

// Works with either Vercel's Upstash Redis integration (KV_REST_API_*) or a direct Upstash setup (UPSTASH_REDIS_REST_*).
const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN,
});

const chatKey = (number) => `chat:${number}`;

// Each chat (phone number) has its own list of { role: "user" | "assistant", text, ts }.
export async function getHistory(number) {
  const items = await redis.lrange(chatKey(number), 0, -1);
  return items.map((i) => (typeof i === "string" ? JSON.parse(i) : i));
}

export async function addMessage(number, role, text) {
  const key = chatKey(number);
  await redis.rpush(key, JSON.stringify({ role, text, ts: Date.now() }));
  await redis.ltrim(key, -config.historyLimit, -1);
}

export async function clearHistory(number) {
  await redis.del(chatKey(number));
}

// Meta sometimes delivers the same webhook twice. Returns true only the first time we see a message id.
export async function markSeen(messageId) {
  const result = await redis.set(`seen:${messageId}`, 1, { nx: true, ex: 60 * 60 * 24 });
  return result === "OK";
}
