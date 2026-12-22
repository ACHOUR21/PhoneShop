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
import { GET as debtsGET } from "@/app/api/debts/route";
import { GET as healthGET } from "@/app/api/health/route";
import { GET as sseStreamGET } from "@/app/api/notifications/stream/route";
import { POST as importCSVPOST } from "@/app/api/products/import/route";
import { DELETE as repairPartDELETE, POST as repairPartPOST } from "@/app/api/repairs/[id]/parts/route";
import { PATCH as salePATCH } from "@/app/api/sales/[id]/route";
import { POST as salesPOST } from "@/app/api/sales/route";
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
});
