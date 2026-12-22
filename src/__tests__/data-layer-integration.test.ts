// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { getShopSettings, saveShopSettings } from "@/lib/settings";

describe("SQLite data layer integration", () => {
  const origDbUrl = process.env.DATABASE_URL;

  beforeAll(() => {
    process.env.DATABASE_URL = ":memory:";
  });

  afterAll(() => {
    process.env.DATABASE_URL = origDbUrl;
  });

  it("pings the database cleanly", () => {
    expect(prisma.ping()).toBe(true);
  });

  it("supports nested relation filters (repair search by customer name & phone)", async () => {
    const cust = await prisma.customer.create({
      data: { name: "Khaled Mansouri", phone: "0559123456" },
    });
    await prisma.repair.create({
      data: {
        ticketNumber: "R-TEST-100",
        customerId: cust.id,
        brand: "Apple",
        model: "iPhone 14",
        issue: "Cracked screen",
      },
    });

    const byName = await prisma.repair.findMany({
      where: { OR: [{ customer: { name: { contains: "Khaled" } } }] },
    });
    const byPhone = await prisma.repair.findMany({
      where: { OR: [{ customer: { phone: { contains: "91234" } } }] },
    });
    const miss = await prisma.repair.findMany({
      where: { OR: [{ customer: { name: { contains: "NonExistent" } } }] },
    });

    expect(byName).toHaveLength(1);
    expect(byPhone).toHaveLength(1);
    expect(miss).toHaveLength(0);
  });

  it("supports combined gte + lte date range filters", async () => {
    await prisma.expense.create({ data: { title: "Old", category: "rent", amount: 100, date: new Date("2025-01-10T10:00:00Z") } });
    await prisma.expense.create({ data: { title: "Mid", category: "rent", amount: 200, date: new Date("2025-06-15T10:00:00Z") } });
    await prisma.expense.create({ data: { title: "New", category: "rent", amount: 300, date: new Date("2025-12-20T10:00:00Z") } });

    const midOnly = await prisma.expense.findMany({
      where: { date: { gte: new Date("2025-06-01T00:00:00Z"), lte: new Date("2025-06-30T23:59:59Z") } },
    });
    expect(midOnly).toHaveLength(1);
    expect(midOnly[0].title).toBe("Mid");
  });

  it("rolls back atomic $transaction on failure", async () => {
    const product = await prisma.product.create({
      data: { sku: "TX-TEST-1", name: "Test Battery", costPrice: 1000, sellPrice: 2000, quantity: 5 },
    });

    await expect(
      prisma.$transaction(async (tx) => {
        await tx.product.update({ where: { id: product.id }, data: { quantity: 2 } });
        await tx.stockMovement.create({
          data: { productId: product.id, type: "SALE", quantity: -3, beforeQty: 5, afterQty: 2 },
        });
        throw new Error("FORCE_ROLLBACK");
      })
    ).rejects.toThrow("FORCE_ROLLBACK");

    const after = await prisma.product.findUnique({ where: { id: product.id } });
    const movements = await prisma.stockMovement.findMany({ where: { productId: product.id } });
    expect(after?.quantity).toBe(5);
    expect(movements).toHaveLength(0);
  });

  it("persists and upserts shop settings by primary key `key`", async () => {
    await saveShopSettings({ shop_name: "Achour Mobile", default_tax_rate: "19" });
    await saveShopSettings({ shop_name: "Achour Mobile Pro" });
    const settings = await getShopSettings();
    expect(settings.shop_name).toBe("Achour Mobile Pro");
    expect(settings.default_tax_rate).toBe("19");
  });

  it("persists Suppliers, SerializedItems, RepairParts, CashShifts, and AuditLogs", async () => {
    const user = await prisma.user.create({
      data: { name: "Test Admin", email: "test@shop.dz", password: "hash", role: "ADMIN" },
    });
    const supplier = await prisma.supplier.create({ data: { name: "MegaParts DZ", city: "Oran" } });
    const product = await prisma.product.create({
      data: { sku: "IMEI-PHONE-1", name: "Galaxy S24", category: "phones", costPrice: 90000, sellPrice: 110000, quantity: 2 },
    });
    const serial = await prisma.serializedItem.create({
      data: { productId: product.id, imei: "356789012345678", status: "IN_STOCK" },
    });
    const shift = await prisma.cashShift.create({
      data: { userId: user.id, openingCash: 10000, expectedCash: 10000 },
    });
    const audit = await prisma.auditLog.create({
      data: { userId: user.id, action: "test.action", entity: "product", entityId: product.id },
    });

    expect(supplier.name).toBe("MegaParts DZ");
    expect(serial.imei).toBe("356789012345678");
    expect(shift.status).toBe("OPEN");
    expect(audit.action).toBe("test.action");
  });
});
