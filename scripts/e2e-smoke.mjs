#!/usr/bin/env node
// ============================================================
// Smart ERP Multi-Business Platform — Live E2E Smoke Suite
// Verifies public SSR, NextAuth login, authenticated ERP pages,
// core APIs, genuine .xlsx PKZIP export, AI demand forecasting,
// dynamic SaaS plans, and health endpoints against a live server.
// Usage: BASE_URL=http://127.0.0.1:3000 node scripts/e2e-smoke.mjs
// ============================================================

const BASE_URL = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const EMAIL = process.env.E2E_EMAIL || "admin@phoneshop.dz";
const PASSWORD = process.env.E2E_PASSWORD || "admin123";

const jar = new Map();

function storeCookies(res) {
  const setCookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : (res.headers.get("set-cookie") || "").split(/,(?=[^;]+=[^;]+)/g).filter(Boolean);
  for (const raw of setCookies) {
    const pair = raw.split(";")[0]?.trim();
    if (!pair) continue;
    const eq = pair.indexOf("=");
    if (eq > 0) {
      jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }
}

function cookieHeader() {
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

async function req(path, opts = {}) {
  const headers = new Headers(opts.headers || {});
  const cookie = cookieHeader();
  if (cookie) headers.set("cookie", cookie);
  const res = await fetch(`${BASE_URL}${path}`, {
    redirect: "manual",
    ...opts,
    headers,
  });
  storeCookies(res);
  return res;
}

const checks = [];
async function runCheck(name, fn) {
  const start = Date.now();
  try {
    await fn();
    const ms = Date.now() - start;
    checks.push({ name, ok: true, ms });
    console.log(`  PASS  ${name} (${ms}ms)`);
  } catch (err) {
    const ms = Date.now() - start;
    checks.push({ name, ok: false, ms, error: err instanceof Error ? err.message : String(err) });
    console.error(`  FAIL  ${name} (${ms}ms): ${err instanceof Error ? err.message : String(err)}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

console.log(`\nSmart ERP Live E2E Smoke Suite -> ${BASE_URL}\n`);

// 1. Health check
await runCheck("GET /api/health returns db=ok and cache mode", async () => {
  const res = await req("/api/health");
  assert(res.status === 200, `Expected 200, got ${res.status}`);
  const data = await res.json();
  assert(data.ok === true && data.db === "ok", `Unexpected payload: ${JSON.stringify(data)}`);
  assert(data.cache === "memory" || data.cache === "redis", `Invalid cache backend: ${data.cache}`);
});

// 2. Public SSR pages
for (const pagePath of ["/", "/login", "/onboarding", "/tracking"]) {
  await runCheck(`Public SSR ${pagePath} returns 200`, async () => {
    const res = await req(pagePath);
    assert(res.status === 200, `Expected 200 for ${pagePath}, got ${res.status}`);
    const html = await res.text();
    assert(html.includes("<html"), `Missing <html tag in ${pagePath}`);
  });
}

// 3. Authenticate via NextAuth Credentials
await runCheck(`NextAuth sign-in (${EMAIL})`, async () => {
  const csrfRes = await req("/api/auth/csrf");
  assert(csrfRes.status === 200, `CSRF status ${csrfRes.status}`);
  const { csrfToken } = await csrfRes.json();
  assert(Boolean(csrfToken), "Missing csrfToken");

  const body = new URLSearchParams({
    csrfToken,
    email: EMAIL,
    password: PASSWORD,
    json: "true",
    callbackUrl: `${BASE_URL}/dashboard`,
  });
  const loginRes = await req("/api/auth/callback/credentials", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  assert(loginRes.status === 200 || loginRes.status === 302, `Login HTTP ${loginRes.status}`);
  const sessionRes = await req("/api/auth/session");
  const session = await sessionRes.json();
  assert(session?.user?.email === EMAIL, `Session not established: ${JSON.stringify(session)}`);
});

// 4. Authenticated ERP Dashboard & Module Pages
for (const pagePath of [
  "/dashboard",
  "/inventory",
  "/sales",
  "/repairs",
  "/suppliers",
  "/treasury",
  "/reports",
  "/ai-assistant",
  "/billing",
  "/admin",
]) {
  await runCheck(`Authenticated SSR ${pagePath} returns 200`, async () => {
    const res = await req(pagePath);
    assert(res.status === 200, `Expected 200 for ${pagePath}, got ${res.status}`);
  });
}

// 5. Core Smart ERP APIs
for (const apiPath of [
  "/api/dashboard/stats",
  "/api/products",
  "/api/products/batches/expiring",
  "/api/sales/quotes",
  "/api/treasury",
  "/api/reports/summary",
  "/api/admin/plans",
]) {
  await runCheck(`API GET ${apiPath} returns 200`, async () => {
    const res = await req(apiPath);
    assert(res.status === 200, `Expected 200 for ${apiPath}, got ${res.status}`);
    await res.json();
  });
}

// 6. Genuine .xlsx Excel Export PKZIP check
await runCheck("API GET /api/export/sales?format=xlsx returns valid PKZIP .xlsx", async () => {
  const res = await req("/api/export/sales?format=xlsx");
  assert(res.status === 200, `Expected 200, got ${res.status}`);
  const ct = res.headers.get("content-type") || "";
  assert(ct.includes("spreadsheetml.sheet"), `Unexpected content-type: ${ct}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert(bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04, "Invalid PKZIP header");
});

// 7. Backup ERP Parity check
await runCheck("API GET /api/backup returns erpSchemaVersion=2", async () => {
  const res = await req("/api/backup");
  assert(res.status === 200, `Expected 200, got ${res.status}`);
  const data = await res.json();
  assert(data.erpSchemaVersion === 2, `Expected erpSchemaVersion=2, got ${data.erpSchemaVersion}`);
});

// 8. AI Demand Forecast check
await runCheck("API POST /api/ai/ask routes demand_forecast cleanly", async () => {
  const res = await req("/api/ai/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "توقّع الطلب والمخزون لـ 30 و60 يوماً القادمة" }),
  });
  assert(res.status === 200, `Expected 200, got ${res.status}`);
  const data = await res.json();
  assert(data.result?.intent === "demand_forecast", `Unexpected intent: ${data.result?.intent}`);
});

const failed = checks.filter((c) => !c.ok);
console.log(`\nSummary: ${checks.length - failed.length}/${checks.length} passed\n`);
if (failed.length > 0) {
  process.exit(1);
}
