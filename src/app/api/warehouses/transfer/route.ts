import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";
import { generateTicketNumber } from "@/lib/utils";

const transferBatchSchema = z.object({
  batchId: z.string().min(1, "يرجى اختيار الدفعة"),
  toWarehouseId: z.string().min(1, "يرجى اختيار المخزن المستلم"),
  quantity: z.coerce.number().int().min(1, "الكمية يجب أن تكون 1 على الأقل"),
  notes: z.string().max(400).optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = transferBatchSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات التحويل غير صالحة", 422);
    }

    const { batchId, toWarehouseId, quantity, notes } = parsed.data;
    const reference = generateTicketNumber("WTRF");

    const result = await prisma.$transaction(async (tx) => {
      const sourceBatch = await tx.productBatch.findUnique({
        where: { id: batchId },
        include: { product: true, warehouse: true },
      });
      if (!sourceBatch || !assertTenantOwnership(sourceBatch.tenantId, auth.tenantId)) {
        throw new Error("BATCH_NOT_FOUND");
      }

      const destWarehouse = await tx.warehouse.findUnique({ where: { id: toWarehouseId } });
      if (!destWarehouse || !destWarehouse.active || !assertTenantOwnership(destWarehouse.tenantId, auth.tenantId)) {
        throw new Error("WAREHOUSE_NOT_FOUND");
      }

      if (sourceBatch.warehouseId === toWarehouseId) {
        throw new Error("SAME_WAREHOUSE");
      }

      const sourceQty = Number(sourceBatch.quantity) || 0;
      if (sourceQty < quantity) {
        throw new Error(`INSUFFICIENT_QTY:${sourceQty}`);
      }

      const remainingSourceQty = sourceQty - quantity;
      let destBatch;

      if (remainingSourceQty === 0) {
        // Move entire batch directly into destination warehouse
        destBatch = await tx.productBatch.update({
          where: { id: sourceBatch.id },
          data: { warehouseId: toWarehouseId },
        });
      } else {
        await tx.productBatch.update({
          where: { id: sourceBatch.id },
          data: { quantity: remainingSourceQty },
        });

        // Merge with matching lot in destination warehouse if present, else create split batch
        const existingDest = await tx.productBatch.findFirst({
          where: {
            tenantId: auth.tenantId,
            productId: sourceBatch.productId,
            warehouseId: toWarehouseId,
            batchNumber: sourceBatch.batchNumber,
          },
        });

        if (existingDest) {
          destBatch = await tx.productBatch.update({
            where: { id: existingDest.id },
            data: { quantity: (Number(existingDest.quantity) || 0) + quantity },
          });
        } else {
          destBatch = await tx.productBatch.create({
            data: {
              tenantId: auth.tenantId,
              productId: sourceBatch.productId,
              warehouseId: toWarehouseId,
              batchNumber: sourceBatch.batchNumber,
              expiryDate: sourceBatch.expiryDate ?? null,
              quantity,
              unitCost: Number(sourceBatch.unitCost) || 0,
            },
          });
        }
      }

      const currentProdQty = Number(sourceBatch.product?.quantity ?? 0);
      await tx.stockMovement.create({
        data: {
          productId: sourceBatch.productId,
          type: "TRANSFER",
          quantity: 0, // Total tenant quantity unchanged; warehouse location changed
          beforeQty: currentProdQty,
          afterQty: currentProdQty,
          reference,
          reason: `Warehouse transfer (${sourceBatch.warehouse?.name ?? "Main"} → ${destWarehouse.name}) ×${quantity} [${sourceBatch.batchNumber}]${notes ? ` — ${notes.trim()}` : ""}`,
          userId: auth.userId,
        },
      });

      return {
        reference,
        movedQuantity: quantity,
        remainingSourceQty,
        fromWarehouseName: sourceBatch.warehouse?.name ?? "Main",
        toWarehouseName: destWarehouse.name,
        destBatch,
      };
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "warehouse.batch_transferred",
      entity: "warehouse",
      entityId: toWarehouseId,
      afterValue: {
        reference: result.reference,
        batchId,
        quantity: result.movedQuantity,
        from: result.fromWarehouseName,
        to: result.toWarehouseName,
      },
    });

    return ok(result, 201);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "BATCH_NOT_FOUND") return fail("الدفعة غير موجودة", 404);
    if (msg === "WAREHOUSE_NOT_FOUND") return fail("المخزن المستلم غير موجود", 404);
    if (msg === "SAME_WAREHOUSE") return fail("المخزن المستلم مطابق للمخزن الحالي", 422);
    if (msg.startsWith("INSUFFICIENT_QTY:")) {
      return fail(`الكمية المتوفرة في الدفعة (${msg.slice(17)}) غير كافية`, 422);
    }
    console.error("warehouse transfer error", e);
    return fail("فشل تحويل الدفعة بين المخازن", 500);
  }
}
