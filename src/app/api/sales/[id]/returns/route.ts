import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";
import { recordCashLedgerMovement } from "@/lib/treasury-sync";
import { generateTicketNumber } from "@/lib/utils";

const returnSchema = z.object({
  type: z.enum(["RETURN", "EXCHANGE"]).default("RETURN"),
  reason: z.string().min(3, "يرجى ذكر سبب الإرجاع أو الاستبدال").max(500),
  items: z
    .array(
      z.object({
        productId: z.string().optional(),
        name: z.string().min(1),
        quantity: z.coerce.number().int().min(1),
        unitPrice: z.coerce.number().min(0),
      }),
    )
    .min(1, "يرجى اختيار منتج واحد على الأقل"),
  exchangeItem: z
    .object({
      productId: z.string().min(1),
      quantity: z.coerce.number().int().min(1).default(1),
    })
    .optional(),
});

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("sales.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const sale = await prisma.sale.findUnique({ where: { id } });
  if (!sale || !assertTenantOwnership(sale.tenantId, auth.tenantId)) {
    return fail("Sale not found", 404);
  }

  const returns = await prisma.saleReturn.findMany({
    where: { saleId: id },
    include: { createdBy: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
  });
  return ok({ data: returns });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("sales.refund");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const sale = await prisma.sale.findUnique({ where: { id }, include: { items: true } });
    if (!sale || !assertTenantOwnership(sale.tenantId, auth.tenantId)) {
      return fail("Sale not found", 404);
    }

    const body = await req.json();
    const parsed = returnSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات الإرجاع غير صالحة", 422);
    }

    const { type, reason, items, exchangeItem } = parsed.data;
    const returnNumber = generateTicketNumber(type === "EXCHANGE" ? "EXC" : "RET");
    const refundAmount = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);

    const record = await prisma.$transaction(async (tx) => {
      // Restore returned items back into inventory with documented StockMovement
      for (const item of items) {
        if (!item.productId) continue;
        const product = await tx.product.findUnique({ where: { id: item.productId } });
        if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) continue;
        const beforeQty = Number(product.quantity) || 0;
        const afterQty = beforeQty + item.quantity;
        await tx.product.update({ where: { id: item.productId }, data: { quantity: afterQty } });
        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            type: "REFUND",
            quantity: item.quantity,
            beforeQty,
            afterQty,
            reference: returnNumber,
            reason: `${type} (${sale.invoiceNumber}): ${reason}`,
            userId: auth.userId,
          },
        });
      }

      // If EXCHANGE, deduct replacement product atomically
      if (type === "EXCHANGE" && exchangeItem?.productId) {
        const rep = await tx.product.findUnique({ where: { id: exchangeItem.productId } });
        if (!rep || !assertTenantOwnership(rep.tenantId, auth.tenantId)) {
          throw new Error("EXCHANGE_PRODUCT_NOT_FOUND");
        }
        if (rep.quantity < exchangeItem.quantity) {
          throw new Error(`LOW_STOCK:${rep.name}`);
        }
        const beforeQty = Number(rep.quantity);
        const afterQty = beforeQty - exchangeItem.quantity;
        await tx.product.update({ where: { id: rep.id }, data: { quantity: afterQty } });
        await tx.stockMovement.create({
          data: {
            productId: rep.id,
            type: "SALE",
            quantity: -exchangeItem.quantity,
            beforeQty,
            afterQty,
            reference: returnNumber,
            reason: `Exchange outbound (${sale.invoiceNumber}): ${reason}`,
            userId: auth.userId,
          },
        });
      }

      const created = await tx.saleReturn.create({
        data: {
          tenantId: auth.tenantId,
          saleId: id,
          returnNumber,
          type,
          itemsJson: JSON.stringify(items),
          refundAmount: type === "EXCHANGE" ? 0 : refundAmount,
          reason: reason.trim(),
          createdById: auth.userId,
        },
      });

      if (type === "RETURN" && refundAmount > 0) {
        await recordCashLedgerMovement(tx, {
          tenantId: auth.tenantId,
          branchName: sale.branch,
          type: "SALE",
          direction: "OUT",
          amount: refundAmount,
          paymentMethod: typeof body?.paymentMethod === "string" ? body.paymentMethod : sale.paymentMethod,
          reference: returnNumber,
          notes: `Return (${sale.invoiceNumber}): ${reason}`,
          userId: auth.userId,
        });
      }

      return created;
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: type === "EXCHANGE" ? "sale.exchanged" : "sale.partial_return",
      entity: "sale",
      entityId: id,
      afterValue: { returnNumber, type, refundAmount: record.refundAmount, reason },
    });

    return ok({ saleReturn: record }, 201);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "EXCHANGE_PRODUCT_NOT_FOUND") return fail("منتج الاستبدال غير موجود", 404);
    if (msg.startsWith("LOW_STOCK:")) return fail(`المخزون غير كافٍ لمنتج الاستبدال (${msg.split(":")[1]})`, 422);
    console.error("sale return error", e);
    return fail("فشل تسجيل عملية الإرجاع/الاستبدال", 500);
  }
}
