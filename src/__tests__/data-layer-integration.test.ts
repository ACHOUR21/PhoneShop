// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calculateShiftMetrics } from "@/lib/cash-shift";
import { prisma } from "@/lib/prisma";
import { getShopSettings, saveShopSettings } from "@/lib/settings";
import { saleItemSchema } from "@/lib/validators";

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

  it("reconciles cash shift metrics across POS sales, repair cash, expenses, and trade-in payouts", async () => {
    const cashier = await prisma.user.create({
      data: { name: "Cashier Z", email: "cashier-z@shop.dz", password: "hash", role: "CASHIER" },
    });
    const openedAt = new Date(Date.now() - 60_000);
    const shift = await prisma.cashShift.create({
      data: { userId: cashier.id, openingCash: 20000, expectedCash: 20000, openedAt },
    });

    // Cash POS sale (15,000) + Card POS sale (8,000) + Transfer POS sale (5,000)
    await prisma.sale.create({
      data: {
        invoiceNumber: "INV-Z-1",
        subtotal: 15000,
        total: 15000,
        paymentMethod: "cash",
        amountPaid: 15000,
        status: "COMPLETED",
        cashierId: cashier.id,
        shiftId: shift.id,
      },
    });
    await prisma.sale.create({
      data: {
        invoiceNumber: "INV-Z-2",
        subtotal: 8000,
        total: 8000,
        paymentMethod: "card",
        amountPaid: 8000,
        status: "COMPLETED",
        cashierId: cashier.id,
        shiftId: shift.id,
      },
    });
    await prisma.sale.create({
      data: {
        invoiceNumber: "INV-Z-3",
        subtotal: 5000,
        total: 5000,
        paymentMethod: "transfer",
        amountPaid: 5000,
        status: "COMPLETED",
        cashierId: cashier.id,
        shiftId: shift.id,
      },
    });

    // Repair payments: 4,000 cash (counted) + 3,000 card (ignored from drawer cash)
    await prisma.auditLog.create({
      data: {
        userId: cashier.id,
        action: "repair.payment",
        entity: "repair",
        entityId: "r-1",
        details: JSON.stringify({ amount: 4000, paymentMethod: "cash" }),
      },
    });
    await prisma.auditLog.create({
      data: {
        userId: cashier.id,
        action: "repair.payment",
        entity: "repair",
        entityId: "r-2",
        details: JSON.stringify({ amount: 3000, paymentMethod: "card" }),
      },
    });

    // Expense paid out (2,500) + Cash trade-in buyback (6,500)
    await prisma.expense.create({
      data: { title: "Supplies", category: "supplies", amount: 2500, createdById: cashier.id },
    });
    await prisma.tradeIn.create({
      data: {
        referenceNumber: "TI-Z-1",
        sellerName: "Ali",
        sellerPhone: "0550112233",
        sellerIdNumber: "CNI123456",
        brand: "Samsung",
        model: "A54",
        imei: "359999000011111",
        buyPrice: 6500,
        resalePrice: 12000,
        paymentMethod: "cash",
        createdById: cashier.id,
      },
    });

    const metrics = await calculateShiftMetrics({
      id: shift.id,
      userId: cashier.id,
      openingCash: 20000,
      openedAt,
    });

    expect(metrics.totalCashSales).toBe(15000);
    expect(metrics.totalCardSales).toBe(8000);
    expect(metrics.totalTransferSales).toBe(5000);
    expect(metrics.totalRepairCash).toBe(4000);
    expect(metrics.totalExpenses).toBe(2500);
    expect(metrics.totalTradeInCash).toBe(6500);
    expect(metrics.salesCount).toBe(3);
    // 20000 + 15000 + 4000 - 2500 - 6500 = 30000
    expect(metrics.expectedCash).toBe(30000);
  });

  it("validates POS saleItemSchema warrantyDays and syncs SerializedItem + TradeIn lifecycle", async () => {
    expect(
      saleItemSchema.safeParse({ name: "iPhone 15", quantity: 1, unitPrice: 120000, imei: "351111222233334", warrantyDays: 90 }).success
    ).toBe(true);
    expect(
      saleItemSchema.safeParse({ name: "iPhone 15", quantity: 1, unitPrice: 120000, warrantyDays: -5 }).success
    ).toBe(false);

    const product = await prisma.product.create({
      data: { sku: "USED-SYNC-1", name: "iPhone 13 (Used)", category: "phones", costPrice: 60000, sellPrice: 78000, quantity: 1 },
    });
    const serial = await prisma.serializedItem.create({
      data: { productId: product.id, imei: "358888777766665", status: "IN_STOCK" },
    });
    const tradeIn = await prisma.tradeIn.create({
      data: {
        referenceNumber: "TI-SYNC-1",
        sellerName: "Yacine",
        sellerPhone: "0661223344",
        sellerIdNumber: "CNI987654",
        brand: "Apple",
        model: "iPhone 13",
        imei: "358888777766665",
        buyPrice: 60000,
        resalePrice: 78000,
        status: "IN_STOCK",
        productId: product.id,
      },
    });

    const warrantyUntil = new Date(Date.now() + 90 * 86_400_000);
    await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.create({
        data: { invoiceNumber: "INV-SYNC-1", subtotal: 78000, total: 78000, amountPaid: 78000, status: "COMPLETED" },
      });
      await tx.serializedItem.update({
        where: { id: serial.id },
        data: { status: "SOLD", saleId: sale.id, warrantyUntil },
      });
      await tx.tradeIn.update({ where: { id: tradeIn.id }, data: { status: "SOLD" } });
    });

    const soldSerial = await prisma.serializedItem.findUnique({ where: { id: serial.id } });
    const soldTradeIn = await prisma.tradeIn.findUnique({ where: { id: tradeIn.id } });
    expect(soldSerial?.status).toBe("SOLD");
    expect(soldSerial?.warrantyUntil).toBeTruthy();
    expect(soldTradeIn?.status).toBe("SOLD");
  });

  it("normalizes Algerian local and international phones into WhatsApp URLs", async () => {
    const { normalizeWhatsAppPhone, buildWhatsAppUrl } = await import("@/lib/utils");
    expect(normalizeWhatsAppPhone("0550 12 34 56")).toBe("213550123456");
    expect(normalizeWhatsAppPhone("+213 661-99-88-77")).toBe("213661998877");
    expect(normalizeWhatsAppPhone("0033612345678")).toBe("33612345678");
    expect(normalizeWhatsAppPhone("")).toBe("");
    const url = buildWhatsAppUrl("0770123456", "Ready!");
    expect(url).toBe("https://wa.me/213770123456?text=Ready!");
    expect(buildWhatsAppUrl(null, "Hi")).toBeNull();
  });

  it("applies atomic physical stocktake adjustments with StockMovement deltas", async () => {
    const p1 = await prisma.product.create({
      data: { sku: "ST-ITEM-1", name: "Screen OLED", costPrice: 5000, sellPrice: 8000, quantity: 10 },
    });
    const p2 = await prisma.product.create({
      data: { sku: "ST-ITEM-2", name: "Battery Pro", costPrice: 2000, sellPrice: 3500, quantity: 4 },
    });

    const summary = await prisma.$transaction(async (tx) => {
      const updates = [
        { id: p1.id, counted: 8 },
        { id: p2.id, counted: 7 },
      ];
      let netUnits = 0;
      let netValue = 0;
      for (const u of updates) {
        const cur = await tx.product.findUnique({ where: { id: u.id } });
        if (!cur || cur.quantity === u.counted) continue;
        const delta = u.counted - cur.quantity;
        await tx.product.update({ where: { id: u.id }, data: { quantity: u.counted } });
        await tx.stockMovement.create({
          data: {
            productId: u.id,
            type: "ADJUSTMENT",
            quantity: delta,
            beforeQty: cur.quantity,
            afterQty: u.counted,
            reference: "ST-TEST-1",
            reason: "Monthly audit",
          },
        });
        netUnits += delta;
        netValue += delta * Number(cur.costPrice);
      }
      return { netUnits, netValue };
    });

    // p1: -2 * 5000 = -10000; p2: +3 * 2000 = +6000 => netUnits +1, netValue -4000
    expect(summary.netUnits).toBe(1);
    expect(summary.netValue).toBe(-4000);
    expect((await prisma.product.findUnique({ where: { id: p1.id } }))?.quantity).toBe(8);
    expect((await prisma.product.findUnique({ where: { id: p2.id } }))?.quantity).toBe(7);
    expect(await prisma.stockMovement.findMany({ where: { reference: "ST-TEST-1" } })).toHaveLength(2);
  });

  it("filters AuditLog entries by entity and nested user name search", async () => {
    const auditor = await prisma.user.create({
      data: { name: "Nadia Auditor", email: "nadia-audit@shop.dz", password: "hash", role: "ADMIN" },
    });
    await prisma.auditLog.create({
      data: {
        userId: auditor.id,
        action: "inventory.stocktake",
        entity: "product",
        details: JSON.stringify({ reference: "ST-999", adjustedCount: 3 }),
      },
    });
    await prisma.auditLog.create({
      data: {
        userId: auditor.id,
        action: "supplier.payment",
        entity: "supplier",
        details: JSON.stringify({ amount: 50000 }),
      },
    });

    const stocktakeMatches = await prisma.auditLog.findMany({
      where: {
        entity: "product",
        OR: [
          { action: { contains: "stocktake" } },
          { details: { contains: "ST-999" } },
          { user: { name: { contains: "Nadia" } } },
        ],
      },
    });
    expect(stocktakeMatches).toHaveLength(1);
    expect(stocktakeMatches[0].action).toBe("inventory.stocktake");
  });
});
