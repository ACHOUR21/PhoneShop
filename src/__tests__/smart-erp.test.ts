// @vitest-environment node
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getBusinessVertical, resolveEffectiveModules } from "@/lib/business-verticals";
import { hasPermission } from "@/lib/rbac";
import { normalizePlanCode, toInternalPlanCode } from "@/lib/saas-plans";

process.env.DATABASE_URL = ":memory:";

const mockSession = vi.hoisted(() => ({
  current: null as null | {
    user: { id: string; email: string; role: string; name: string; tenantId: string; isSuperAdmin?: boolean };
  },
}));

vi.mock("next-auth", () => ({
  getServerSession: vi.fn(async () => mockSession.current),
}));

let prisma: typeof import("@/lib/prisma").prisma;
let onboardingPOST: typeof import("@/app/api/onboarding/route").POST;
let tenantPATCH: typeof import("@/app/api/tenant/route").PATCH;
let modulesGET: typeof import("@/app/api/tenant/modules/route").GET;
let modulesPATCH: typeof import("@/app/api/tenant/modules/route").PATCH;
let customFieldsPOST: typeof import("@/app/api/tenant/custom-fields/route").POST;
let customFieldsGET: typeof import("@/app/api/tenant/custom-fields/route").GET;
let rolesPOST: typeof import("@/app/api/roles/route").POST;
let usersPOST: typeof import("@/app/api/users/route").POST;
let warehousesGET: typeof import("@/app/api/warehouses/route").GET;
let warehousesPOST: typeof import("@/app/api/warehouses/route").POST;
let warehousesDELETE: typeof import("@/app/api/warehouses/route").DELETE;
let productsGET: typeof import("@/app/api/products/route").GET;
let productsPOST: typeof import("@/app/api/products/route").POST;
let variantsPOST: typeof import("@/app/api/products/[id]/variants/route").POST;
let variantsGET: typeof import("@/app/api/products/[id]/variants/route").GET;
let batchesPOST: typeof import("@/app/api/products/[id]/batches/route").POST;
let batchesGET: typeof import("@/app/api/products/[id]/batches/route").GET;
let customersPOST: typeof import("@/app/api/customers/route").POST;
let salesPOST: typeof import("@/app/api/sales/route").POST;
let installmentsGET: typeof import("@/app/api/sales/[id]/installments/route").GET;
let installmentsPATCH: typeof import("@/app/api/sales/[id]/installments/route").PATCH;
let returnsPOST: typeof import("@/app/api/sales/[id]/returns/route").POST;
let treasuryGET: typeof import("@/app/api/treasury/route").GET;
let treasuryPOST: typeof import("@/app/api/treasury/route").POST;
let aiAskGET: typeof import("@/app/api/ai/ask/route").GET;
let aiAskPOST: typeof import("@/app/api/ai/ask/route").POST;
let billingPOST: typeof import("@/app/api/billing/route").POST;
let productPATCH: typeof import("@/app/api/products/[id]/route").PATCH;
let dashboardStatsGET: typeof import("@/app/api/dashboard/stats/route").GET;
let searchGET: typeof import("@/app/api/search/route").GET;
let customersGET: typeof import("@/app/api/customers/route").GET;
let customerPATCH: typeof import("@/app/api/customers/[id]/route").PATCH;
let reportsSummaryGET: typeof import("@/app/api/reports/summary/route").GET;
let suppliersPOST: typeof import("@/app/api/suppliers/route").POST;
let supplierPATCH: typeof import("@/app/api/suppliers/[id]/route").PATCH;
let supplierReturnsGET: typeof import("@/app/api/suppliers/[id]/returns/route").GET;
let supplierReturnsPOST: typeof import("@/app/api/suppliers/[id]/returns/route").POST;
let salesQuotesGET: typeof import("@/app/api/sales/quotes/route").GET;
let salesQuotesPOST: typeof import("@/app/api/sales/quotes/route").POST;
let salesQuoteConvertPOST: typeof import("@/app/api/sales/quotes/[id]/convert/route").POST;
let batchesExpiringGET: typeof import("@/app/api/products/batches/expiring/route").GET;
let expensesPOST: typeof import("@/app/api/expenses/route").POST;
let supplierPaymentsPOST: typeof import("@/app/api/suppliers/[id]/payments/route").POST;
let backupGET: typeof import("@/app/api/backup/route").GET;
let cronMaintenancePOST: typeof import("@/app/api/cron/maintenance/route").POST;
let customerInteractionsGET: typeof import("@/app/api/customers/[id]/interactions/route").GET;
let customerInteractionsPOST: typeof import("@/app/api/customers/[id]/interactions/route").POST;
let salePATCH: typeof import("@/app/api/sales/[id]/route").PATCH;
let warehouseTransferPOST: typeof import("@/app/api/warehouses/transfer/route").POST;
let exportModuleGET: typeof import("@/app/api/export/[module]/route").GET;
let adminPlansGET: typeof import("@/app/api/admin/plans/route").GET;
let adminPlansPATCH: typeof import("@/app/api/admin/plans/route").PATCH;
let salePdfGET: typeof import("@/app/api/sales/[id]/pdf/route").GET;
let saleSendEmailPOST: typeof import("@/app/api/sales/[id]/send-email/route").POST;

