import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const body = await req.json();
    const action = body?.action === "receive" ? "receive" : body?.action === "cancel" ? "cancel" : null;
    if (!action) return fail("action must be receive or cancel", 422);

    const existing = await prisma.stockTransfer.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("عملية النقل غير موجودة", 404);
    }
    if (existing.status !== "IN_TRANSIT") {
      return fail("تمت معالجة عملية النقل هذه مسبقًا", 409);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const prod = await tx.product.findUnique({ where: { id: existing.productId } });
      if (prod) {
        const beforeQty = prod.quantity;
        const afterQty = beforeQty + existing.quantity;
        await tx.product.update({ where: { id: prod.id }, data: { quantity: afterQty } });
        await tx.stockMovement.create({
          data: {
            productId: prod.id,
            type: action === "receive" ? "TRANSFER_IN" : "TRANSFER_CANCEL",
            quantity: existing.quantity,
            beforeQty,
            afterQty,
            reference: existing.referenceNumber,
            reason:
              action === "receive"
                ? `استلام نقل مخزون في فرع ${existing.toBranch}`
                : `إلغاء نقل مخزون وإرجاعه إلى ${existing.fromBranch}`,
            userId: auth.userId,
          },
        });
      }

      return tx.stockTransfer.update({
        where: { id },
        data: {
          status: action === "receive" ? "RECEIVED" : "CANCELLED",
          receivedById: auth.userId,
          receivedAt: new Date(),
        },
        include: { product: { select: { id: true, sku: true, name: true } } },
      });
    });

    await logAudit({
      userId: auth.userId,
      action: action === "receive" ? "transfer.received" : "transfer.cancelled",
      entity: "stockTransfer",
      entityId: id,
      details: { referenceNumber: existing.referenceNumber, toBranch: existing.toBranch },
    });

    return ok({ transfer: updated });
  } catch (e) {
    console.error("transfer patch error", e);
    return fail("Failed to update transfer", 500);
  }
}
