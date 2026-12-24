// @vitest-environment node
import { createHmac } from "crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPlanDefinition, getPlanPrice, slugifyTenantName } from "@/lib/saas-plans";

process.env.DATABASE_URL = ":memory:";

const mockSession = vi.hoisted(() => ({
  current: null as null | {
    user: { id: string; email: string; role: string; name: string; tenantId?: string; isSuperAdmin?: boolean };
  },
}));

vi.mock("next-auth", () => ({
  getServerSession: vi.fn(async () => mockSession.current),
}));

let prisma: typeof import("@/lib/prisma").prisma;
let assertTenantQuota: typeof import("@/lib/tenant").assertTenantQuota;
let assertTenantOwnership: typeof import("@/lib/tenant").assertTenantOwnership;
let computeSubscriptionState: typeof import("@/lib/tenant").computeSubscriptionState;
let onboardingPOST: typeof import("@/app/api/onboarding/route").POST;
let branchesPOST: typeof import("@/app/api/branches/route").POST;
let billingPOST: typeof import("@/app/api/billing/route").POST;
let chargilyWebhookPOST: typeof import("@/app/api/billing/webhook/chargily/route").POST;
let adminTenantsGET: typeof import("@/app/api/admin/tenants/route").GET;
let adminInvoicePATCH: typeof import("@/app/api/admin/invoices/[id]/route").PATCH;
let trackingShopGET: typeof import("@/app/api/tracking/shop/[slug]/route").GET;

function jsonReq(url: string, method: string, body: unknown, headers?: Record<string, string>) {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json", ...(headers ?? {}) },
    body: JSON.stringify(body),
  });
}