function jsonReq(url: string, method: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

beforeAll(async () => {
  const dbMod = await import("@/lib/prisma");
  prisma = dbMod.prisma;

  onboardingPOST = (await import("@/app/api/onboarding/route")).POST;
  tenantPATCH = (await import("@/app/api/tenant/route")).PATCH;
  const modRoute = await import("@/app/api/tenant/modules/route");
  modulesGET = modRoute.GET;
  modulesPATCH = modRoute.PATCH;
  const cfRoute = await import("@/app/api/tenant/custom-fields/route");
  customFieldsPOST = cfRoute.POST;
  customFieldsGET = cfRoute.GET;
  rolesPOST = (await import("@/app/api/roles/route")).POST;
  usersPOST = (await import("@/app/api/users/route")).POST;
  const whRoute = await import("@/app/api/warehouses/route");
  warehousesGET = whRoute.GET;
  warehousesPOST = whRoute.POST;
  warehousesDELETE = whRoute.DELETE;
  const prodRoute = await import("@/app/api/products/route");
  productsGET = prodRoute.GET;
  productsPOST = prodRoute.POST;
  const varRoute = await import("@/app/api/products/[id]/variants/route");
  variantsPOST = varRoute.POST;
  variantsGET = varRoute.GET;
  const batchRoute = await import("@/app/api/products/[id]/batches/route");
  batchesPOST = batchRoute.POST;
  batchesGET = batchRoute.GET;
  const custRoute = await import("@/app/api/customers/route");
  customersPOST = custRoute.POST;
  customersGET = custRoute.GET;
  customerPATCH = (await import("@/app/api/customers/[id]/route")).PATCH;
  salesPOST = (await import("@/app/api/sales/route")).POST;
  const instRoute = await import("@/app/api/sales/[id]/installments/route");
  installmentsGET = instRoute.GET;
  installmentsPATCH = instRoute.PATCH;
  returnsPOST = (await import("@/app/api/sales/[id]/returns/route")).POST;
  const trRoute = await import("@/app/api/treasury/route");
  treasuryGET = trRoute.GET;
  treasuryPOST = trRoute.POST;
  const aiRoute = await import("@/app/api/ai/ask/route");
  aiAskGET = aiRoute.GET;
  aiAskPOST = aiRoute.POST;
  billingPOST = (await import("@/app/api/billing/route")).POST;
  productPATCH = (await import("@/app/api/products/[id]/route")).PATCH;
  dashboardStatsGET = (await import("@/app/api/dashboard/stats/route")).GET;
  searchGET = (await import("@/app/api/search/route")).GET;
  reportsSummaryGET = (await import("@/app/api/reports/summary/route")).GET;
  suppliersPOST = (await import("@/app/api/suppliers/route")).POST;
  supplierPATCH = (await import("@/app/api/suppliers/[id]/route")).PATCH;
  const supRetRoute = await import("@/app/api/suppliers/[id]/returns/route");
  supplierReturnsGET = supRetRoute.GET;
  supplierReturnsPOST = supRetRoute.POST;
  const sqRoute = await import("@/app/api/sales/quotes/route");
  salesQuotesGET = sqRoute.GET;
  salesQuotesPOST = sqRoute.POST;
  salesQuoteConvertPOST = (await import("@/app/api/sales/quotes/[id]/convert/route")).POST;
  batchesExpiringGET = (await import("@/app/api/products/batches/expiring/route")).GET;
  expensesPOST = (await import("@/app/api/expenses/route")).POST;
  supplierPaymentsPOST = (await import("@/app/api/suppliers/[id]/payments/route")).POST;
  backupGET = (await import("@/app/api/backup/route")).GET;
  cronMaintenancePOST = (await import("@/app/api/cron/maintenance/route")).POST;
  const ciRoute = await import("@/app/api/customers/[id]/interactions/route");
  customerInteractionsGET = ciRoute.GET;
  customerInteractionsPOST = ciRoute.POST;
  salePATCH = (await import("@/app/api/sales/[id]/route")).PATCH;
  warehouseTransferPOST = (await import("@/app/api/warehouses/transfer/route")).POST;
  exportModuleGET = (await import("@/app/api/export/[module]/route")).GET;
  const apRoute = await import("@/app/api/admin/plans/route");
  adminPlansGET = apRoute.GET;
  adminPlansPATCH = apRoute.PATCH;
  salePdfGET = (await import("@/app/api/sales/[id]/pdf/route")).GET;
  saleSendEmailPOST = (await import("@/app/api/sales/[id]/send-email/route")).POST;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Smart ERP Multi-Business Platform — Phases 1-6 End-to-End Verification", () => {
  let groceryTenantId = "";
  let groceryOwnerId = "";
  let apparelTenantId = "";
  let apparelOwnerId = "";
  let limitedCashierId = "";
  let milkProductId = "";
  let jacketProductId = "";
  let altJacketProductId = "";
  let groceryCustomerId = "";
  let installmentSaleId = "";
  let groceryPosRegisterId = "";
  let grocerySafeRegisterId = "";

  it("1. Maps canonical SaaS tiers (FREE/SILVER/GOLD) & resolves vertical default modules cleanly", () => {
    expect(toInternalPlanCode("FREE")).toBe("STARTER");
    expect(toInternalPlanCode("SILVER")).toBe("PRO");
    expect(toInternalPlanCode("GOLD")).toBe("BUSINESS");
    expect(normalizePlanCode("BUSINESS")).toBe("GOLD");

    const grocery = getBusinessVertical("grocery");
    expect(grocery.defaultModules).toContain("pos");
    expect(grocery.defaultModules).toContain("inventory");
    expect(grocery.defaultModules).not.toContain("repairs");

    // FREE plan strips ai_assistant even if requested via override
    const freeModules = resolveEffectiveModules("grocery", "STARTER", [
      { moduleKey: "ai_assistant", enabled: true },
    ]);
    expect(freeModules).not.toContain("ai_assistant");

    // 10-role RBAC checks: SALESPERSON cannot view profits; ACCOUNTANT can
    expect(hasPermission("SALESPERSON", "profits.view")).toBe(false);
    expect(hasPermission("ACCOUNTANT", "profits.view")).toBe(true);
    expect(hasPermission("OWNER", "roles.manage")).toBe(true);
  });

  it("2. Onboards 2 distinct business verticals (Grocery GOLD & Apparel FREE) with isolated modules & custom fields", async () => {
    // Onboard Grocery Tenant
    const obA = await onboardingPOST(
      jsonReq("http://localhost/api/onboarding", "POST", {
        ownerName: "Karim Grocery",
        email: "karim@freshmart.dz",
        password: "Password123",
        shopName: "FreshMart Supermarket",
        businessTypeCode: "grocery",
        currency: "DZD",
      }),
    );
    expect(obA.status).toBe(201);
    const dataA = await obA.json();
    groceryTenantId = dataA.tenant.id;
    groceryOwnerId = dataA.user.id;
    expect(dataA.tenant.businessTypeCode).toBe("grocery");

    // Upgrade Grocery tenant to BUSINESS (GOLD) so AI & unlimited custom roles are active
    await prisma.tenant.update({
      where: { id: groceryTenantId },
      data: { planCode: "BUSINESS", subscriptionStatus: "ACTIVE" },
    });

    // Onboard Apparel Tenant (stays on STARTER/FREE plan)
    const obB = await onboardingPOST(
      jsonReq("http://localhost/api/onboarding", "POST", {
        ownerName: "Lina Fashion",
        email: "lina@modestyle.dz",
        password: "Password123",
        shopName: "ModeStyle Apparel",
        businessTypeCode: "apparel",
        currency: "DZD",
      }),
    );
    expect(obB.status).toBe(201);
    const dataB = await obB.json();
    apparelTenantId = dataB.tenant.id;
    apparelOwnerId = dataB.user.id;
    await prisma.tenant.update({
      where: { id: apparelTenantId },
      data: { planCode: "STARTER", subscriptionStatus: "ACTIVE" },
    });

    // Verify Grocery default modules hide repairs & allow enabling ai_assistant on GOLD
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };
    const modResA = await modulesGET();
    const modJsonA = await modResA.json();
    expect(modJsonA.effectiveModules).not.toContain("repairs");
    expect(modJsonA.effectiveModules).toContain("pos");
    expect(modJsonA.effectiveModules).toContain("ai_assistant");

    // Create a custom field on Grocery tenant
    const cfRes = await customFieldsPOST(
      jsonReq("http://localhost/api/tenant/custom-fields", "POST", {
        entityType: "product",
        fieldKey: "aisle_no",
        label: "رقم الممر",
        fieldType: "text",
      }),
    );
    expect(cfRes.status).toBe(201);

    // Switch to Apparel (FREE) tenant: enabling ai_assistant MUST fail with 403, and calling /api/ai/ask MUST fail with 403!
    mockSession.current = {
      user: { id: apparelOwnerId, email: "lina@modestyle.dz", role: "OWNER", name: "Lina", tenantId: apparelTenantId },
    };
    const enableAiFail = await modulesPATCH(
      jsonReq("http://localhost/api/tenant/modules", "PATCH", { moduleKey: "ai_assistant", enabled: true }),
    );
    expect(enableAiFail.status).toBe(403);

    const directAiFail = await aiAskPOST(jsonReq("http://localhost/api/ai/ask", "POST", { prompt: "financial summary" }));
    expect(directAiFail.status).toBe(403);

    // Apparel tenant must NOT see Grocery's custom fields
    const cfB = await customFieldsGET(new NextRequest("http://localhost/api/tenant/custom-fields"));
    const cfBJson = await cfB.json();
    expect(cfBJson.data.length).toBe(0);
  });

  it("3. Enforces Custom Roles & server-side permission boundaries (hides profits & debts from unauthorized user)", async () => {
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };

    // Create a custom role that can view treasury & ask AI, but CANNOT view profits or debts
    const roleRes = await rolesPOST(
      jsonReq("http://localhost/api/roles", "POST", {
        name: "Front-Desk Assistant",
        description: "POS & treasury view only, no profit or debt visibility",
        permissions: ["dashboard.view", "sales.view", "sales.create", "treasury.view", "ai.use", "inventory.view"],
      }),
    );
    expect(roleRes.status).toBe(201);
    const customRoleId = (await roleRes.json()).role.id;

    // Create a user with OWNER base role OVERRIDDEN by this restrictive customRoleId
    const userRes = await usersPOST(
      jsonReq("http://localhost/api/users", "POST", {
        name: "Sami FrontDesk",
        email: "sami@freshmart.dz",
        password: "Password123",
        role: "CASHIER",
        customRoleId,
      }),
    );
    expect(userRes.status).toBe(201);
    limitedCashierId = (await userRes.json()).user.id;

    // Switch session to Sami (limited custom role)
    mockSession.current = {
      user: { id: limitedCashierId, email: "sami@freshmart.dz", role: "CASHIER", name: "Sami", tenantId: groceryTenantId },
    };

    // Treasury must hide accountingNetProfit & totalCogs
    const trRes = await treasuryGET();
    expect(trRes.status).toBe(200);
    const trJson = await trRes.json();
    expect(trJson.summary.canViewProfits).toBe(false);
    expect(trJson.summary.accountingNetProfit).toBeNull();
    expect(trJson.summary.totalCogs).toBeNull();

    // AI Assistant MUST deny profit & debt queries for Sami!
    const aiProfitDeny = await aiAskPOST(
      jsonReq("http://localhost/api/ai/ask", "POST", { prompt: "ما هي أكثر المنتجات ربحاً هذا الشهر؟" }),
    );
    expect(aiProfitDeny.status).toBe(200);
    const aiProfitJson = await aiProfitDeny.json();
    expect(aiProfitJson.result.denied).toBe(true);
    expect(aiProfitJson.result.requiredPermission).toBe("profits.view");

    const aiDebtDeny = await aiAskPOST(
      jsonReq("http://localhost/api/ai/ask", "POST", { prompt: "كم تبلغ الديون المستحقة عند العملاء؟" }),
    );
    expect(aiDebtDeny.status).toBe(200);
    const aiDebtJson = await aiDebtDeny.json();
    expect(aiDebtJson.result.denied).toBe(true);
    expect(aiDebtJson.result.requiredPermission).toBe("debts.view");
  });

  it("4. Phase 2: Warehouses, Apparel Variants, Grocery Batches/Expiry, Negative-Stock Policy, Installments & Returns/Exchanges", async () => {
    // --- Grocery tenant: Warehouses & Batches ---
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };
    const whListRes = await warehousesGET();
    const whList = (await whListRes.json()).data;
    expect(whList.length).toBeGreaterThanOrEqual(1);
    const defaultWh = whList.find((w: { isDefault: boolean }) => w.isDefault);
    expect(defaultWh).toBeTruthy();

    // Cannot delete default warehouse
    const delDefault = await warehousesDELETE(new NextRequest(`http://localhost/api/warehouses?id=${defaultWh.id}`, { method: "DELETE" }));
    expect(delDefault.status).toBe(400);

    // Create secondary Cold Storage warehouse
    const whNewRes = await warehousesPOST(
      jsonReq("http://localhost/api/warehouses", "POST", { name: "غرفة التبريد", code: "COLD-01", branchName: "Main" }),
    );
    expect(whNewRes.status).toBe(201);
    const coldWhId = (await whNewRes.json()).warehouse.id;

    // Create grocery product (Milk) with qty 0, then add expiring batch
    const prodA = await productsPOST(
      jsonReq("http://localhost/api/products", "POST", {
        name: "حليب طازج 1 لتر",
        sku: "GRO-MILK-01",
        category: "dairy",
        unit: "L",
        costPrice: 100,
        sellPrice: 160,
        wholesalePrice: 135,
        quantity: 0,
        minStock: 15,
      }),
    );
    expect(prodA.status).toBe(201);
    milkProductId = (await prodA.json()).product.id;

    const tenDaysFromNow = new Date(Date.now() + 10 * 86_400_000).toISOString();
    const batchRes = await batchesPOST(
      jsonReq(`http://localhost/api/products/${milkProductId}/batches`, "POST", {
        batchNumber: "LOT-2026-A1",
        warehouseId: coldWhId,
        expiryDate: tenDaysFromNow,
        quantity: 10,
        unitCost: 110,
      }),
      { params: Promise.resolve({ id: milkProductId }) },
    );
    expect(batchRes.status).toBe(201);

    const batchesList = await (
      await batchesGET(new NextRequest(`http://localhost/api/products/${milkProductId}/batches`), {
        params: Promise.resolve({ id: milkProductId }),
      })
    ).json();
    expect(batchesList.data[0].isExpiringSoon).toBe(true);

    const prodsList = await (await productsGET(new NextRequest("http://localhost/api/products"))).json();
    expect(prodsList.expiringBatchesCount).toBeGreaterThanOrEqual(1);

    // Create a dead-stock item (old updatedAt / zero sales) so AI can detect it later
    await productsPOST(
      jsonReq("http://localhost/api/products", "POST", {
        name: "عسل جبلي نادر",
        sku: "GRO-HONEY-99",
        category: "pantry",
        costPrice: 2000,
        sellPrice: 3200,
        quantity: 8,
        minStock: 2,
      }),
    );

    // Negative stock blocked by default (milk has qty 10, trying to sell 15)
    const custRes = await customersPOST(
      jsonReq("http://localhost/api/customers", "POST", { name: "أمين الزبون", phone: "0550112233" }),
    );
    expect(custRes.status).toBe(201);
    groceryCustomerId = (await custRes.json()).customer.id;

    const negBlocked = await salesPOST(
      jsonReq("http://localhost/api/sales", "POST", {
        customerId: groceryCustomerId,
        items: [{ productId: milkProductId, name: "حليب طازج 1 لتر", quantity: 15, unitPrice: 160 }],
        paymentMethod: "cash",
        amountPaid: 2400,
      }),
    );
    expect(negBlocked.status).toBe(422);

    // Create an Installment Sale (5 units * 160 = 800 DZD, paid 200 upfront, 3 installments -> remaining 600)
    const instSaleRes = await salesPOST(
      jsonReq("http://localhost/api/sales", "POST", {
        customerId: groceryCustomerId,
        saleType: "WHOLESALE",
        items: [{ productId: milkProductId, name: "حليب طازج 1 لتر", quantity: 5, unitPrice: 160 }],
        paymentMethod: "cash",
        amountPaid: 200,
        installmentsCount: 3,
      }),
    );
    expect(instSaleRes.status).toBe(201);
    const instSaleData = await instSaleRes.json();
    installmentSaleId = instSaleData.sale.id;
    expect(instSaleData.sale.status).toBe("PENDING");
    expect(instSaleData.sale.invoiceNumber.startsWith("INV-")).toBe(true);

    // Verify 3 installment rows created & pay installment #1
    const instList = (
      await (
        await installmentsGET(new NextRequest(`http://localhost/api/sales/${installmentSaleId}/installments`), {
          params: Promise.resolve({ id: installmentSaleId }),
        })
      ).json()
    ).data;
    expect(instList.length).toBe(3);

    const payInst1 = await installmentsPATCH(
      jsonReq(`http://localhost/api/sales/${installmentSaleId}/installments`, "PATCH", {
        installmentId: instList[0].id,
        amount: instList[0].amount,
      }),
      { params: Promise.resolve({ id: installmentSaleId }) },
    );
    expect(payInst1.status).toBe(200);
    const payInst1Json = await payInst1.json();
    expect(payInst1Json.installment.status).toBe("PAID");
    expect(payInst1Json.sale.amountPaid).toBe(200 + instList[0].amount);

    // Enable negative stock policy on tenant & verify selling more than stock now succeeds
    await tenantPATCH(jsonReq("http://localhost/api/tenant", "PATCH", { allowNegativeStock: true }));
    const negAllowed = await salesPOST(
      jsonReq("http://localhost/api/sales", "POST", {
        customerId: groceryCustomerId,
        items: [{ productId: milkProductId, name: "حليب طازج 1 لتر", quantity: 8, unitPrice: 160 }],
        paymentMethod: "cash",
        amountPaid: 1280,
      }),
    );
    expect(negAllowed.status).toBe(201);
    const milkAfterNeg = await prisma.product.findUnique({ where: { id: milkProductId } });
    expect(milkAfterNeg?.quantity).toBe(-3); // 10 - 5 - 8 = -3

    // --- Apparel tenant: Variants + Partial Return & Exchange ---
    mockSession.current = {
      user: { id: apparelOwnerId, email: "lina@modestyle.dz", role: "OWNER", name: "Lina", tenantId: apparelTenantId },
    };
    const pApp1 = await productsPOST(
      jsonReq("http://localhost/api/products", "POST", {
        name: "سترة شتوية كلاسيك",
        sku: "APP-JKT-01",
        category: "outerwear",
        costPrice: 3500,
        sellPrice: 6500,
        quantity: 0,
      }),
    );
    jacketProductId = (await pApp1.json()).product.id;

    const pApp2 = await productsPOST(
      jsonReq("http://localhost/api/products", "POST", {
        name: "معطف صوفي فاخر",
        sku: "APP-COAT-02",
        category: "outerwear",
        costPrice: 4000,
        sellPrice: 6500,
        quantity: 4,
      }),
    );
    altJacketProductId = (await pApp2.json()).product.id;

    // Add 2 variants -> parent Product.quantity automatically syncs to 15
    await variantsPOST(
      jsonReq(`http://localhost/api/products/${jacketProductId}/variants`, "POST", {
        sku: "APP-JKT-01-BLK-M",
        color: "Black",
        size: "M",
        quantity: 10,
      }),
      { params: Promise.resolve({ id: jacketProductId }) },
    );
    await variantsPOST(
      jsonReq(`http://localhost/api/products/${jacketProductId}/variants`, "POST", {
        sku: "APP-JKT-01-BLU-L",
        color: "Blue",
        size: "L",
        quantity: 5,
      }),
      { params: Promise.resolve({ id: jacketProductId }) },
    );
    const varList = (
      await (
        await variantsGET(new NextRequest(`http://localhost/api/products/${jacketProductId}/variants`), {
          params: Promise.resolve({ id: jacketProductId }),
        })
      ).json()
    ).data;
    expect(varList.length).toBe(2);
    const parentJacket = await prisma.product.findUnique({ where: { id: jacketProductId } });
    expect(parentJacket?.quantity).toBe(15);

    // Sell 2 jackets -> stock becomes 13, then EXCHANGE 1 jacket for 1 wool coat -> jacket becomes 14, coat becomes 3!
    const apparelSale = await (
      await salesPOST(
        jsonReq("http://localhost/api/sales", "POST", {
          items: [{ productId: jacketProductId, name: "سترة شتوية كلاسيك", quantity: 2, unitPrice: 6500 }],
          paymentMethod: "cash",
          amountPaid: 13000,
        }),
      )
    ).json();
    expect((await prisma.product.findUnique({ where: { id: jacketProductId } }))?.quantity).toBe(13);

    const exchRes = await returnsPOST(
      jsonReq(`http://localhost/api/sales/${apparelSale.sale.id}/returns`, "POST", {
        type: "EXCHANGE",
        reason: "الزبون طلب مقاسًا وموديلًا مختلفًا",
        items: [{ productId: jacketProductId, name: "سترة شتوية كلاسيك", quantity: 1, unitPrice: 6500 }],
        exchangeItem: { productId: altJacketProductId, quantity: 1 },
      }),
      { params: Promise.resolve({ id: apparelSale.sale.id }) },
    );
    expect(exchRes.status).toBe(201);
    expect((await prisma.product.findUnique({ where: { id: jacketProductId } }))?.quantity).toBe(14);
    expect((await prisma.product.findUnique({ where: { id: altJacketProductId } }))?.quantity).toBe(3);

    // Cross-tenant security check: Apparel owner CANNOT access Grocery warehouse or installment sale
    const crossWhDel = await warehousesDELETE(new NextRequest(`http://localhost/api/warehouses?id=${coldWhId}`, { method: "DELETE" }));
    expect(crossWhDel.status).toBe(404);
    const crossInst = await installmentsGET(new NextRequest(`http://localhost/api/sales/${installmentSaleId}/installments`), {
      params: Promise.resolve({ id: installmentSaleId }),
    });
    expect(crossInst.status).toBe(404);
  });

  it("5. Phase 3: Multi-Register Treasury transfers, overdraft guard & 3-way Financial Separation", async () => {
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };

    const initialTr = await (await treasuryGET()).json();
    expect(initialTr.registers.length).toBeGreaterThanOrEqual(1);
    groceryPosRegisterId = initialTr.registers[0].id;

    // Create Main Safe with 50,000 DZD opening balance
    const safeRes = await treasuryPOST(
      jsonReq("http://localhost/api/treasury", "POST", {
        action: "create_register",
        name: "الخزينة الرئيسية",
        type: "SAFE",
        branchName: "Main",
        openingBalance: 50000,
      }),
    );
    expect(safeRes.status).toBe(201);
    grocerySafeRegisterId = (await safeRes.json()).register.id;

    // Deposit 10,000 into Safe -> 60,000
    const depRes = await treasuryPOST(
      jsonReq("http://localhost/api/treasury", "POST", {
        action: "transaction",
        registerId: grocerySafeRegisterId,
        type: "DEPOSIT",
        amount: 10000,
        notes: "تمويل إضافي",
      }),
    );
    expect(depRes.status).toBe(201);
    expect((await depRes.json()).transaction.balanceAfter).toBe(60000);

    // Transfer 25,000 from Safe to POS -> Safe = 35,000, POS = 25,000
    const trfRes = await treasuryPOST(
      jsonReq("http://localhost/api/treasury", "POST", {
        action: "transaction",
        registerId: grocerySafeRegisterId,
        toRegisterId: groceryPosRegisterId,
        type: "TRANSFER",
        amount: 25000,
        notes: "تزويد صندوق الكاشير",
      }),
    );
    expect(trfRes.status).toBe(201);

    // Overdraft must be rejected (422)
    const overdraft = await treasuryPOST(
      jsonReq("http://localhost/api/treasury", "POST", {
        action: "transaction",
        registerId: grocerySafeRegisterId,
        type: "WITHDRAWAL",
        amount: 999999,
      }),
    );
    expect(overdraft.status).toBe(422);

    // Verify Owner sees strict 3-way separation: Billed Sales vs Cashflow vs Accounting Net Profit
    const afterTr = await (await treasuryGET()).json();
    expect(afterTr.summary.canViewProfits).toBe(true);
    // 50,000 safe + 10,000 deposit + 1,680 cash collected from Test 4 sales/installments = 61,680
    expect(afterTr.summary.totalLiquidity).toBe(61680);
    expect(afterTr.summary.totalBilledRevenue).toBeGreaterThan(0);
    expect(typeof afterTr.summary.accountingNetProfit).toBe("number");
    // Billed revenue (800 + 1280 = 2080) must differ from cashflow & net accounting profit
    expect(afterTr.summary.accountingNetProfit).not.toBe(afterTr.summary.totalBilledRevenue);
  });

  it("6. Phase 4 & 5: AI Business Assistant (AR/FR/EN intents, Zero Cross-Tenant Leak) & FREE/SILVER/GOLD Billing", async () => {
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };

    // Proactive AI insights endpoint
    const insightsRes = await aiAskGET();
    expect(insightsRes.status).toBe(200);
    const insightsJson = await insightsRes.json();
    expect(insightsJson.insights.reorder.intent).toBe("reorder_suggestions");
    expect(insightsJson.insights.deadStock.intent).toBe("dead_stock");

    // Natural language Arabic query: Top profitable products (must include Milk, NEVER Apparel's Jacket!)
    const profitQ = await (
      await aiAskPOST(
        jsonReq("http://localhost/api/ai/ask", "POST", { prompt: "ما هي أكثر المنتجات ربحاً هذا الشهر؟" }),
      )
    ).json();
    expect(profitQ.result.intent).toBe("top_profitable_products");
    expect(profitQ.result.denied).toBeFalsy();
    const allProfitText = JSON.stringify(profitQ.result);
    expect(allProfitText).toContain("حليب طازج");
    expect(allProfitText).not.toContain("سترة شتوية"); // Zero cross-tenant leak!

    // Natural language query: Customer debts (must report remaining balance on installmentSale)
    const debtQ = await (
      await aiAskPOST(
        jsonReq("http://localhost/api/ai/ask", "POST", { prompt: "كم تبلغ الديون المستحقة عند العملاء؟" }),
      )
    ).json();
    expect(debtQ.result.intent).toBe("customer_debts");
    expect(JSON.stringify(debtQ.result)).toContain("أمين الزبون");

    // Verify AI Query Log recorded prompts
    const logs = await prisma.aiQueryLog.findMany({ where: { tenantId: groceryTenantId } });
    expect(logs.length).toBeGreaterThanOrEqual(2);

    // Phase 5: Billing accepts canonical "SILVER" tier alias & maps cleanly to PRO (3500 DZD)
    mockSession.current = {
      user: { id: apparelOwnerId, email: "lina@modestyle.dz", role: "OWNER", name: "Lina", tenantId: apparelTenantId },
    };
    const subRes = await billingPOST(
      jsonReq("http://localhost/api/billing", "POST", {
        planCode: "SILVER",
        billingCycle: "MONTHLY",
        paymentMethod: "baridimob",
        proofReference: "BM-SILVER-998877",
      }),
    );
    expect(subRes.status).toBe(201);
    const subJson = await subRes.json();
    expect(subJson.invoice.planCode).toBe("PRO");
    expect(subJson.invoice.amount).toBe(3500);
  });

  it("7. Wave 2.2: Product ERP PATCH (unit/wholesale/customValues), Restaurant Table POS, RBAC Dashboard Analytics & Expanded Global Search Isolation", async () => {
    // 1. Update Grocery milk product with unit, wholesalePrice, and customValuesJson
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };
    const patchProd = await productPATCH(
      jsonReq(`http://localhost/api/products/${milkProductId}`, "PATCH", {
        unit: "liter",
        wholesalePrice: 140,
        customValuesJson: JSON.stringify({ aisle_no: "B-12" }),
      }),
      { params: Promise.resolve({ id: milkProductId }) },
    );
    expect(patchProd.status).toBe(200);
    const patchedJson = await patchProd.json();
    expect(patchedJson.product.unit).toBe("liter");
    expect(patchedJson.product.wholesalePrice).toBe(140);
    expect(patchedJson.product.customValuesJson).toContain("B-12");

    // 2. Restaurant DINE_IN + tableNumber sale persistence
    const dineInSale = await salesPOST(
      jsonReq("http://localhost/api/sales", "POST", {
        items: [{ name: "وجبة غداء كاملة", quantity: 2, unitPrice: 950 }],
        paymentMethod: "cash",
        amountPaid: 1900,
        saleType: "RETAIL",
        orderMode: "DINE_IN",
        tableNumber: "T-07",
      }),
    );
    expect(dineInSale.status).toBe(201);
    const dineInJson = await dineInSale.json();
    expect(dineInJson.sale.orderMode).toBe("DINE_IN");
    expect(dineInJson.sale.tableNumber).toBe("T-07");

    // 3. Executive Dashboard Stats as Owner -> period deltas, liquidity, expiring batches, branch/employee perf, profits visible
    const ownerDash = await (await dashboardStatsGET()).json();
    expect(ownerDash.canViewProfits).toBe(true);
    expect(ownerDash.canViewDebts).toBe(true);
    expect(typeof ownerDash.profit).toBe("number");
    expect(typeof ownerDash.revenueGrowthPct).toBe("number");
    // 61,680 + 1,900 cash dine-in sale = 63,580
    expect(ownerDash.treasuryLiquidity).toBe(63580);
    expect(ownerDash.expiringBatchesCount).toBeGreaterThanOrEqual(1);
    expect(ownerDash.branchPerformance.length).toBeGreaterThanOrEqual(1);
    expect(ownerDash.employeePerformance.length).toBeGreaterThanOrEqual(1);

    // 4. Dashboard Stats as limited Custom Role user (Sami) -> profits & debts MUST be null!
    mockSession.current = {
      user: { id: limitedCashierId, email: "sami@freshmart.dz", role: "CASHIER", name: "Sami", tenantId: groceryTenantId },
    };
    const samiDash = await (await dashboardStatsGET()).json();
    expect(samiDash.canViewProfits).toBe(false);
    expect(samiDash.profit).toBeNull();
    expect(samiDash.cogsMonth).toBeNull();
    expect(samiDash.canViewDebts).toBe(false);
    expect(samiDash.customerReceivables).toBeNull();

    // 5. Expanded Global Search returns Grocery's warehouse & safe, and leaks ZERO to Apparel tenant
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };
    const searchWh = await (await searchGET(new NextRequest("http://localhost/api/search?q=%D8%A7%D9%84%D8%AA%D8%A8%D8%B1%D9%8A%D8%AF"))).json();
    expect(searchWh.warehouses.length).toBeGreaterThanOrEqual(1);
    const searchSafe = await (await searchGET(new NextRequest("http://localhost/api/search?q=%D8%A7%D9%84%D8%AE%D8%B2%D9%8A%D9%86%D8%A9"))).json();
    expect(searchSafe.cashRegisters.length).toBeGreaterThanOrEqual(1);

    mockSession.current = {
      user: { id: apparelOwnerId, email: "lina@modestyle.dz", role: "OWNER", name: "Lina", tenantId: apparelTenantId },
    };
    const crossSearchWh = await (await searchGET(new NextRequest("http://localhost/api/search?q=%D8%A7%D9%84%D8%AA%D8%A8%D8%B1%D9%8A%D8%AF"))).json();
    expect(crossSearchWh.warehouses.length).toBe(0);
    const crossSearchSafe = await (await searchGET(new NextRequest("http://localhost/api/search?q=%D8%A7%D9%84%D8%AE%D8%B2%D9%8A%D9%86%D8%A9"))).json();
    expect(crossSearchSafe.cashRegisters.length).toBe(0);
  });

  it("8. Wave 2.3: CRM Customer Segments & Custom Fields + Reports Dead Stock, Period Comparison & Profit RBAC", async () => {
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };

    // 1. Create VIP customer with customValuesJson, filter by segment=VIP, then PATCH to WHOLESALE
    const vipRes = await customersPOST(
      jsonReq("http://localhost/api/customers", "POST", {
        name: "شركة النور للتوزيع",
        phone: "0661998877",
        segment: "VIP",
        customValuesJson: JSON.stringify({ tax_id: "NIF-2026-009" }),
      }),
    );
    expect(vipRes.status).toBe(201);
    const vipCustomer = (await vipRes.json()).customer;
    expect(vipCustomer.segment).toBe("VIP");
    expect(vipCustomer.customValuesJson).toContain("NIF-2026-009");

    const vipList = await (await customersGET(new NextRequest("http://localhost/api/customers?segment=VIP"))).json();
    expect(vipList.data.some((c: { id: string }) => c.id === vipCustomer.id)).toBe(true);

    const patchCust = await customerPATCH(
      jsonReq(`http://localhost/api/customers/${vipCustomer.id}`, "PATCH", { segment: "WHOLESALE" }),
      { params: Promise.resolve({ id: vipCustomer.id }) },
    );
    expect(patchCust.status).toBe(200);
    expect((await patchCust.json()).customer.segment).toBe("WHOLESALE");

    // 2. Reports Summary as Owner -> includes comparison, deadStock (Honey), branchPerformance & profits
    const repOwner = await (await reportsSummaryGET(new NextRequest("http://localhost/api/reports/summary"))).json();
    expect(repOwner.summary.canViewProfits).toBe(true);
    expect(typeof repOwner.summary.netProfit).toBe("number");
    expect(typeof repOwner.comparison.revenueDeltaPct).toBe("number");
    expect(repOwner.deadStock.some((d: { sku: string }) => d.sku === "GRO-HONEY-99")).toBe(true);
    expect(repOwner.deadStockCapital).toBeGreaterThanOrEqual(16000);
    expect(repOwner.branchPerformance.length).toBeGreaterThanOrEqual(1);

    // 3. Reports Summary for user with reports.view ONLY (no profits.view) -> profits MUST be null!
    const repOnlyRole = await (
      await rolesPOST(
        jsonReq("http://localhost/api/roles", "POST", {
          name: "Ops Reporter",
          permissions: ["dashboard.view", "reports.view"],
        }),
      )
    ).json();
    const opsUser = await (
      await usersPOST(
        jsonReq("http://localhost/api/users", "POST", {
          name: "Nadia Ops",
          email: "nadia@freshmart.dz",
          password: "Password123",
          role: "VIEWER",
          customRoleId: repOnlyRole.role.id,
        }),
      )
    ).json();

    mockSession.current = {
      user: { id: opsUser.user.id, email: "nadia@freshmart.dz", role: "VIEWER", name: "Nadia", tenantId: groceryTenantId },
    };
    const repLimited = await (await reportsSummaryGET(new NextRequest("http://localhost/api/reports/summary"))).json();
    expect(repLimited.summary.canViewProfits).toBe(false);
    expect(repLimited.summary.netProfit).toBeNull();
    expect(repLimited.summary.cogs).toBeNull();
    if (repLimited.topProducts.length > 0) {
      expect(repLimited.topProducts[0].profit).toBeNull();
    }
  });

  it("9. Wave 2.4: Supplier Ratings, Atomic Supplier Returns & Commercial Sales Quotations (Zero-Deduction -> 1-Click Conversion)", async () => {
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };

    // 1. Create Supplier with rating 4, PATCH rating to 5, seed payable balance of 10,000 DZD
    const supCreateRes = await suppliersPOST(
      jsonReq("http://localhost/api/suppliers", "POST", {
        name: "موزع الألبان الوطني",
        phone: "0550778899",
        rating: 4,
      }),
    );
    expect(supCreateRes.status).toBe(201);
    const createdSup = (await supCreateRes.json()).supplier;
    expect(createdSup.rating).toBe(4);

    const supPatchRes = await supplierPATCH(
      jsonReq(`http://localhost/api/suppliers/${createdSup.id}`, "PATCH", { rating: 5 }),
      { params: Promise.resolve({ id: createdSup.id }) },
    );
    expect(supPatchRes.status).toBe(200);
    expect((await supPatchRes.json()).supplier.rating).toBe(5);

    await prisma.supplier.update({ where: { id: createdSup.id }, data: { balance: 10000 } });

    // Create a dedicated product with stock = 10, costPrice = 1200, sellPrice = 2000
    const prodRes = await productsPOST(
      jsonReq("http://localhost/api/products", "POST", {
        name: "جبن طبيعي فاخر",
        sku: "GRO-CHS-24",
        category: "dairy",
        costPrice: 1200,
        sellPrice: 2000,
        quantity: 10,
        minStock: 2,
      }),
    );
    expect(prodRes.status).toBe(201);
    const cheeseProd = (await prodRes.json()).product;

    // 2. Atomic Supplier Return of 3 units -> stock 10 -> 7, supplier balance 10000 -> 6400
    const sretRes = await supplierReturnsPOST(
      jsonReq(`http://localhost/api/suppliers/${createdSup.id}/returns`, "POST", {
        productId: cheeseProd.id,
        quantity: 3,
        unitCost: 1200,
        reason: "عبوات منتفخة عند الاستلام",
      }),
      { params: Promise.resolve({ id: createdSup.id }) },
    );
    expect(sretRes.status).toBe(201);
    const sretJson = await sretRes.json();
    expect(sretJson.record.returnNumber.startsWith("SRET-")).toBe(true);
    expect(sretJson.record.totalAmount).toBe(3600);
    expect(sretJson.supplier.balance).toBe(6400);
    expect(sretJson.productAfterQty).toBe(7);

    const cheeseAfterReturn = await prisma.product.findUnique({ where: { id: cheeseProd.id } });
    expect(cheeseAfterReturn?.quantity).toBe(7);

    const supRetList = await (
      await supplierReturnsGET(new NextRequest(`http://localhost/api/suppliers/${createdSup.id}/returns`), {
        params: Promise.resolve({ id: createdSup.id }),
      })
    ).json();
    expect(supRetList.data.length).toBe(1);

    // Insufficient stock return must fail with 422
    const overRet = await supplierReturnsPOST(
      jsonReq(`http://localhost/api/suppliers/${createdSup.id}/returns`, "POST", {
        productId: cheeseProd.id,
        quantity: 50,
        reason: "كمية زائدة عن المخزون",
      }),
      { params: Promise.resolve({ id: createdSup.id }) },
    );
    expect(overRet.status).toBe(422);

    // 3. Commercial Sales Quotation -> MUST NOT deduct stock!
    const quoteRes = await salesQuotesPOST(
      jsonReq("http://localhost/api/sales/quotes", "POST", {
        customerId: groceryCustomerId,
        saleType: "WHOLESALE",
        discount: 0,
        tax: 0,
        items: [{ productId: cheeseProd.id, name: cheeseProd.name, quantity: 4, unitPrice: 2000 }],
        notes: "عرض سعر جملة صالح 15 يوماً",
      }),
    );
    expect(quoteRes.status).toBe(201);
    const quoteJson = await quoteRes.json();
    expect(quoteJson.quoteNumber.startsWith("QUO-")).toBe(true);
    expect(quoteJson.status).toBe("DRAFT");
    expect(quoteJson.total).toBe(8000);

    // Stock MUST remain 7 after creating quote!
    expect((await prisma.product.findUnique({ where: { id: cheeseProd.id } }))?.quantity).toBe(7);

    const quotesList = await (await salesQuotesGET(new NextRequest("http://localhost/api/sales/quotes"))).json();
    expect(quotesList.data.some((q: { id: string }) => q.id === quoteJson.id)).toBe(true);

    // 4. 1-Click Quote -> Sale Conversion: deducts stock ONCE (7 -> 3) and marks quote CONVERTED
    const convRes = await salesQuoteConvertPOST(
      jsonReq(`http://localhost/api/sales/quotes/${quoteJson.id}/convert`, "POST", { paymentMethod: "cash" }),
      { params: Promise.resolve({ id: quoteJson.id }) },
    );
    expect(convRes.status).toBe(201);
    const convJson = await convRes.json();
    expect(convJson.sale.total).toBe(8000);
    expect(convJson.quote.status).toBe("CONVERTED");
    expect(convJson.quote.convertedSaleId).toBe(convJson.sale.id);
    expect((await prisma.product.findUnique({ where: { id: cheeseProd.id } }))?.quantity).toBe(3);

    // Double-conversion guard -> HTTP 409, stock stays 3!
    const doubleConv = await salesQuoteConvertPOST(
      jsonReq(`http://localhost/api/sales/quotes/${quoteJson.id}/convert`, "POST", { paymentMethod: "cash" }),
      { params: Promise.resolve({ id: quoteJson.id }) },
    );
    expect(doubleConv.status).toBe(409);
    expect((await prisma.product.findUnique({ where: { id: cheeseProd.id } }))?.quantity).toBe(3);

    // 5. Cross-tenant isolation check: Apparel owner CANNOT access Grocery supplier returns or quote conversion
    mockSession.current = {
      user: { id: apparelOwnerId, email: "lina@modestyle.dz", role: "OWNER", name: "Lina", tenantId: apparelTenantId },
    };
    const crossRet = await supplierReturnsGET(new NextRequest(`http://localhost/api/suppliers/${createdSup.id}/returns`), {
      params: Promise.resolve({ id: createdSup.id }),
    });
    expect(crossRet.status).toBe(404);
    const crossQuoteConv = await salesQuoteConvertPOST(
      jsonReq(`http://localhost/api/sales/quotes/${quoteJson.id}/convert`, "POST", { paymentMethod: "cash" }),
      { params: Promise.resolve({ id: quoteJson.id }) },
    );
    expect(crossQuoteConv.status).toBe(404);
  });

  it("10. Wave 2.5: Batch Expiry Alerts Dashboard, At-Risk Stock Valuation, Status Filtering & Cross-Tenant Isolation", async () => {
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };

    // Add 1 EXPIRED batch (5 days ago, qty 4, unitCost 150 -> value 600) and 1 OK batch (180 days ahead, qty 6, unitCost 150)
    const fiveDaysAgo = new Date(Date.now() - 5 * 86_400_000).toISOString();
    const sixMonthsAhead = new Date(Date.now() + 180 * 86_400_000).toISOString();

    const expRes = await batchesPOST(
      jsonReq(`http://localhost/api/products/${milkProductId}/batches`, "POST", {
        batchNumber: "LOT-EXPIRED-01",
        expiryDate: fiveDaysAgo,
        quantity: 4,
        unitCost: 150,
      }),
      { params: Promise.resolve({ id: milkProductId }) },
    );
    expect(expRes.status).toBe(201);

    const okRes = await batchesPOST(
      jsonReq(`http://localhost/api/products/${milkProductId}/batches`, "POST", {
        batchNumber: "LOT-FRESH-99",
        expiryDate: sixMonthsAhead,
        quantity: 6,
        unitCost: 150,
      }),
      { params: Promise.resolve({ id: milkProductId }) },
    );
    expect(okRes.status).toBe(201);

    // Query full Batch Expiry dashboard (30d window)
    const allRes = await batchesExpiringGET(new NextRequest("http://localhost/api/products/batches/expiring?days=30"));
    expect(allRes.status).toBe(200);
    const allJson = await allRes.json();
    expect(allJson.summary.expiredCount).toBe(1);
    expect(allJson.summary.expiringSoonCount).toBeGreaterThanOrEqual(1);
    expect(allJson.summary.okCount).toBeGreaterThanOrEqual(1);
    expect(allJson.summary.expiredValue).toBe(600);
    expect(allJson.summary.atRiskValue).toBeGreaterThanOrEqual(1700);
    // Expired batch must be sorted first (lowest daysRemaining)
    expect(allJson.data[0].batchNumber).toBe("LOT-EXPIRED-01");
    expect(allJson.data[0].expiryStatus).toBe("EXPIRED");
    expect(allJson.data[0].daysRemaining).toBeLessThan(0);

    // Status filter: expired only
    const expOnly = await (
      await batchesExpiringGET(new NextRequest("http://localhost/api/products/batches/expiring?days=30&status=expired"))
    ).json();
    expect(expOnly.data.length).toBe(1);
    expect(expOnly.data[0].expiryStatus).toBe("EXPIRED");

    // Cross-tenant check: Apparel tenant MUST see 0 batches from Grocery
    mockSession.current = {
      user: { id: apparelOwnerId, email: "lina@modestyle.dz", role: "OWNER", name: "Lina", tenantId: apparelTenantId },
    };
    const crossBatches = await (
      await batchesExpiringGET(new NextRequest("http://localhost/api/products/batches/expiring?days=30"))
    ).json();
    expect(crossBatches.data.length).toBe(0);
    expect(crossBatches.summary.totalBatches).toBe(0);
  });

  it("11. Wave 2.6: Live Auto-Treasury Cash Sync, ERP Backup Parity, Cron Installment/Batch/Quote Automation & AI New Intents", async () => {
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };

    // 1. Live Auto-Treasury Cash Ledger Sync: Cash Expense (-500) & Cash Supplier Payment (-1500), non-cash card (0 delta)
    const beforeTr = await (await treasuryGET()).json();
    const startLiq = beforeTr.summary.totalLiquidity;

    const expRes = await expensesPOST(
      jsonReq("http://localhost/api/expenses", "POST", {
        title: "فاتورة الكهرباء",
        category: "utilities",
        amount: 500,
      }),
    );
    expect(expRes.status).toBe(201);

    const supRow = await prisma.supplier.findFirst({ where: { tenantId: groceryTenantId } });
    expect(supRow).toBeTruthy();

    // Cash supplier payment deducts 1500 from POS register
    const supPayCash = await supplierPaymentsPOST(
      jsonReq(`http://localhost/api/suppliers/${supRow!.id}/payments`, "POST", {
        amount: 1500,
        paymentMethod: "cash",
        notes: "دفعة نقدية",
      }),
      { params: Promise.resolve({ id: supRow!.id }) },
    );
    expect(supPayCash.status).toBe(201);

    // Non-cash card supplier payment MUST NOT alter POS cash register balance
    const supPayCard = await supplierPaymentsPOST(
      jsonReq(`http://localhost/api/suppliers/${supRow!.id}/payments`, "POST", {
        amount: 700,
        paymentMethod: "card",
        notes: "تحويل بنكي",
      }),
      { params: Promise.resolve({ id: supRow!.id }) },
    );
    expect(supPayCard.status).toBe(201);

    const afterTr = await (await treasuryGET()).json();
    expect(afterTr.summary.totalLiquidity).toBe(startLiq - 2000);
    expect(afterTr.transactions.some((tx: { type: string; direction: string }) => tx.type === "EXPENSE" && tx.direction === "OUT")).toBe(true);
    expect(afterTr.transactions.some((tx: { type: string; direction: string }) => tx.type === "SUPPLIER" && tx.direction === "OUT")).toBe(true);

    // 2. Full Smart ERP Backup Export Parity (strictly tenant-isolated, erpSchemaVersion: 2)
    const bkpRes = await backupGET();
    expect(bkpRes.status).toBe(200);
    const bkpJson = await bkpRes.json();
    expect(bkpJson.version).toBe("0.4.0");
    expect(bkpJson.schemaVersion).toBe(5);
    expect(bkpJson.erpSchemaVersion).toBe(2);
    expect(bkpJson.data.warehouses.length).toBeGreaterThanOrEqual(2);
    expect(bkpJson.data.productBatches.length).toBeGreaterThanOrEqual(3);
    expect(bkpJson.data.saleInstallments.length).toBeGreaterThanOrEqual(3);
    expect(bkpJson.data.salesQuotes.length).toBeGreaterThanOrEqual(1);
    expect(bkpJson.data.cashRegisters.length).toBeGreaterThanOrEqual(2);
    expect(bkpJson.data.cashTransactions.length).toBeGreaterThanOrEqual(5);
    expect(bkpJson.data.supplierReturns.length).toBeGreaterThanOrEqual(1);

    // 3. Seed 1 overdue installment + 1 open quote + 1 expired sales quote, then run Cron Maintenance
    const pastDate = new Date(Date.now() - 3 * 86_400_000);
    const pendingInst = await prisma.saleInstallment.findFirst({
      where: { saleId: installmentSaleId, status: "PENDING" },
    });
    expect(pendingInst).toBeTruthy();
    await prisma.saleInstallment.update({ where: { id: pendingInst!.id }, data: { dueDate: pastDate } });

    // Create 1 open quote (valid 15d) & 1 already-expired quote
    const openQuoteRes = await salesQuotesPOST(
      jsonReq("http://localhost/api/sales/quotes", "POST", {
        customerId: groceryCustomerId,
        saleType: "RETAIL",
        items: [{ name: "سلة رمضان عائلية", quantity: 2, unitPrice: 4500 }],
      }),
    );
    expect(openQuoteRes.status).toBe(201);

    const expiredQuote = await prisma.salesQuote.create({
      data: {
        tenantId: groceryTenantId,
        quoteNumber: "QUO-OLD-EXP-01",
        itemsJson: JSON.stringify([{ name: "عرض منتهي", quantity: 1, unitPrice: 1000 }]),
        subtotal: 1000,
        total: 1000,
        validUntil: pastDate,
        status: "DRAFT",
      },
    });

    process.env.CRON_SECRET = "wave26-cron-test-secret";
    const cronRes = await cronMaintenancePOST(
      new NextRequest("http://localhost/api/cron/maintenance", {
        method: "POST",
        headers: { Authorization: "Bearer wave26-cron-test-secret" },
      }),
    );
    expect(cronRes.status).toBe(200);
    const cronJson = await cronRes.json();
    expect(cronJson.summary.expiredSalesQuotes).toBeGreaterThanOrEqual(1);
    expect(cronJson.summary.overdueInstallments).toBeGreaterThanOrEqual(1);
    expect(cronJson.summary.expiringBatchesAlerted).toBeGreaterThanOrEqual(1);

    expect((await prisma.salesQuote.findUnique({ where: { id: expiredQuote.id } }))?.status).toBe("EXPIRED");
    expect((await prisma.saleInstallment.findUnique({ where: { id: pendingInst!.id } }))?.status).toBe("OVERDUE");

    // 4. AI Analyst New Intents (expiring_batches, overdue_installments, open_quotes) + RBAC check
    const aiBatch = await (
      await aiAskPOST(jsonReq("http://localhost/api/ai/ask", "POST", { prompt: "ما هي الدفعات المنتهية أو القريبة من انتهاء الصلاحية؟" }))
    ).json();
    expect(aiBatch.result.intent).toBe("expiring_batches");
    expect(aiBatch.result.rows.length).toBeGreaterThanOrEqual(2);

    const aiInst = await (
      await aiAskPOST(jsonReq("http://localhost/api/ai/ask", "POST", { prompt: "ما هي الأقساط المتأخرة والمستحقة؟" }))
    ).json();
    expect(aiInst.result.intent).toBe("overdue_installments");
    expect(aiInst.result.rows.length).toBeGreaterThanOrEqual(1);

    const aiQuotes = await (
      await aiAskPOST(jsonReq("http://localhost/api/ai/ask", "POST", { prompt: "كم قيمة عروض الأسعار المفتوحة حالياً؟" }))
    ).json();
    expect(aiQuotes.result.intent).toBe("open_quotes");
    expect(aiQuotes.result.rows.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(aiQuotes.result)).toContain("9,000");

    // Limited Cashier Sami (no debts.view) MUST be denied overdue_installments!
    mockSession.current = {
      user: { id: limitedCashierId, email: "sami@freshmart.dz", role: "CASHIER", name: "Sami", tenantId: groceryTenantId },
    };
    const samiInstDeny = await (
      await aiAskPOST(jsonReq("http://localhost/api/ai/ask", "POST", { prompt: "ما هي الأقساط المتأخرة؟" }))
    ).json();
    expect(samiInstDeny.result.denied).toBe(true);
    expect(samiInstDeny.result.requiredPermission).toBe("debts.view");
  });

  it("12. Wave 2.7: CRM Communication Log, Sale Settlement/Return Treasury Sync, Inter-Warehouse Batch Transfer & Dashboard Overdue Installments", async () => {
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };

    // 1. CRM Communication Log (POST + GET + cross-tenant 404)
    const intRes = await customerInteractionsPOST(
      jsonReq(`http://localhost/api/customers/${groceryCustomerId}/interactions`, "POST", {
        channel: "WHATSAPP",
        direction: "OUTBOUND",
        summary: "تذكير العميل بموعد تسديد القسط الثاني",
        nextFollowUpAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      }),
      { params: Promise.resolve({ id: groceryCustomerId }) },
    );
    expect(intRes.status).toBe(201);
    const intList = await (
      await customerInteractionsGET(new NextRequest(`http://localhost/api/customers/${groceryCustomerId}/interactions`), {
        params: Promise.resolve({ id: groceryCustomerId }),
      })
    ).json();
    expect(intList.data.length).toBe(1);
    expect(intList.data[0].channel).toBe("WHATSAPP");

    // 2. Sale Balance Settlement (+100) & Partial Cash Return (-160) -> live POS cash ledger sync
    const liqBefore = (await (await treasuryGET()).json()).summary.totalLiquidity;

    const settleRes = await salePATCH(
      jsonReq(`http://localhost/api/sales/${installmentSaleId}`, "PATCH", {
        action: "pay",
        amount: 100,
        paymentMethod: "cash",
      }),
      { params: Promise.resolve({ id: installmentSaleId }) },
    );
    expect(settleRes.status).toBe(200);

    const partialRet = await returnsPOST(
      jsonReq(`http://localhost/api/sales/${installmentSaleId}/returns`, "POST", {
        type: "RETURN",
        reason: "إرجاع عبوة حليب واحدة",
        items: [{ productId: milkProductId, name: "حليب طازج 1 لتر", quantity: 1, unitPrice: 160 }],
      }),
      { params: Promise.resolve({ id: installmentSaleId }) },
    );
    expect(partialRet.status).toBe(201);

    const liqAfter = (await (await treasuryGET()).json()).summary.totalLiquidity;
    expect(liqAfter).toBe(liqBefore + 100 - 160);

    // 3. Atomic Inter-Warehouse Batch Transfer (split 4 out of 10 from Cold Storage to Main Warehouse)
    const whs = (await (await warehousesGET()).json()).data as { id: string; isDefault: boolean; name: string }[];
    const mainWh = whs.find((w) => w.isDefault)!;
    const coldBatch = await prisma.productBatch.findFirst({
      where: { tenantId: groceryTenantId, productId: milkProductId, batchNumber: "LOT-2026-A1" },
    });
    expect(coldBatch).toBeTruthy();

    const trfRes = await warehouseTransferPOST(
      jsonReq("http://localhost/api/warehouses/transfer", "POST", {
        batchId: coldBatch!.id,
        toWarehouseId: mainWh.id,
        quantity: 4,
        notes: "تزويد واجهة العرض",
      }),
    );
    expect(trfRes.status).toBe(201);
    const trfJson = await trfRes.json();
    expect(trfJson.reference.startsWith("WTRF-")).toBe(true);
    expect(trfJson.movedQuantity).toBe(4);
    expect(trfJson.remainingSourceQty).toBe(6);
    expect(trfJson.destBatch.warehouseId).toBe(mainWh.id);
    expect(trfJson.destBatch.quantity).toBe(4);

    // Over-transfer must fail with 422
    const overTrf = await warehouseTransferPOST(
      jsonReq("http://localhost/api/warehouses/transfer", "POST", {
        batchId: coldBatch!.id,
        toWarehouseId: mainWh.id,
        quantity: 99,
      }),
    );
    expect(overTrf.status).toBe(422);

    // 4. Dashboard Overdue Installments & Open Quotes (Owner sees them, Sami without debts.view gets null)
    const ownerDash = await (await dashboardStatsGET()).json();
    expect(ownerDash.overdueInstallmentsCount).toBeGreaterThanOrEqual(1);
    expect(ownerDash.overdueInstallmentsAmount).toBeGreaterThan(0);
    expect(ownerDash.openSalesQuotesCount).toBeGreaterThanOrEqual(1);

    mockSession.current = {
      user: { id: limitedCashierId, email: "sami@freshmart.dz", role: "CASHIER", name: "Sami", tenantId: groceryTenantId },
    };
    const samiDash = await (await dashboardStatsGET()).json();
    expect(samiDash.overdueInstallmentsCount).toBeNull();
    expect(samiDash.overdueInstallmentsAmount).toBeNull();
    expect(samiDash.overdueInstallments.length).toBe(0);

    // Cross-tenant security checks (Apparel owner blocked with 404)
    mockSession.current = {
      user: { id: apparelOwnerId, email: "lina@modestyle.dz", role: "OWNER", name: "Lina", tenantId: apparelTenantId },
    };
    const crossInt = await customerInteractionsGET(
      new NextRequest(`http://localhost/api/customers/${groceryCustomerId}/interactions`),
      { params: Promise.resolve({ id: groceryCustomerId }) },
    );
    expect(crossInt.status).toBe(404);
    const crossTrf = await warehouseTransferPOST(
      jsonReq("http://localhost/api/warehouses/transfer", "POST", {
        batchId: coldBatch!.id,
        toWarehouseId: mainWh.id,
        quantity: 1,
      }),
    );
    expect(crossTrf.status).toBe(404);
  });

  it("13. Wave 2.8: POS Split Payments (Cash-Only Treasury Sync), Genuine .xlsx Excel Export, Supplier Custom Fields & Audit IP/Diff", async () => {
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };

    // 1. Split Payment Sale: Total 3,000 DZD paid 1,200 cash + 1,800 card -> POS CashRegister MUST increase by ONLY +1,200!
    const liqStart = (await (await treasuryGET()).json()).summary.totalLiquidity;
    const splitRes = await salesPOST(
      jsonReq("http://localhost/api/sales", "POST", {
        customerId: groceryCustomerId,
        items: [{ name: "طلبية مقسمة الدفع", quantity: 1, unitPrice: 3000 }],
        paymentMethod: "cash",
        payments: [
          { method: "cash", amount: 1200 },
          { method: "card", amount: 1800, reference: "CIB-7744" },
        ],
      }),
    );
    expect(splitRes.status).toBe(201);
    const splitJson = await splitRes.json();
    expect(splitJson.sale.paymentMethod).toBe("split");
    expect(splitJson.sale.amountPaid).toBe(3000);
    expect(splitJson.sale.status).toBe("COMPLETED");
    expect(splitJson.sale.paymentsJson).toContain("CIB-7744");

    const liqAfterSplit = (await (await treasuryGET()).json()).summary.totalLiquidity;
    expect(liqAfterSplit).toBe(liqStart + 1200);

    // 2. Genuine Excel (.xlsx) Export returns valid OOXML PKZIP signature (50 4B 03 04)
    const xlsxRes = await exportModuleGET(
      new NextRequest("http://localhost/api/export/sales?format=xlsx"),
      { params: Promise.resolve({ module: "sales" }) },
    );
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers.get("content-type")).toContain("spreadsheetml.sheet");
    const xlsxBytes = new Uint8Array(await xlsxRes.arrayBuffer());
    expect(xlsxBytes[0]).toBe(0x50); // 'P'
    expect(xlsxBytes[1]).toBe(0x4b); // 'K'
    expect(xlsxBytes[2]).toBe(0x03);
    expect(xlsxBytes[3]).toBe(0x04);
    expect(xlsxBytes.length).toBeGreaterThan(500);

    // 3. Supplier customValuesJson + AuditLog IP & beforeValue/afterValue capture
    const supReq = new NextRequest("http://localhost/api/suppliers", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "41.107.22.15" },
      body: JSON.stringify({
        name: "مورد التغليف الحديث",
        rating: 4,
        customValuesJson: JSON.stringify({ rc_number: "RC-16-9981" }),
      }),
    });
    const supRes = await suppliersPOST(supReq);
    expect(supRes.status).toBe(201);
    const supData = (await supRes.json()).supplier;
    expect(supData.customValuesJson).toContain("RC-16-9981");

    const patchSupReq = new NextRequest(`http://localhost/api/suppliers/${supData.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "41.107.22.15" },
      body: JSON.stringify({ rating: 5 }),
    });
    const patchSupRes = await supplierPATCH(patchSupReq, { params: Promise.resolve({ id: supData.id }) });
    expect(patchSupRes.status).toBe(200);

    const auditEntry = await prisma.auditLog.findFirst({
      where: { tenantId: groceryTenantId, entity: "supplier", entityId: supData.id, action: "supplier.updated" },
      orderBy: { createdAt: "desc" },
    });
    expect(auditEntry).toBeTruthy();
    expect(auditEntry?.ip).toBe("41.107.22.15");
    expect(auditEntry?.beforeValue).toContain("4");
    expect(auditEntry?.afterValue).toContain("5");
  });

  it("14. Wave 2.9: Dynamic SaaS Plan Pricing/Trial DB Config, AI Demand Forecasting (30/60/90d), Branded Invoice PDF & Honest Email Dispatch", async () => {
    // 1. Non-super-admin MUST get 403 on /api/admin/plans
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };
    const forbiddenPlans = await adminPlansGET();
    expect(forbiddenPlans.status).toBe(403);

    // 2. Super-Admin updates PRO/SILVER monthly price to 4200 DZD & trialDays to 21
    mockSession.current = {
      user: {
        id: groceryOwnerId,
        email: "super@phoneshop.dz",
        role: "ADMIN",
        name: "Super Admin",
        tenantId: groceryTenantId,
        isSuperAdmin: true,
      },
    };
    const patchPlanRes = await adminPlansPATCH(
      jsonReq("http://localhost/api/admin/plans", "PATCH", {
        code: "SILVER",
        monthlyPriceDzd: 4200,
        yearlyPriceDzd: 42000,
        trialDays: 21,
      }),
    );
    expect(patchPlanRes.status).toBe(200);
    const patchPlanJson = await patchPlanRes.json();
    expect(patchPlanJson.plan.code).toBe("PRO");
    expect(patchPlanJson.plan.monthlyPriceDzd).toBe(4200);
    expect(patchPlanJson.plan.trialDays).toBe(21);

    // Billing invoice for SILVER MUST now use dynamic 4200 DZD price!
    mockSession.current = {
      user: { id: groceryOwnerId, email: "karim@freshmart.dz", role: "OWNER", name: "Karim", tenantId: groceryTenantId },
    };
    const dynBillRes = await billingPOST(
      jsonReq("http://localhost/api/billing", "POST", {
        planCode: "SILVER",
        billingCycle: "MONTHLY",
        paymentMethod: "baridimob",
        proofReference: "BM-DYN-4200",
      }),
    );
    expect(dynBillRes.status).toBe(201);
    const dynBillJson = await dynBillRes.json();
    expect(dynBillJson.invoice.amount).toBe(4200);

    // 3. AI Demand Forecasting (30/60/90d weighted velocity + Days-of-Stock) & RBAC gate
    const forecastRes = await aiAskPOST(
      jsonReq("http://localhost/api/ai/ask", "POST", {
        prompt: "توقّع الطلب والمخزون لـ 30 و60 يوماً القادمة",
      }),
    );
    expect(forecastRes.status).toBe(200);
    const forecastJson = await forecastRes.json();
    expect(forecastJson.result.intent).toBe("demand_forecast");
    expect(forecastJson.result.columns).toContain("توقع 30 يوم");
    expect(forecastJson.result.columns).toContain("توقع 60 يوم");
    expect(forecastJson.result.columns).toContain("أيام التغطية");

    // 4. Branded Invoice PDF HTML Document + cross-tenant 404 guard
    const pdfRes = await salePdfGET(
      new NextRequest(`http://localhost/api/sales/${installmentSaleId}/pdf?print=1`),
      { params: Promise.resolve({ id: installmentSaleId }) },
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toContain("text/html");
    const pdfHtml = await pdfRes.text();
    expect(pdfHtml).toContain("<!DOCTYPE html>");
    expect(pdfHtml).toContain("window.print()");

    // 5. Honest Email Dispatch: when RESEND_API_KEY & SMTP_WEBHOOK_URL are unset -> HTTP 422 { configured: false }
    delete process.env.RESEND_API_KEY;
    delete process.env.SMTP_WEBHOOK_URL;
    const emailRes = await saleSendEmailPOST(
      jsonReq(`http://localhost/api/sales/${installmentSaleId}/send-email`, "POST", {
        to: "client@freshmart.dz",
      }),
      { params: Promise.resolve({ id: installmentSaleId }) },
    );
    expect(emailRes.status).toBe(422);
    const emailJson = await emailRes.json();
    expect(emailJson.configured).toBe(false);

    // Cross-tenant PDF access MUST be blocked with 404
    mockSession.current = {
      user: { id: apparelOwnerId, email: "lina@modestyle.dz", role: "OWNER", name: "Lina", tenantId: apparelTenantId },
    };
    const crossPdf = await salePdfGET(
      new NextRequest(`http://localhost/api/sales/${installmentSaleId}/pdf`),
      { params: Promise.resolve({ id: installmentSaleId }) },
    );
    expect(crossPdf.status).toBe(404);
  });

  it("15. Wave 3.0: Redis Cache Adapter Fallback, Distributed Rate Limiting & Health Check Diagnostics", async () => {
    delete process.env.REDIS_URL;
    const { cacheDel, cacheGet, cacheIncrWithTtl, cacheSet, clearMemoryCache, getCacheBackend } = await import(
      "@/lib/redis"
    );
    const { checkRateLimitDistributed } = await import("@/lib/rate-limit");
    const { GET: healthGET } = await import("@/app/api/health/route");

    clearMemoryCache();
    expect(getCacheBackend()).toBe("memory");

    await cacheSet("erp:test:key", "ok-value", 60);
    expect(await cacheGet("erp:test:key")).toBe("ok-value");
    await cacheDel("erp:test:key");
    expect(await cacheGet("erp:test:key")).toBeNull();

    const c1 = await cacheIncrWithTtl("erp:test:counter", 30);
    const c2 = await cacheIncrWithTtl("erp:test:counter", 30);
    expect(c1.count).toBe(1);
    expect(c2.count).toBe(2);

    const rl1 = await checkRateLimitDistributed("smoke-ip", 2, 60_000);
    const rl2 = await checkRateLimitDistributed("smoke-ip", 2, 60_000);
    const rl3 = await checkRateLimitDistributed("smoke-ip", 2, 60_000);
    expect(rl1.allowed).toBe(true);
    expect(rl2.allowed).toBe(true);
    expect(rl3.allowed).toBe(false);
    expect(rl3.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    const healthRes = await healthGET();
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.ok).toBe(true);
    expect(healthJson.db).toBe("ok");
    expect(healthJson.cache).toBe("memory");
    expect(healthJson.version).toBe("3.0.0");
  });
});
