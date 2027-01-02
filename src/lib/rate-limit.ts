import { cacheIncrWithTtl } from "@/lib/redis";

// ============================================================
// PhoneShop Pro - Sliding-window rate limiter (sync in-memory +
// async Redis-backed distributed limiter with automatic fallback)
// ============================================================

interface Bucket {
  count: number;
  resetAt: number;
}

const store = new Map<string, Bucket>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function checkRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const existing = store.get(key);

  if (!existing || existing.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    // Opportunistic pruning so map never grows unbounded
    if (store.size > 5000) {
      for (const [k, v] of store) {
        if (v.resetAt <= now) store.delete(k);
      }
    }
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSeconds: 0 };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return { allowed: true, remaining: Math.max(0, limit - existing.count), retryAfterSeconds: 0 };
}

export async function checkRateLimitDistributed(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const { count, ttlSeconds } = await cacheIncrWithTtl(`rl:${key}`, Math.ceil(windowMs / 1000));
  if (count > limit) {
    return { allowed: false, remaining: 0, retryAfterSeconds: ttlSeconds };
  }
  return { allowed: true, remaining: Math.max(0, limit - count), retryAfterSeconds: 0 };
}

export function clearRateLimits(): void {
  store.clear();
}

export function clientIpFromHeaders(headers: Headers): string {
  return (
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}
