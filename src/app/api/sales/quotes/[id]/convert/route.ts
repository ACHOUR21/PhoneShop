import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { getSetting } from "@/lib/settings";
import { assertTenantOwnership } from "@/lib/tenant";
import { recordCashLedgerMovement } from "@/lib/treasury-sync";
import { generateTicketNumber } from "@/lib/utils";

interface QuoteItem {
  productId?: string | null;
  name: string;
  quantity: number;
  unitPrice: number;
  total?: number;
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("sales.create");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const paymentMethod = typeof body.paymentMethod === "string" && body.paymentMethod.trim()
      ? body.paymentMethod.trim()
      : "cash";

    const quote = await prisma.salesQuote.findUnique({ where: { id } });
    if (!quote || !assertTenantOwnership(quote.tenantId, auth.tenantId)) {
      return fail("عرض السعر غير موجود", 404);
    }
    if (quote.status === "CONVERTED" || quote.convertedSaleId) {
      return fail("تم تحويل عرض السعر هذا إلى فاتورة مسبقاً", 409);
    }
    if (quote.status === "EXPIRED") {
      return fail("عرض السعر منتهي الصلاحية", 422);
    }

    let items: QuoteItem[] = [];
    try {
      items = JSON.parse(String(quote.itemsJson ?? "[]"));
    } catch {
      items = [];
    }
    if (!Array.isArray(items) || items.length === 0) {
      return fail("عرض السعر لا يحتوي على منتجات", 422);
    }

    const tenant = await prisma.tenant.findUnique({ where: { id: auth.tenantId } });
    const allowNegativeStock = Boolean(tenant?.allowNegativeStock);
    const invoicePrefix =
      (tenant?.invoicePrefix && String(tenant.invoicePrefix).trim()) ||
      (await getSetting("invoice_prefix")) ||
      "INV";
    const invoiceNumber = generateTicketNumber(invoicePrefix);

    const total = Number(quote.total) || 0;
    const actualPaid =
      body.amountPaid === undefined || body.amountPaid === ""
        ? total
        : Math.max(0, Number(body.amountPaid) || 0);
    const saleStatus = actualPaid < total ? "PENDING" : "COMPLETED";

    const result = await prisma.$transaction(async (tx) => {
      // Re-check status inside transaction to prevent concurrent double conversion
      const freshQuote = await tx.salesQuote.findUnique({ where: { id: quote.id } });
      if (!freshQuote || freshQuote.status === "CONVERTED" || freshQuote.convertedSaleId) {
        throw new Error("ALREADY_CONVERTED");
      }

      // Check stock availability atomically before writing
      const stockMap = new Map<string, { name: string; quantity: number }>();
      for (const item of items) {
        if (!item.productId) continue;
        let cached = stockMap.get(item.productId);
        if (!cached) {
          const prod = await tx.product.findUnique({ where: { id: item.productId } });
          if (!prod || !assertTenantOwnership(prod.tenantId, auth.tenantId)) {
            throw new Error(`PRODUCT_NOT_FOUND:${item.name}`);
          }
          cached = { name: prod.name, quantity: Number(prod.quantity) || 0 };
          stockMap.set(item.productId, cached);
        }
        if (!allowNegativeStock && cached.quantity < item.quantity) {
          throw new Error(`LOW_STOCK:${cached.name}:${cached.quantity}`);
        }
        cached.quantity -= item.quantity;
      }

      const openShift = await tx.cashShift.findFirst({
        where: { tenantId: auth.tenantId, userId: auth.userId, status: "OPEN" },
        orderBy: { openedAt: "desc" },
      });

      const sale = await tx.sale.create({
        data: {
          tenantId: auth.tenantId,
          branch: quote.branch || "Main",
          invoiceNumber,
          customerId: quote.customerId || null,
          saleType: quote.saleType || "RETAIL",
          orderMode: "COUNTER",
          subtotal: Number(quote.subtotal) || 0,
          discount: Number(quote.discount) || 0,
          tax: Number(quote.tax) || 0,
          total,
          paymentMethod,
          amountPaid: actualPaid,
          status: saleStatus,
          cashierId: auth.userId,
          shiftId: openShift?.id ?? null,
          notes: quote.notes ? `[${quote.quoteNumber}] ${quote.notes}` : `Converted from ${quote.quoteNumber}`,
          items: {
            create: items.map((i) => ({
              productId: i.productId || null,
              name: i.name,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
              total: Math.round(i.quantity * i.unitPrice * 100) / 100,
            })),
          },
        },
        include: {
          items: true,
          customer: { select: { name: true, phone: true } },
          cashier: { select: { name: true } },
        },
      });

      for (const item of items) {
        if (!item.productId) continue;
        const current = await tx.product.findUnique({ where: { id: item.productId } });
        if (!current) continue;
        const beforeQty = Number(current.quantity) || 0;
        const afterQty = beforeQty - item.quantity;
        await tx.product.update({ where: { id: item.productId }, data: { quantity: afterQty } });
        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            type: "SALE",
            quantity: -item.quantity,
            beforeQty,
            afterQty,
            reference: invoiceNumber,
            reason: `Quote ${quote.quoteNumber} → Sale ${invoiceNumber}`,
            userId: auth.userId,
          },
        });
      }

      const updatedQuote = await tx.salesQuote.update({
        where: { id: quote.id },
        data: { status: "CONVERTED", convertedSaleId: sale.id },
      });

      await recordCashLedgerMovement(tx, {
        tenantId: auth.tenantId,
        branchName: quote.branch || "Main",
        type: "SALE",
        direction: "IN",
        amount: Math.min(actualPaid, total),
        paymentMethod,
        reference: invoiceNumber,
        notes: `Quote ${quote.quoteNumber} → ${invoiceNumber}`,
        userId: auth.userId,
        shiftId: openShift?.id ?? null,
      });

      return { sale, quote: updatedQuote };
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "sales.quote_converted",
      entity: "sales_quote",
      entityId: quote.id,
      afterValue: {
        quoteNumber: quote.quoteNumber,
        saleId: result.sale.id,
        invoiceNumber: result.sale.invoiceNumber,
        total: result.sale.total,
      },
    });

    return ok(result, 201);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "ALREADY_CONVERTED") return fail("تم تحويل عرض السعر هذا إلى فاتورة مسبقاً", 409);
    if (msg.startsWith("PRODUCT_NOT_FOUND:")) return fail(`المنتج غير موجود: ${msg.slice(18)}`, 404);
    if (msg.startsWith("LOW_STOCK:")) {
      const [, name, qty] = msg.split(":");
      return fail(`المخزون غير كافٍ للمنتج ${name} (المتوفر: ${qty})`, 422);
    }
    console.error("convert sales quote error", e);
    return fail("فشل تحويل عرض السعر إلى فاتورة", 500);
  }
}
