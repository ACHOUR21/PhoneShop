// @vitest-environment node
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Mock next-auth getServerSession so we can test both unauthenticated and RBAC-scoped API requests
const mockSession = vi.hoisted(() => ({ current: null as null | { user: { id: string; email: string; role: string; name: string } } }));
vi.mock("next-auth", () => ({
  getServerSession: vi.fn(async () => mockSession.current),
}));

import { POST as registerPOST } from "@/app/api/auth/register/route";
import { POST as resetPOST } from "@/app/api/auth/reset-password/route";
import { GET as backupGET, POST as backupPOST } from "@/app/api/backup/route";
import { GET as customerDetailGET } from "@/app/api/customers/[id]/route";
import { GET as dashboardStatsGET } from "@/app/api/dashboard/stats/route";
import { GET as debtsGET } from "@/app/api/debts/route";
import { GET as expensesGET, POST as expensesPOST } from "@/app/api/expenses/route";
import { GET as exportGET } from "@/app/api/export/[module]/route";
import { GET as healthGET } from "@/app/api/health/route";
import { GET as sseStreamGET } from "@/app/api/notifications/stream/route";
import { POST as importCSVPOST } from "@/app/api/products/import/route";
import { PATCH as poPATCH } from "@/app/api/purchase-orders/[id]/route";
import { DELETE as repairPartDELETE, POST as repairPartPOST } from "@/app/api/repairs/[id]/parts/route";
import { POST as repairStatusPOST } from "@/app/api/repairs/[id]/status/route";
import { GET as reportsSummaryGET } from "@/app/api/reports/summary/route";
import { PATCH as salePATCH } from "@/app/api/sales/[id]/route";
import { POST as salesPOST } from "@/app/api/sales/route";
import { GET as searchGET } from "@/app/api/search/route";
import { GET as serialLookupGET } from "@/app/api/serials/lookup/route";
import { DELETE as servicesDELETE, GET as servicesGET, POST as servicesPOST } from "@/app/api/services/route";
import { GET as supplierPaymentsGET, POST as supplierPaymentsPOST } from "@/app/api/suppliers/[id]/payments/route";
import { GET as tradeInDetailGET } from "@/app/api/trade-ins/[id]/route";
import { POST as tradeInPOST } from "@/app/api/trade-ins/route";
import { POST as quoteApprovePOST } from "@/app/api/tracking/[ticket]/approve/route";
import { GET as trackingGET } from "@/app/api/tracking/[ticket]/route";
import { generateSecureToken, sha256 } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { clearRateLimits } from "@/lib/rate-limit";

