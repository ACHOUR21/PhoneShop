// ============================================================
// Smart ERP Multi-Business Platform — Zero-Dependency Redis Adapter
// Uses native RESP over Node.js net/tls when REDIS_URL is configured,
// and falls back seamlessly to an in-memory TTL store when unset or unreachable.
// ============================================================

import net from "node:net";
import tls from "node:tls";

interface MemEntry {
  value: string;
  expiresAt: number | null;
}

const memStore = new Map<string, MemEntry>();

export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL && /^rediss?:\/\//i.test(process.env.REDIS_URL.trim()));
}

export function getCacheBackend(): "redis" | "memory" {
  return isRedisConfigured() ? "redis" : "memory";
}

function encodeResp(args: string[]): string {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const bufLen = Buffer.byteLength(arg, "utf8");
    out += `$${bufLen}\r\n${arg}\r\n`;
  }
  return out;
}

function parseRespReply(raw: string): string | number | null {
  if (!raw.length) return null;
  const prefix = raw[0];
  const lineEnd = raw.indexOf("\r\n");
  if (lineEnd === -1) return null;
  const header = raw.slice(1, lineEnd);
  if (prefix === "+" || prefix === "-") {
    if (prefix === "-") throw new Error(header);
    return header;
  }
  if (prefix === ":") {
    return Number.parseInt(header, 10);
  }
  if (prefix === "$") {
    const len = Number.parseInt(header, 10);
    if (len < 0) return null;
    return raw.slice(lineEnd + 2, lineEnd + 2 + len);
  }
  return null;
}

async function runRedisCommand(args: string[], timeoutMs = 1500): Promise<string | number | null> {
  const rawUrl = process.env.REDIS_URL?.trim();
  if (!rawUrl) throw new Error("REDIS_URL not set");
  const parsed = new URL(rawUrl);
  const isTls = parsed.protocol === "rediss:";
  const host = parsed.hostname || "127.0.0.1";
  const port = parsed.port ? Number(parsed.port) : 6379;
  const password = parsed.password ? decodeURIComponent(parsed.password) : "";

  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (err: Error | null, res?: string | number | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve(res ?? null);
    };

    const socket = isTls
      ? tls.connect({ host, port, rejectUnauthorized: false })
      : net.createConnection({ host, port });

    socket.setTimeout(timeoutMs);
    socket.on("timeout", () => done(new Error("Redis command timeout")));
    socket.on("error", (err) => done(err));

    let buffer = "";
    let expectAuth = Boolean(password);

    socket.on("connect", () => {
      if (expectAuth) {
        socket.write(encodeResp(["AUTH", password]));
      } else {
        socket.write(encodeResp(args));
      }
    });

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      if (!buffer.includes("\r\n")) return;
      if (expectAuth) {
        try {
          parseRespReply(buffer);
          expectAuth = false;
          buffer = "";
          socket.write(encodeResp(args));
        } catch (err) {
          done(err instanceof Error ? err : new Error("Redis AUTH failed"));
        }
        return;
      }
      // Wait for complete bulk string payload if needed
      if (buffer[0] === "$") {
        const idx = buffer.indexOf("\r\n");
        const len = Number.parseInt(buffer.slice(1, idx), 10);
        if (len >= 0 && buffer.length < idx + 2 + len + 2) return;
      }
      try {
        done(null, parseRespReply(buffer));
      } catch (err) {
        done(err instanceof Error ? err : new Error("Redis error"));
      }
    });
  });
}

function pruneMemoryEntry(key: string): MemEntry | null {
  const entry = memStore.get(key);
  if (!entry) return null;
  if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
    memStore.delete(key);
    return null;
  }
  return entry;
}

export async function cacheGet(key: string): Promise<string | null> {
  if (isRedisConfigured()) {
    try {
      const val = await runRedisCommand(["GET", key]);
      return val === null ? null : String(val);
    } catch {
      // Fall back to local memory without disrupting application availability
    }
  }
  const entry = pruneMemoryEntry(key);
  return entry ? entry.value : null;
}

export async function cacheSet(key: string, value: string, ttlSeconds?: number): Promise<void> {
  if (isRedisConfigured()) {
    try {
      if (ttlSeconds && ttlSeconds > 0) {
        await runRedisCommand(["SET", key, value, "EX", String(Math.ceil(ttlSeconds))]);
      } else {
        await runRedisCommand(["SET", key, value]);
      }
      return;
    } catch {
      // Fall back to local memory
    }
  }
  memStore.set(key, {
    value,
    expiresAt: ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null,
  });
}

export async function cacheDel(key: string): Promise<void> {
  if (isRedisConfigured()) {
    try {
      await runRedisCommand(["DEL", key]);
      return;
    } catch {
      // Fall back to local memory
    }
  }
  memStore.delete(key);
}

export async function cacheIncrWithTtl(
  key: string,
  windowSeconds: number,
): Promise<{ count: number; ttlSeconds: number }> {
  const ttl = Math.max(1, Math.ceil(windowSeconds));
  if (isRedisConfigured()) {
    try {
      const count = Number((await runRedisCommand(["INCR", key])) ?? 1);
      if (count === 1) {
        await runRedisCommand(["EXPIRE", key, String(ttl)]);
        return { count, ttlSeconds: ttl };
      }
      const rem = Number((await runRedisCommand(["TTL", key])) ?? ttl);
      return { count, ttlSeconds: rem > 0 ? rem : ttl };
    } catch {
      // Fall back to local memory
    }
  }
  const now = Date.now();
  const existing = pruneMemoryEntry(key);
  if (!existing) {
    memStore.set(key, { value: "1", expiresAt: now + ttl * 1000 });
    return { count: 1, ttlSeconds: ttl };
  }
  const nextCount = (Number.parseInt(existing.value, 10) || 0) + 1;
  existing.value = String(nextCount);
  const remSec = existing.expiresAt ? Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)) : ttl;
  return { count: nextCount, ttlSeconds: remSec };
}

export function clearMemoryCache(): void {
  memStore.clear();
}
