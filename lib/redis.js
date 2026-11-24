import { Redis } from "@upstash/redis";

// Works with Vercel's Upstash Redis integration (KV_REST_API_*) or a direct Upstash setup (UPSTASH_REDIS_REST_*).
export const redisUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

export const redis = new Redis({ url: redisUrl || "https://missing-redis.invalid", token: redisToken || "missing" });
export const hasRedis = Boolean(redisUrl && redisToken);
