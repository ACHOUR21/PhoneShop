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

  it("enforces zero-leak cross-tenant isolation across analytics, exports, backup, search, collections, and By-ID endpoints", async () => {
    const dashboardGET = (await import("@/app/api/dashboard/stats/route")).GET;
    const summaryGET = (await import("@/app/api/reports/summary/route")).GET;
    const repairRepGET = (await import("@/app/api/reports/repairs/route")).GET;
    const debtsGET = (await import("@/app/api/debts/route")).GET;
    const searchGET = (await import("@/app/api/search/route")).GET;
    const exportGET = (await import("@/app/api/export/[module]/route")).GET;
    const backupGET = (await import("@/app/api/backup/route")).GET;
    const notifGET = (await import("@/app/api/notifications/route")).GET;
    const suppliersGET = (await import("@/app/api/suppliers/route")).GET;
    const auditGET = (await import("@/app/api/audit-logs/route")).GET;

    const customerIdMod = await import("@/app/api/customers/[id]/route");
    const productIdMod = await import("@/app/api/products/[id]/route");
    const productAdjPOST = (await import("@/app/api/products/[id]/adjust/route")).POST;
    const repairIdMod = await import("@/app/api/repairs/[id]/route");
    const repairDiagPOST = (await import("@/app/api/repairs/[id]/diagnoses/route")).POST;
    const saleIdGET = (await import("@/app/api/sales/[id]/route")).GET;
    const expenseIdMod = await import("@/app/api/expenses/[id]/route");
    const supplierIdGET = (await import("@/app/api/suppliers/[id]/route")).GET;
    const tradeInIdGET = (await import("@/app/api/trade-ins/[id]/route")).GET;
    const userIdPATCH = (await import("@/app/api/users/[id]/route")).PATCH;

    // Provision two completely separate tenants: Alpha (attacker) and Beta (victim)
    const tenantAlpha = await prisma.tenant.create({
      data: { slug: "iso-alpha", name: "Alpha Shop", planCode: "PRO", subscriptionStatus: "ACTIVE", active: true },
    });
    const tenantBeta = await prisma.tenant.create({
      data: { slug: "iso-beta", name: "Beta Shop", planCode: "PRO", subscriptionStatus: "ACTIVE", active: true },
    });

    const alphaAdmin = await prisma.user.create({
      data: { tenantId: tenantAlpha.id, name: "Alpha Admin", email: "alpha@iso.dz", password: "hash", role: "ADMIN" },
    });
    const betaAdmin = await prisma.user.create({
      data: { tenantId: tenantBeta.id, name: "SecretBeta Admin", email: "beta@iso.dz", password: "hash", role: "ADMIN" },
    });

    // Seed Beta with secret records across every operational module
    const betaCust = await prisma.customer.create({
      data: { tenantId: tenantBeta.id, name: "SecretBeta Customer", phone: "0770999888" },
    });
    const betaProd = await prisma.product.create({
      data: {
        tenantId: tenantBeta.id,
        sku: "BETA-SEC-01",
        name: "SecretBeta OLED Panel",
        category: "spare_part",
        costPrice: 5000,
        sellPrice: 12000,
        quantity: 8,
      },
    });
    const betaRepair = await prisma.repair.create({
      data: {
        tenantId: tenantBeta.id,
        ticketNumber: "REP-SECRETBETA-01",
        customerId: betaCust.id,
        brand: "Apple",
        model: "SecretBeta 16 Pro",
        issue: "SecretBeta Logic Board",
        status: "IN_REPAIR",
        estimatedCost: 25000,
        finalCost: 25000,
        paidAmount: 5000,
      },
    });
    const betaSale = await prisma.sale.create({
      data: {
        tenantId: tenantBeta.id,
        invoiceNumber: "INV-SECRETBETA-01",
        customerId: betaCust.id,
        cashierId: betaAdmin.id,
        subtotal: 12000,
        total: 12000,
        amountPaid: 4000,
        paymentMethod: "cash",
        status: "PENDING",
      },
    });
    const betaExp = await prisma.expense.create({
      data: {
        tenantId: tenantBeta.id,
        title: "SecretBeta Rent",
        category: "rent",
        amount: 45000,
        date: new Date(),
        createdById: betaAdmin.id,
      },
    });
    const betaSup = await prisma.supplier.create({
      data: { tenantId: tenantBeta.id, name: "SecretBeta Wholesale", phone: "0550123999", balance: 80000 },
    });
    const betaTi = await prisma.tradeIn.create({
      data: {
        tenantId: tenantBeta.id,
        referenceNumber: "TI-SECRETBETA-01",
        sellerName: "SecretBeta Seller",
        sellerPhone: "0661223344",
        sellerIdNumber: "199001010001",
        brand: "Samsung",
        model: "S24 Ultra",
        imei: "359998887776661",
        buyPrice: 90000,
        resalePrice: 115000,
        createdById: betaAdmin.id,
      },
    });
    await prisma.notification.create({
      data: {
        tenantId: tenantBeta.id,
        title: "SecretBeta Broadcast Alert",
        message: "Confidential Beta message",
        type: "info",
      },
    });
    await prisma.auditLog.create({
      data: {
        tenantId: tenantBeta.id,
        userId: betaAdmin.id,
        action: "secretbeta.audit",
        entity: "system",
      },
    });

    // Authenticate strictly as Alpha's ADMIN (not Super-Admin)
    mockSession.current = {
      user: {
        id: alphaAdmin.id,
        email: alphaAdmin.email,
        role: "ADMIN",
        name: alphaAdmin.name,
        tenantId: tenantAlpha.id,
        isSuperAdmin: false,
      },
    };

    // 1. Dashboard & Analytics must report ZERO from Beta
    const dashData = await (await dashboardGET()).json();
    expect(dashData.revenueMonth).toBe(0);
    expect(dashData.expensesMonth).toBe(0);
    expect(dashData.activeRepairs).toBe(0);
    expect(dashData.totalCustomers).toBe(0);
    expect(dashData.supplierPayables).toBe(0);

    const sumData = await (await summaryGET(new NextRequest("http://localhost/api/reports/summary"))).json();
    expect(sumData.summary.salesRevenue).toBe(0);
    expect(sumData.summary.repairRevenue).toBe(0);
    expect(sumData.summary.totalExpenses).toBe(0);

    const repRepData = await (await repairRepGET(new NextRequest("http://localhost/api/reports/repairs"))).json();
    expect(repRepData.summary.totalCount).toBe(0);

    // 2. Debts & Global Search must leak ZERO Beta records
    const debtsData = await (await debtsGET()).json();
    expect(debtsData.totalReceivables).toBe(0);
    expect(debtsData.data.length).toBe(0);

    const searchData = await (await searchGET(new NextRequest("http://localhost/api/search?q=SecretBeta"))).json();
    expect(searchData.repairs.length).toBe(0);
    expect(searchData.customers.length).toBe(0);
    expect(searchData.products.length).toBe(0);
    expect(searchData.sales.length).toBe(0);
    expect(searchData.suppliers.length).toBe(0);
    expect(searchData.tradeIns.length).toBe(0);

    // 3. CSV Exports & JSON Backup must contain ZERO Beta strings
    for (const mod of ["repairs", "customers", "products", "sales", "expenses", "suppliers", "trade-ins"] as const) {
      const csvText = await (
        await exportGET(new NextRequest(`http://localhost/api/export/${mod}`), {
          params: Promise.resolve({ module: mod }),
        })
      ).text();
      expect(csvText).not.toContain("SecretBeta");
      expect(csvText).not.toContain("BETA-SEC-01");
    }

    const backupJson = await (await backupGET()).json();
    expect(backupJson.version).toBe("0.4.0");
    expect(backupJson.schemaVersion).toBe(5);
    expect(backupJson.data.customers.length).toBe(0);
    expect(backupJson.data.repairs.length).toBe(0);
    expect(backupJson.data.products.length).toBe(0);
    expect(backupJson.data.sales.length).toBe(0);
    expect(backupJson.data.suppliers.length).toBe(0);
    expect(backupJson.data.expenses.length).toBe(0);
    expect(backupJson.data.users.every((u: { id: string }) => u.id !== betaAdmin.id)).toBe(true);

    // 4. Notifications, Suppliers & Audit Logs must return ZERO Beta entries
    const notifData = await (await notifGET(new NextRequest("http://localhost/api/notifications"))).json();
    expect(notifData.notifications.some((n: { title: string }) => n.title.includes("SecretBeta"))).toBe(false);

    const supList = await (await suppliersGET(new NextRequest("http://localhost/api/suppliers"))).json();
    expect(supList.data.length).toBe(0);

    const auditList = await (await auditGET(new NextRequest("http://localhost/api/audit-logs"))).json();
    expect(auditList.data.some((l: { action: string }) => l.action === "secretbeta.audit")).toBe(false);

    // 5. Direct By-ID attacks from Alpha targeting Beta IDs MUST all be blocked with 404
    expect(
      (await customerIdMod.GET(new NextRequest(`http://localhost/api/customers/${betaCust.id}`), {
        params: Promise.resolve({ id: betaCust.id }),
      })).status,
    ).toBe(404);
    expect(
      (await customerIdMod.PATCH(jsonReq(`http://localhost/api/customers/${betaCust.id}`, "PATCH", { name: "Hacked" }), {
        params: Promise.resolve({ id: betaCust.id }),
      })).status,
    ).toBe(404);
    expect(
      (await productIdMod.GET(new NextRequest(`http://localhost/api/products/${betaProd.id}`), {
        params: Promise.resolve({ id: betaProd.id }),
      })).status,
    ).toBe(404);
    expect(
      (await productAdjPOST(jsonReq(`http://localhost/api/products/${betaProd.id}/adjust`, "POST", { delta: -5, reason: "Steal" }), {
        params: Promise.resolve({ id: betaProd.id }),
      })).status,
    ).toBe(404);
    expect(
      (await repairIdMod.GET(new NextRequest(`http://localhost/api/repairs/${betaRepair.id}`), {
        params: Promise.resolve({ id: betaRepair.id }),
      })).status,
    ).toBe(404);
    expect(
      (await repairIdMod.PATCH(jsonReq(`http://localhost/api/repairs/${betaRepair.id}`, "PATCH", { notes: "Hacked" }), {
        params: Promise.resolve({ id: betaRepair.id }),
      })).status,
    ).toBe(404);
    expect(
      (await repairDiagPOST(
        jsonReq(`http://localhost/api/repairs/${betaRepair.id}/diagnoses`, "POST", {
          reportedIssue: "Test",
          discoveredFault: "Tamper",
          proposedRepair: "None",
        }),
        { params: Promise.resolve({ id: betaRepair.id }) },
      )).status,
    ).toBe(404);
    expect(
      (await saleIdGET(new NextRequest(`http://localhost/api/sales/${betaSale.id}`), {
        params: Promise.resolve({ id: betaSale.id }),
      })).status,
    ).toBe(404);
    expect(
      (await expenseIdMod.DELETE(new NextRequest(`http://localhost/api/expenses/${betaExp.id}`, { method: "DELETE" }), {
        params: Promise.resolve({ id: betaExp.id }),
      })).status,
    ).toBe(404);
    expect(
      (await supplierIdGET(new NextRequest(`http://localhost/api/suppliers/${betaSup.id}`), {
        params: Promise.resolve({ id: betaSup.id }),
      })).status,
    ).toBe(404);
    expect(
      (await tradeInIdGET(new NextRequest(`http://localhost/api/trade-ins/${betaTi.id}`), {
        params: Promise.resolve({ id: betaTi.id }),
      })).status,
    ).toBe(404);
    expect(
      (await userIdPATCH(jsonReq(`http://localhost/api/users/${betaAdmin.id}`, "PATCH", { active: false }), {
        params: Promise.resolve({ id: betaAdmin.id }),
      })).status,
    ).toBe(404);

    // Verify Beta's admin account and stock remained completely untouched
    expect((await prisma.user.findUnique({ where: { id: betaAdmin.id } }))?.active).toBe(true);
    expect((await prisma.product.findUnique({ where: { id: betaProd.id } }))?.quantity).toBe(8);
  });
});