function jsonReq(url: string, method: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": "127.0.0.1" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("API Route Integration Tests", () => {
  const origDbUrl = process.env.DATABASE_URL;
  let adminId = "";

  beforeAll(() => {
    process.env.DATABASE_URL = ":memory:";
  });

  beforeEach(() => {
    clearRateLimits();
    mockSession.current = null;
  });

  afterAll(() => {
    process.env.DATABASE_URL = origDbUrl;
  });

  it("GET /api/health returns 200 with db ok", async () => {
    const res = await healthGET();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.db).toBe("ok");
  });

  it("GET /api/notifications/stream rejects unauthenticated requests with 401", async () => {
    const res = await sseStreamGET();
    expect(res.status).toBe(401);
  });

  it("POST /api/auth/register creates first user as active ADMIN and blocks subsequent public signups", async () => {
    const first = await registerPOST(
      jsonReq("http://localhost/api/auth/register", "POST", {
        name: "Owner Admin",
        email: "owner@shop.dz",
        password: "secret123",
      })
    );
    expect(first.status).toBe(201);
    const d1 = await first.json();
    expect(d1.user.role).toBe("ADMIN");
    expect(d1.user.active).toBe(true);
    adminId = d1.user.id;

    // Second public signup must be rejected with 403 by default
    const second = await registerPOST(
      jsonReq("http://localhost/api/auth/register", "POST", {
        name: "Random Stranger",
        email: "stranger@shop.dz",
        password: "secret123",
      })
    );
    expect(second.status).toBe(403);
  });

  it("POST /api/auth/reset-password resets password once and rejects token reuse", async () => {
    const rawToken = generateSecureToken(24);
    await prisma.passwordResetToken.create({
      data: {
        userId: adminId,
        tokenHash: sha256(rawToken),
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    const okRes = await resetPOST(
      jsonReq("http://localhost/api/auth/reset-password", "POST", {
        token: rawToken,
        password: "newpassword456",
      })
    );
    expect(okRes.status).toBe(200);

    const reuseRes = await resetPOST(
      jsonReq("http://localhost/api/auth/reset-password", "POST", {
        token: rawToken,
        password: "anotherpassword",
      })
    );
    expect(reuseRes.status).toBe(400);
  });

  it("POST /api/products/import bulk upserts products and logs stock movements", async () => {
    mockSession.current = { user: { id: adminId, email: "owner@shop.dz", role: "ADMIN", name: "Owner Admin" } };
    const csv = [
      "sku,name,category,brand,costPrice,sellPrice,quantity,minQuantity",
      "BULK-01,OLED Screen S23,parts,Samsung,12000,18000,10,2",
      "BULK-02,Fast Charger 45W,accessories,Anker,1500,3000,20,5",
    ].join("\n");

    const res = await importCSVPOST(jsonReq("http://localhost/api/products/import", "POST", { csv }));
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d.created).toBe(2);
    expect(d.updated).toBe(0);

    const p = await prisma.product.findUnique({ where: { sku: "BULK-01" } });
    expect(p?.quantity).toBe(10);
  });

  it("POS sale deducts stock atomically and refund restores exact stock", async () => {
    mockSession.current = { user: { id: adminId, email: "owner@shop.dz", role: "ADMIN", name: "Owner Admin" } };
    const product = await prisma.product.findUnique({ where: { sku: "BULK-02" } });
    expect(product?.quantity).toBe(20);

    const saleRes = await salesPOST(
      jsonReq("http://localhost/api/sales", "POST", {
        items: [{ productId: product!.id, name: product!.name, quantity: 3, unitPrice: 3000 }],
        discount: 0,
        tax: 0,
        paymentMethod: "cash",
        amountPaid: 9000,
      })
    );
    expect(saleRes.status).toBe(201);
    const { sale } = await saleRes.json();

    const afterSale = await prisma.product.findUnique({ where: { id: product!.id } });
    expect(afterSale?.quantity).toBe(17);

    // Refund the sale -> stock must return to 20
    const refundRes = await salePATCH(
      jsonReq(`http://localhost/api/sales/${sale.id}`, "PATCH", { action: "refund", reason: "Defective cable" }),
      { params: Promise.resolve({ id: sale.id }) }
    );
    expect(refundRes.status).toBe(200);
    const afterRefund = await prisma.product.findUnique({ where: { id: product!.id } });
    expect(afterRefund?.quantity).toBe(20);

    // Double refund must be blocked
    const doubleRefund = await salePATCH(
      jsonReq(`http://localhost/api/sales/${sale.id}`, "PATCH", { action: "refund", reason: "Again" }),
      { params: Promise.resolve({ id: sale.id }) }
    );
    expect(doubleRefund.status).toBe(400);
  });

  it("Repair spare part deduction/restoration, public tracking sanitization, and customer debts work end-to-end", async () => {
    mockSession.current = { user: { id: adminId, email: "owner@shop.dz", role: "ADMIN", name: "Owner Admin" } };
    const customer = await prisma.customer.create({
      data: { name: "Nabil Customer", phone: "0557778899" },
    });
    const repair = await prisma.repair.create({
      data: {
        ticketNumber: "R-API-500",
        customerId: customer.id,
        brand: "Samsung",
        model: "S23",
        passcode: "9988",
        issue: "Broken OLED",
        estimatedCost: 18000,
        finalCost: 18000,
        deposit: 5000,
        paidAmount: 5000,
        paymentStatus: "PARTIAL",
      },
    });

    const screen = await prisma.product.findUnique({ where: { sku: "BULK-01" } });
    expect(screen?.quantity).toBe(10);

    // Add spare part -> stock drops 10 -> 9
    const addPartRes = await repairPartPOST(
      jsonReq(`http://localhost/api/repairs/${repair.id}/parts`, "POST", {
        productId: screen!.id,
        name: screen!.name,
        quantity: 1,
        unitCost: 12000,
        unitPrice: 18000,
      }),
      { params: Promise.resolve({ id: repair.id }) }
    );
    expect(addPartRes.status).toBe(201);
    const { part } = await addPartRes.json();
    expect((await prisma.product.findUnique({ where: { id: screen!.id } }))?.quantity).toBe(9);

    // Remove spare part -> stock returns 9 -> 10
    const delPartRes = await repairPartDELETE(
      new NextRequest(`http://localhost/api/repairs/${repair.id}/parts?partId=${part.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: repair.id }) }
    );
    expect(delPartRes.status).toBe(200);
    expect((await prisma.product.findUnique({ where: { id: screen!.id } }))?.quantity).toBe(10);

    // Public tracking must NOT leak passcode or customer phone
    const trackRes = await trackingGET(
      new NextRequest("http://localhost/api/tracking/R-API-500"),
      { params: Promise.resolve({ ticket: "R-API-500" }) }
    );
    expect(trackRes.status).toBe(200);
    const trackData = await trackRes.json();
    expect(trackData.repair.ticketNumber).toBe("R-API-500");
    expect(trackData.repair.passcode).toBeUndefined();

    // Debts API must report remaining 13,000 due for Nabil Customer
    const debtsRes = await debtsGET();
    expect(debtsRes.status).toBe(200);
    const debtsData = await debtsRes.json();
    expect(debtsData.totalReceivables).toBe(13000);
    expect(debtsData.data[0].name).toBe("Nabil Customer");
  });

  it("Trade-In buyback atomically creates inventory product, IMEI serial, and buyback agreement", async () => {
    mockSession.current = { user: { id: adminId, email: "owner@shop.dz", role: "ADMIN", name: "Owner Admin" } };
    const res = await tradeInPOST(
      jsonReq("http://localhost/api/trade-ins", "POST", {
        sellerName: "Kamel Seller",
        sellerPhone: "0559991122",
        sellerIdNumber: "CNI-109876543",
        brand: "Apple",
        model: "iPhone 14 Pro",
        storage: "256GB",
        imei: "356938035643809",
        batteryHealth: 89,
        buyPrice: 120000,
        resalePrice: 142000,
        addToInventory: true,
      })
    );
    expect(res.status).toBe(201);
    const { tradeIn } = await res.json();
    expect(tradeIn.productId).toBeTruthy();

    const prod = await prisma.product.findUnique({ where: { id: tradeIn.productId } });
    expect(prod?.quantity).toBe(1);
    expect(prod?.sellPrice).toBe(142000);

    const serial = await prisma.serializedItem.findUnique({ where: { imei: "356938035643809" } });
    expect(serial?.productId).toBe(tradeIn.productId);
    expect(serial?.status).toBe("IN_STOCK");

    const detailRes = await tradeInDetailGET(new NextRequest(`http://localhost/api/trade-ins/${tradeIn.id}`), {
      params: Promise.resolve({ id: tradeIn.id }),
    });
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.tradeIn.sellerIdNumber).toBe("CNI-109876543");
  });

  it("Online Repair Quote Approval transitions DIAGNOSED repair to IN_REPAIR and records approval", async () => {
    mockSession.current = { user: { id: adminId, email: "owner@shop.dz", role: "ADMIN", name: "Owner Admin" } };
    const customer = await prisma.customer.create({
      data: { name: "Salim Quote", phone: "0558881234" },
    });
    const repair = await prisma.repair.create({
      data: {
        ticketNumber: "R-QUOTE-901",
        customerId: customer.id,
        brand: "Apple",
        model: "iPhone 13",
        issue: "Cracked screen",
        status: "RECEIVED",
        estimatedCost: 14000,
      },
    });

    // Move to DIAGNOSED -> auto-sets quoteStatus to PENDING
    const diagRes = await repairStatusPOST(
      jsonReq(`http://localhost/api/repairs/${repair.id}/status`, "POST", { status: "DIAGNOSED", note: "OLED needs replacement" }),
      { params: Promise.resolve({ id: repair.id }) }
    );
    expect(diagRes.status).toBe(200);
    const diagRepair = await prisma.repair.findUnique({ where: { id: repair.id } });
    expect(diagRepair?.quoteStatus).toBe("PENDING");

    // Public unauthenticated customer approves quote online
    mockSession.current = null;
    const approveRes = await quoteApprovePOST(
      jsonReq("http://localhost/api/tracking/R-QUOTE-901/approve", "POST", { decision: "APPROVED", note: "Go ahead!" }),
      { params: Promise.resolve({ ticket: "R-QUOTE-901" }) }
    );
    expect(approveRes.status).toBe(200);
    const approvedData = await approveRes.json();
    expect(approvedData.repair.quoteStatus).toBe("APPROVED");
    expect(approvedData.repair.status).toBe("IN_REPAIR");

    // Second submission must fail with 400
    const repeatRes = await quoteApprovePOST(
      jsonReq("http://localhost/api/tracking/R-QUOTE-901/approve", "POST", { decision: "REJECTED" }),
      { params: Promise.resolve({ ticket: "R-QUOTE-901" }) }
    );
    expect(repeatRes.status).toBe(400);
  });

  it("Repair Service Catalog supports create, list, and delete", async () => {
    mockSession.current = { user: { id: adminId, email: "owner@shop.dz", role: "ADMIN", name: "Owner Admin" } };
    const createRes = await servicesPOST(
      jsonReq("http://localhost/api/services", "POST", {
        name: "Back Glass Laser",
        deviceType: "phone",
        defaultPrice: 7500,
        defaultWarrantyDays: 30,
        estimatedMinutes: 90,
      })
    );
    expect(createRes.status).toBe(201);
    const { service } = await createRes.json();

    const listRes = await servicesGET();
    expect(listRes.status).toBe(200);
    const { data: services } = await listRes.json();
    expect(services.some((s: { id: string }) => s.id === service.id)).toBe(true);

    const delRes = await servicesDELETE(new NextRequest(`http://localhost/api/services?id=${service.id}`, { method: "DELETE" }));
    expect(delRes.status).toBe(200);
  });

  it("Supplier balance increments on PO receipt and decrements on supplier payment, and technician commissions compute accurately", async () => {
    mockSession.current = { user: { id: adminId, email: "owner@shop.dz", role: "ADMIN", name: "Owner Admin" } };

    // 1. Supplier PO balance ledger
    const supplier = await prisma.supplier.create({ data: { name: "Maghreb Parts SARL", phone: "0551234567" } });
    const product = await prisma.product.findUnique({ where: { sku: "BULK-01" } });
    const po = await prisma.purchaseOrder.create({
      data: {
        poNumber: "PO-TEST-77",
        supplierId: supplier.id,
        supplier: supplier.name,
        status: "ORDERED",
        subtotal: 24000,
        items: {
          create: [{ productId: product!.id, name: product!.name, quantity: 2, unitCost: 12000, total: 24000 }],
        },
      },
      include: { items: true },
    });

    const receiveRes = await poPATCH(
      jsonReq(`http://localhost/api/purchase-orders/${po.id}`, "PATCH", {
        receivedItems: [{ itemId: po.items[0].id, qty: 2 }],
      }),
      { params: Promise.resolve({ id: po.id }) }
    );
    expect(receiveRes.status).toBe(200);
    const afterReceive = await prisma.supplier.findUnique({ where: { id: supplier.id } });
    expect(afterReceive?.balance).toBe(24000);

    const payRes = await supplierPaymentsPOST(
      jsonReq(`http://localhost/api/suppliers/${supplier.id}/payments`, "POST", {
        amount: 10000,
        paymentMethod: "transfer",
        reference: "VIR-9001",
      }),
      { params: Promise.resolve({ id: supplier.id }) }
    );
    expect(payRes.status).toBe(201);
    const payListRes = await supplierPaymentsGET(new NextRequest(`http://localhost/api/suppliers/${supplier.id}/payments`), {
      params: Promise.resolve({ id: supplier.id }),
    });
    expect(payListRes.status).toBe(200);
    const payList = await payListRes.json();
    expect(payList.supplier.balance).toBe(14000);
    expect(payList.payments).toHaveLength(1);

    // 2. Technician commission calculation in reports summary
    const tech = await prisma.user.create({
      data: { name: "Reda Tech", email: "reda@shop.dz", password: "hashedpassword", role: "TECHNICIAN", commissionRate: 25 },
    });
    const cust = await prisma.customer.create({ data: { name: "Omar Comm", phone: "0553219876" } });
    await prisma.repair.create({
      data: {
        ticketNumber: "R-COMM-01",
        customerId: cust.id,
        assignedToId: tech.id,
        brand: "Xiaomi",
        model: "Note 13",
        issue: "Charging IC",
        status: "DELIVERED",
        finalCost: 10000,
        paidAmount: 10000,
        parts: { create: [{ name: "IC Chip", quantity: 1, unitCost: 2000, unitPrice: 4000, total: 4000 }] },
      },
    });

    const summaryRes = await reportsSummaryGET(new NextRequest("http://localhost/api/reports/summary"));
    expect(summaryRes.status).toBe(200);
    const summaryData = await summaryRes.json();
    const redaStats = summaryData.technicianPerformance.find((t: { name: string }) => t.name === "Reda Tech");
    expect(redaStats).toBeDefined();
    expect(redaStats.revenue).toBe(10000);
    expect(redaStats.laborProfit).toBe(8000);
    expect(redaStats.commissionRate).toBe(25);
    expect(redaStats.commissionEarned).toBe(2000);
  });

  it("IMEI provenance, Global Search, CSV export (trade-ins/suppliers), Backup v0.4, and Dashboard alerts work end-to-end", async () => {
    mockSession.current = { user: { id: adminId, email: "owner@shop.dz", role: "ADMIN", name: "Owner Admin" } };

    // 1. IMEI lookup returns both SerializedItem (with product quantity) AND Trade-In provenance
    const lookupRes = await serialLookupGET(new NextRequest("http://localhost/api/serials/lookup?imei=356938035643809"));
    expect(lookupRes.status).toBe(200);
    const lookupData = await lookupRes.json();
    expect(lookupData.serial?.product?.quantity).toBe(1);
    expect(lookupData.tradeIns).toHaveLength(1);
    expect(lookupData.tradeIns[0].sellerIdNumber).toBe("CNI-109876543");

    // 2. Global search finds trade-ins by CNI and suppliers by name
    const searchTradeIn = await searchGET(new NextRequest("http://localhost/api/search?q=CNI-109876543"));
    expect(searchTradeIn.status).toBe(200);
    const stData = await searchTradeIn.json();
    expect(stData.tradeIns).toHaveLength(1);

    const searchSup = await searchGET(new NextRequest("http://localhost/api/search?q=Maghreb"));
    expect(searchSup.status).toBe(200);
    const ssData = await searchSup.json();
    expect(ssData.suppliers).toHaveLength(1);

    // 3. CSV export works for trade-ins and suppliers
    const tiCsvRes = await exportGET(new NextRequest("http://localhost/api/export/trade-ins"), {
      params: Promise.resolve({ module: "trade-ins" }),
    });
    expect(tiCsvRes.status).toBe(200);
    expect(await tiCsvRes.text()).toContain("CNI-109876543");

    const supCsvRes = await exportGET(new NextRequest("http://localhost/api/export/suppliers"), {
      params: Promise.resolve({ module: "suppliers" }),
    });
    expect(supCsvRes.status).toBe(200);
    expect(await supCsvRes.text()).toContain("Maghreb Parts SARL");

    // 4. Backup v0.4 includes tradeIns, repairServices, supplierPayments, repairPhotos
    const backupRes = await backupGET();
    expect(backupRes.status).toBe(200);
    const backup = await backupRes.json();
    expect(backup.version).toBe("0.4.0");
    expect(Array.isArray(backup.data.tradeIns)).toBe(true);
    expect(backup.data.tradeIns.length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(backup.data.supplierPayments)).toBe(true);
    expect(backup.data.supplierPayments.length).toBeGreaterThanOrEqual(1);

    // 5. Dashboard stats exposes supplierPayables (14,000 remaining from earlier test) and pendingQuotes array
    const statsRes = await dashboardStatsGET();
    expect(statsRes.status).toBe(200);
    const stats = await statsRes.json();
    expect(stats.supplierPayables).toBe(14000);
    expect(Array.isArray(stats.pendingQuotes)).toBe(true);
  });

  it("Backup Restore, Customer 360 Trade-In linkage, and Expenses category breakdown work end-to-end", async () => {
    mockSession.current = { user: { id: adminId, email: "owner@shop.dz", role: "ADMIN", name: "Owner Admin" } };

    // 1. Safe idempotent Backup Restore merges new settings, customers, products
    const restoreRes = await backupPOST(
      jsonReq("http://localhost/api/backup", "POST", {
        app: "PhoneShop Pro",
        version: "0.4.0",
        data: {
          settings: [{ key: "shop_name", value: "PhoneShop Restored" }],
          customers: [{ name: "Kamel Seller", phone: "0559991122", city: "Alger" }],
          products: [{ sku: "RST-01", name: "Restored Cable", category: "accessories", costPrice: 400, sellPrice: 900, quantity: 15, minQuantity: 3 }],
        },
      })
    );
    expect(restoreRes.status).toBe(200);
    const restoreData = await restoreRes.json();
    expect(restoreData.restored.settings).toBe(1);
    expect(restoreData.restored.customers).toBe(1);
    expect(restoreData.restored.products).toBe(1);

    // 2. Customer 360 links Kamel Seller (phone 0559991122) to the earlier Trade-In
    const kamel = await prisma.customer.findUnique({ where: { phone: "0559991122" } });
    expect(kamel).toBeTruthy();
    const custRes = await customerDetailGET(new NextRequest(`http://localhost/api/customers/${kamel!.id}`), {
      params: Promise.resolve({ id: kamel!.id }),
    });
    expect(custRes.status).toBe(200);
    const custData = await custRes.json();
    expect(custData.tradeIns).toHaveLength(1);
    expect(custData.shop.name).toBe("PhoneShop Restored");

    // 3. Expenses byCategory breakdown
    await expensesPOST(jsonReq("http://localhost/api/expenses", "POST", { title: "Shop Rent", category: "rent", amount: 50000 }));
    await expensesPOST(jsonReq("http://localhost/api/expenses", "POST", { title: "Internet", category: "utilities", amount: 3500 }));
    const expRes = await expensesGET(new NextRequest("http://localhost/api/expenses"));
    expect(expRes.status).toBe(200);
    const expData = await expRes.json();
    expect(expData.totalAmount).toBe(53500);
    expect(expData.byCategory[0]).toEqual({ category: "rent", amount: 50000 });
    expect(expData.byCategory[1]).toEqual({ category: "utilities", amount: 3500 });
  });

  it("Backup v5 lifecycle tables, Dashboard expiring warranties/proactive alerts, and branch-scoped search work end-to-end", async () => {
    mockSession.current = { user: { id: adminId, email: "owner@shop.dz", role: "ADMIN", name: "Owner Admin" } };

    // 1. Seed a customer with secondaryPhone + branch-specific repairs + expiring warranty
    const cust = await prisma.customer.create({
      data: { name: "Nabil Oran", phone: "0554443322", secondaryPhone: "0770998877" },
    });
    const oranRepair = await prisma.repair.create({
      data: {
        ticketNumber: "REP-ORAN-001",
        branch: "Oran",
        customerId: cust.id,
        brand: "Xiaomi",
        model: "Redmi Note 13",
        issue: "Charging IC",
        status: "WAITING_PARTS",
        dueDate: new Date(Date.now() - 3600 * 1000), // overdue
      },
    });
    const algRepair = await prisma.repair.create({
      data: {
        ticketNumber: "REP-ALG-001",
        branch: "Algiers",
        customerId: cust.id,
        brand: "Apple",
        model: "iPhone 14",
        issue: "Speaker",
        status: "DELIVERED",
      },
    });
    await prisma.repairWarranty.create({
      data: {
        repairId: algRepair.id,
        warrantyDays: 30,
        startsAt: new Date(Date.now() - 26 * 24 * 3600 * 1000),
        endsAt: new Date(Date.now() + 3 * 24 * 3600 * 1000), // expires in 3 days
        status: "ACTIVE",
      },
    });

    // 2. Backup export includes all 6 lifecycle tables & schemaVersion 5
    const bRes = await backupGET();
    expect(bRes.status).toBe(200);
    const bJson = await bRes.json();
    expect(bJson.schemaVersion).toBe(5);
    expect(Array.isArray(bJson.data.repairDiagnoses)).toBe(true);
    expect(Array.isArray(bJson.data.repairQuotes)).toBe(true);
    expect(Array.isArray(bJson.data.repairTasks)).toBe(true);
    expect(Array.isArray(bJson.data.repairQualityChecks)).toBe(true);
    expect(Array.isArray(bJson.data.repairPayments)).toBe(true);
    expect(Array.isArray(bJson.data.repairWarranties)).toBe(true);
    expect(bJson.data.repairWarranties.length).toBeGreaterThanOrEqual(1);

    // 3. Dashboard stats surfaces waitingPartsRepairs, expiringWarranties, and deduplicates proactive alerts
    const d1 = await (await dashboardStatsGET()).json();
    expect(d1.waitingPartsRepairs.some((r: { id: string }) => r.id === oranRepair.id)).toBe(true);
    expect(d1.expiringWarranties.some((w: { repairId: string }) => w.repairId === algRepair.id)).toBe(true);
    const notifCount1 = await prisma.notification.count();
    await dashboardStatsGET();
    const notifCount2 = await prisma.notification.count();
    expect(notifCount2).toBe(notifCount1); // 24h dedup prevents duplicate alerts

    // 4. Branch-scoped technician search only sees their branch & finds customer by secondaryPhone
    const algTech = await prisma.user.create({
      data: { name: "Tech Algiers", email: "alg.search@shop.dz", password: "hash", role: "TECHNICIAN", branch: "Algiers" },
    });
    mockSession.current = { user: { id: algTech.id, email: algTech.email, role: "TECHNICIAN", name: algTech.name } };
    const sRes = await searchGET(new NextRequest("http://localhost/api/search?q=0770998877"));
    expect(sRes.status).toBe(200);
    const sJson = await sRes.json();
    expect(sJson.customers.some((c: { id: string }) => c.id === cust.id)).toBe(true);
    expect(sJson.repairs.some((r: { id: string }) => r.id === algRepair.id)).toBe(true);
    expect(sJson.repairs.some((r: { id: string }) => r.id === oranRepair.id)).toBe(false);
  });
});