beforeAll(async () => {
  const dbMod = await import("@/lib/prisma");
  prisma = dbMod.prisma;
  const tenantMod = await import("@/lib/tenant");
  assertTenantQuota = tenantMod.assertTenantQuota;
  assertTenantOwnership = tenantMod.assertTenantOwnership;
  computeSubscriptionState = tenantMod.computeSubscriptionState;

  onboardingPOST = (await import("@/app/api/onboarding/route")).POST;
  branchesPOST = (await import("@/app/api/branches/route")).POST;
  billingPOST = (await import("@/app/api/billing/route")).POST;
  chargilyWebhookPOST = (await import("@/app/api/billing/webhook/chargily/route")).POST;
  adminTenantsGET = (await import("@/app/api/admin/tenants/route")).GET;
  adminInvoicePATCH = (await import("@/app/api/admin/invoices/[id]/route")).PATCH;
  trackingShopGET = (await import("@/app/api/tracking/shop/[slug]/route")).GET;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("SaaS Multi-Tenancy, Quotas, Billing & Super-Admin E2E", () => {
  it("resolves plan pricing, quotas, slug generation, and read-only grace period accurately", () => {
    expect(getPlanPrice("PRO", "MONTHLY")).toBe(3500);
    expect(getPlanPrice("PRO", "YEARLY")).toBe(35000);
    expect(getPlanDefinition("BUSINESS").maxBranches).toBeNull();
    expect(slugifyTenantName("Alger GSM & Repair!")).toBe("alger-gsm-repair");

    // Grace period check: expired 10 days ago (> 7-day grace) -> read-only
    const expired = computeSubscriptionState({
      subscriptionStatus: "TRIAL",
      trialEndsAt: new Date(Date.now() - 10 * 24 * 3600 * 1000),
      active: true,
    });
    expect(expired.isReadOnly).toBe(true);

    // Active within grace (expired 2 days ago) -> still writable
    const inGrace = computeSubscriptionState({
      subscriptionStatus: "TRIAL",
      trialEndsAt: new Date(Date.now() - 2 * 24 * 3600 * 1000),
      active: true,
    });
    expect(inGrace.isReadOnly).toBe(false);
  });

  it("completes self-serve onboarding -> tenant isolation -> branch quota gate -> BaridiMob approval -> Chargily webhook -> Super-Admin MRR", async () => {
    // 1. Self-serve shop onboarding creates isolated Tenant + Default Branch + ADMIN owner
    const obRes = await onboardingPOST(
      jsonReq("http://localhost/api/onboarding", "POST", {
        ownerName: "Sofiane GSM",
        email: "sofiane@dzgsm.dz",
        password: "Password123",
        shopName: "DZ GSM Express",
        phone: "0550778899",
        city: "Oran",
        planCode: "STARTER",
      }),
    );
    expect(obRes.status).toBe(201);
    const obData = await obRes.json();
    expect(obData.tenant.slug).toBe("dz-gsm-express");
    expect(obData.tenant.planCode).toBe("STARTER");
    expect(obData.user.role).toBe("ADMIN");
    expect(obData.user.tenantId).toBe(obData.tenant.id);

    // 2. White-label tracking endpoint serves shop branding publicly
    const wlRes = await trackingShopGET(new NextRequest("http://localhost/api/tracking/shop/dz-gsm-express"), {
      params: Promise.resolve({ slug: "dz-gsm-express" }),
    });
    expect(wlRes.status).toBe(200);
    const wlData = await wlRes.json();
    expect(wlData.shop.name).toBe("DZ GSM Express");

    // 3. Cross-tenant isolation rejects mismatched tenant ownership
    expect(assertTenantOwnership(obData.tenant.id, "default-tenant")).toBe(false);
    expect(assertTenantOwnership(obData.tenant.id, obData.tenant.id)).toBe(true);

    // 4. STARTER plan blocks creating a 2nd branch (maxBranches = 1)
    mockSession.current = {
      user: { id: obData.user.id, email: obData.user.email, role: "ADMIN", name: obData.user.name, tenantId: obData.tenant.id },
    };
    const blockedBranchRes = await branchesPOST(
      jsonReq("http://localhost/api/branches", "POST", { name: "Oran Est", code: "ORE" }),
    );
    expect(blockedBranchRes.status).toBe(403);

    // 5. Shop submits a BaridiMob transfer proof to upgrade to BUSINESS
    const invRes = await billingPOST(
      jsonReq("http://localhost/api/billing", "POST", {
        planCode: "BUSINESS",
        billingCycle: "MONTHLY",
        paymentMethod: "baridimob",
        proofReference: "BM-2026-998877",
      }),
    );
    expect(invRes.status).toBe(201);
    const invData = await invRes.json();
    expect(invData.invoice.status).toBe("PENDING");
    expect(invData.invoice.amount).toBe(7900);

    // 6. Super-Admin reviews & approves the BaridiMob proof -> tenant upgrades to BUSINESS
    const superAdmin = await prisma.user.create({
      data: {
        tenantId: "default-tenant",
        isSuperAdmin: true,
        name: "Platform Owner",
        email: "super@phoneshop.dz",
        password: "hash",
        role: "ADMIN",
      },
    });
    mockSession.current = {
      user: {
        id: superAdmin.id,
        email: superAdmin.email,
        role: "ADMIN",
        name: superAdmin.name,
        tenantId: "default-tenant",
        isSuperAdmin: true,
      },
    };
    const approveRes = await adminInvoicePATCH(
      jsonReq(`http://localhost/api/admin/invoices/${invData.invoice.id}`, "PATCH", { action: "approve" }),
      { params: Promise.resolve({ id: invData.invoice.id }) },
    );
    expect(approveRes.status).toBe(200);

    // Verify Super-Admin MRR reflects ACTIVE BUSINESS + PRO default tenant
    const adminRes = await adminTenantsGET();
    expect(adminRes.status).toBe(200);
    const adminData = await adminRes.json();
    expect(adminData.kpis.totalTenants).toBeGreaterThanOrEqual(2);
    expect(adminData.kpis.mrrDzd).toBeGreaterThanOrEqual(7900);

    // 7. Now on BUSINESS plan (unlimited branches), creating a 2nd branch succeeds!
    const quotaAfter = await assertTenantQuota(obData.tenant.id, "branch");
    expect(quotaAfter.allowed).toBe(true);
    mockSession.current = {
      user: { id: obData.user.id, email: obData.user.email, role: "ADMIN", name: obData.user.name, tenantId: obData.tenant.id },
    };
    const okBranchRes = await branchesPOST(
      jsonReq("http://localhost/api/branches", "POST", { name: "Oran Est", code: "ORE" }),
    );
    expect(okBranchRes.status).toBe(201);

    // 8. Verified Chargily Pay HMAC-SHA256 webhook marks invoice PAID
    process.env.CHARGILY_SECRET_KEY = "test_chargily_secret_key";
    const chInv = await prisma.subscriptionInvoice.create({
      data: {
        tenantId: obData.tenant.id,
        invoiceNumber: "SUB-CHARGILY-001",
        planCode: "PRO",
        billingCycle: "YEARLY",
        amount: 35000,
        paymentMethod: "chargily",
        status: "PENDING",
      },
    });
    const webhookPayload = JSON.stringify({
      type: "checkout.paid",
      data: { id: "chk_123", metadata: { invoiceId: chInv.id } },
    });
    const sig = createHmac("sha256", process.env.CHARGILY_SECRET_KEY).update(webhookPayload).digest("hex");

    // Reject forged signature
    const badWh = await chargilyWebhookPOST(
      new NextRequest("http://localhost/api/billing/webhook/chargily", {
        method: "POST",
        headers: { "Content-Type": "application/json", signature: "deadbeef" },
        body: webhookPayload,
      }),
    );
    expect(badWh.status).toBe(401);

    // Accept valid HMAC signature
    const goodWh = await chargilyWebhookPOST(
      new NextRequest("http://localhost/api/billing/webhook/chargily", {
        method: "POST",
        headers: { "Content-Type": "application/json", signature: sig },
        body: webhookPayload,
      }),
    );
    expect(goodWh.status).toBe(200);
    const updatedInv = await prisma.subscriptionInvoice.findUnique({ where: { id: chInv.id } });
    expect(updatedInv?.status).toBe("PAID");
  });

  it("validates Algerian Timbre Fiscal, amount-in-words, Inter-Branch Transfers, Storefront, and Cron Maintenance", async () => {
    const { calculateTimbreFiscal, amountToWordsFr, amountToWordsAr } = await import("@/lib/algerian-invoice");
    const transfersPOST = (await import("@/app/api/transfers/route")).POST;
    const transferPATCH = (await import("@/app/api/transfers/[id]/route")).PATCH;
    const storefrontGET = (await import("@/app/api/shop/[slug]/route")).GET;
    const cronPOST = (await import("@/app/api/cron/maintenance/route")).POST;

    // 1. Algerian Timbre Fiscal & amount-in-words
    expect(calculateTimbreFiscal(15000, "cash")).toBe(150);
    expect(calculateTimbreFiscal(15000, "card")).toBe(0);
    expect(calculateTimbreFiscal(2_500_000, "cash")).toBe(10000); // Legal cap
    expect(amountToWordsFr(12500)).toContain("douze mille cinq cents");
    expect(amountToWordsAr(2000)).toBe("ألفان دينار جزائري");

    // 2. Inter-branch Stock Transfer (BUSINESS plan)
    const bizTenant = await prisma.tenant.create({
      data: { slug: "biz-chain", name: "Biz Chain GSM", planCode: "BUSINESS", subscriptionStatus: "ACTIVE", active: true },
    });
    const bizOwner = await prisma.user.create({
      data: { tenantId: bizTenant.id, name: "Biz Admin", email: "biz@chain.dz", password: "hash", role: "ADMIN" },
    });
    const prod = await prisma.product.create({
      data: { tenantId: bizTenant.id, sku: "TRF-IP15", name: "iPhone 15 Screen", category: "spare_part", costPrice: 10000, sellPrice: 18000, quantity: 10 },
    });
    mockSession.current = {
      user: { id: bizOwner.id, email: bizOwner.email, role: "ADMIN", name: bizOwner.name, tenantId: bizTenant.id },
    };

    const trfRes = await transfersPOST(
      jsonReq("http://localhost/api/transfers", "POST", {
        fromBranch: "Algiers",
        toBranch: "Oran",
        productId: prod.id,
        quantity: 3,
      }),
    );
    expect(trfRes.status).toBe(201);
    const trfData = await trfRes.json();
    expect((await prisma.product.findUnique({ where: { id: prod.id } }))?.quantity).toBe(7);

    // Confirm receipt at destination branch
    const recvRes = await transferPATCH(
      jsonReq(`http://localhost/api/transfers/${trfData.transfer.id}`, "PATCH", { action: "receive" }),
      { params: Promise.resolve({ id: trfData.transfer.id }) },
    );
    expect(recvRes.status).toBe(200);
    expect((await prisma.product.findUnique({ where: { id: prod.id } }))?.quantity).toBe(10);

    // 3. Public Mini-Storefront serves only that tenant's in-stock products
    const sfRes = await storefrontGET(new NextRequest("http://localhost/api/shop/biz-chain"), {
      params: Promise.resolve({ slug: "biz-chain" }),
    });
    expect(sfRes.status).toBe(200);
    const sfData = await sfRes.json();
    expect(sfData.shop.name).toBe("Biz Chain GSM");
    expect(sfData.products.some((p: { id: string }) => p.id === prod.id)).toBe(true);

    // 4. Cron Maintenance endpoint authenticates via CRON_SECRET and expires outdated quotes
    process.env.CRON_SECRET = "cron_secret_test_token";
    const cust = await prisma.customer.create({
      data: { tenantId: bizTenant.id, name: "Cron Cust", phone: "0551110099" },
    });
    const rep = await prisma.repair.create({
      data: { tenantId: bizTenant.id, ticketNumber: "REP-CRON-01", customerId: cust.id, brand: "Samsung", model: "A54", issue: "Mic", status: "WAITING_APPROVAL" },
    });
    const expiredQ = await prisma.repairQuote.create({
      data: {
        repairId: rep.id,
        version: 1,
        faultSummary: "Mic",
        proposedWork: "Replace mic",
        total: 2500,
        status: "PENDING_APPROVAL",
        validUntil: new Date(Date.now() - 3600 * 1000),
      },
    });
    mockSession.current = null;
    const cronRes = await cronPOST(
      new NextRequest("http://localhost/api/cron/maintenance", {
        method: "POST",
        headers: { authorization: "Bearer cron_secret_test_token" },
      }),
    );
    expect(cronRes.status).toBe(200);
    const cronData = await cronRes.json();
    expect(cronData.summary.expiredQuotes).toBeGreaterThanOrEqual(1);
    expect((await prisma.repairQuote.findUnique({ where: { id: expiredQ.id } }))?.status).toBe("EXPIRED");
  });
});
