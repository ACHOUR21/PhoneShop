import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

const batchSchema = z.object({
  batchNumber: z.string().min(2, "رقم الدفعة مطلوب").max(60),
  warehouseId: z.string().optional(),
  expiryDate: z.string().optional(),
  quantity: z.coerce.number().int().min(1, "الكمية يجب أن تكون 1 على الأقل"),
  unitCost: z.coerce.number().min(0).default(0),
});

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const product = await prisma.product.findUnique({ where: { id } });
  if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) {
    return fail("Product not found", 404);
  }

  const batches = await prisma.productBatch.findMany({
    where: { productId: id },
    include: { warehouse: { select: { id: true, name: true, code: true } } },
    orderBy: [{ expiryDate: "asc" }, { createdAt: "desc" }],
  });

  const now = Date.now();
  const soonCutoff = now + 30 * 86_400_000;
  const enriched = batches.map((b) => {
    const expMs = b.expiryDate ? new Date(b.expiryDate).getTime() : null;
    return {
      ...b,
      isExpired: Boolean(expMs && expMs < now),
      isExpiringSoon: Boolean(expMs && expMs >= now && expMs <= soonCutoff),
    };
  });

  return ok({ data: enriched });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) {
      return fail("Product not found", 404);
    }

    const body = await req.json();
    const parsed = batchSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات الدفعة غير صالحة", 422);
    }

    let resolvedWarehouseId: string | null = null;
    if (parsed.data.warehouseId) {
      const wh = await prisma.warehouse.findUnique({ where: { id: parsed.data.warehouseId } });
      if (!wh || !assertTenantOwnership(wh.tenantId, auth.tenantId)) {
        return fail("المخزن غير موجود", 404);
      }
      resolvedWarehouseId = wh.id;
    }

    const result = await prisma.$transaction(async (tx) => {
      const batch = await tx.productBatch.create({
        data: {
          tenantId: auth.tenantId,
          productId: id,
          warehouseId: resolvedWarehouseId,
          batchNumber: parsed.data.batchNumber.trim(),
          expiryDate: parsed.data.expiryDate ? new Date(parsed.data.expiryDate) : null,
          quantity: parsed.data.quantity,
          unitCost: parsed.data.unitCost || product.costPrice,
        },
      });

      const beforeQty = Number(product.quantity) || 0;
      const afterQty = beforeQty + parsed.data.quantity;
      const newCost =
        parsed.data.unitCost > 0 && afterQty > 0
          ? Math.round(((beforeQty * Number(product.costPrice) + parsed.data.quantity * parsed.data.unitCost) / afterQty) * 100) / 100
          : product.costPrice;

      await tx.product.update({
        where: { id },
        data: { quantity: afterQty, costPrice: newCost, trackBatches: true },
      });

      await tx.stockMovement.create({
        data: {
          productId: id,
          type: "PURCHASE",
          quantity: parsed.data.quantity,
          beforeQty,
          afterQty,
          reference: batch.batchNumber,
          reason: `Batch ${batch.batchNumber}${parsed.data.expiryDate ? ` (EXP: ${parsed.data.expiryDate})` : ""}`,
          userId: auth.userId,
        },
      });

      return { batch, afterQty };
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "product.batch_added",
      entity: "product",
      entityId: id,
      afterValue: { batchNumber: result.batch.batchNumber, quantity: result.batch.quantity, expiryDate: parsed.data.expiryDate ?? null },
    });

    return ok(result, 201);
  } catch (e) {
    console.error("create batch error", e);
    return fail("فشل إضافة الدفعة", 500);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const product = await prisma.product.findUnique({ where: { id } });
  if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) {
    return fail("Product not found", 404);
  }

  const { searchParams } = new URL(req.url);
  const batchId = searchParams.get("batchId");
  if (!batchId) return fail("batchId required", 422);

  const existing = await prisma.productBatch.findFirst({ where: { id: batchId, productId: id } });
  if (!existing) return fail("الدفعة غير موجودة", 404);

  await prisma.$transaction(async (tx) => {
    const beforeQty = Number(product.quantity) || 0;
    const afterQty = Math.max(0, beforeQty - Number(existing.quantity));
    await tx.productBatch.delete({ where: { id: batchId } });
    await tx.product.update({ where: { id }, data: { quantity: afterQty } });
    await tx.stockMovement.create({
      data: {
        productId: id,
        type: "ADJUSTMENT",
        quantity: -(Number(existing.quantity) || 0),
        beforeQty,
        afterQty,
        reference: existing.batchNumber,
        reason: `Batch removed (${existing.batchNumber})`,
        userId: auth.userId,
      },
    });
  });

  return ok({ deleted: true });
}
