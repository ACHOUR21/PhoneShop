import { beforeEach, describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret, generateRecoveryCodes, generateSecureToken, sha256 } from "@/lib/crypto";
import { checkRateLimit, clearRateLimits, clientIpFromHeaders } from "@/lib/rate-limit";
import { broadcast, clearClients, registerClient } from "@/lib/sse";

describe("Crypto helpers", () => {
  it("encrypts and decrypts 2FA secrets round-trip with unique IVs", () => {
    const plain = "JBSWY3DPEHPK3PXP";
    const c1 = encryptSecret(plain);
    const c2 = encryptSecret(plain);
    expect(c1.startsWith("enc:v1:")).toBe(true);
    expect(c1).not.toBe(c2);
    expect(decryptSecret(c1)).toBe(plain);
    expect(decryptSecret(c2)).toBe(plain);
  });

  it("supports legacy plaintext 2FA secrets for backwards compatibility", () => {
    expect(decryptSecret("LEGACYBASE32SECRET")).toBe("LEGACYBASE32SECRET");
  });

  it("throws on malformed encrypted payload", () => {
    expect(() => decryptSecret("enc:v1:broken")).toThrow();
  });

  it("hashes tokens deterministically with SHA-256", () => {
    const t = generateSecureToken(16);
    expect(t).toHaveLength(32);
    expect(sha256(t)).toHaveLength(64);
    expect(sha256("abc")).toBe(sha256("abc"));
    expect(sha256("abc")).not.toBe(sha256("abd"));
  });

  it("generates formatted unique recovery codes", () => {
    const codes = generateRecoveryCodes(8);
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    for (const c of codes) {
      expect(c).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/);
    }
  });
});

describe("Rate limiter", () => {
  beforeEach(() => clearRateLimits());

  it("allows requests within limit and blocks once exceeded", () => {
    const r1 = checkRateLimit("k1", 2, 60_000);
    const r2 = checkRateLimit("k1", 2, 60_000);
    const r3 = checkRateLimit("k1", 2, 60_000);
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("isolates buckets per key", () => {
    checkRateLimit("ip-a", 1, 60_000);
    expect(checkRateLimit("ip-a", 1, 60_000).allowed).toBe(false);
    expect(checkRateLimit("ip-b", 1, 60_000).allowed).toBe(true);
  });

  it("extracts client IP from x-forwarded-for or x-real-ip", () => {
    const h1 = new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" });
    const h2 = new Headers({ "x-real-ip": "9.8.7.6" });
    expect(clientIpFromHeaders(h1)).toBe("1.2.3.4");
    expect(clientIpFromHeaders(h2)).toBe("9.8.7.6");
    expect(clientIpFromHeaders(new Headers())).toBe("unknown");
  });
});

describe("SSE security targeting", () => {
  beforeEach(() => clearClients());

  it("never delivers targeted user notifications to anonymous/null clients", () => {
    const anon = vi.fn();
    const target = vi.fn();
    const other = vi.fn();
    registerClient(anon, null);
    registerClient(target, "u1");
    registerClient(other, "u2");

    const delivered = broadcast({ type: "notification", title: "Private", message: "Secret", userId: "u1" });
    expect(delivered).toBe(1);
    expect(target).toHaveBeenCalledTimes(1);
    expect(anon).not.toHaveBeenCalled();
    expect(other).not.toHaveBeenCalled();
  });
});
