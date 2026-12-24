import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

interface ReceiveEntry {
  itemId: string;
  qty: number;
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("purchasing.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const body = await req.json();
    const order = await prisma.purchaseOrder.findUnique({ where: { id }, include: { items: true } });
    if (!order || !assertTenantOwnership(order.tenantId, auth.tenantId)) {
      return fail("Order not found", 404);
    }

    if (order.status === "CANCELLED") {
      return fail("Cancelled purchase order cannot be modified", 400);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const items = order.items as {
        id: string;
        productId: string | null;
        name: string;
        quantity: number;
        unitCost: number;
        received: number;
      }[];

      // Determine receiving map: either explicit partial receive entries OR full receipt
      const receiveMap = new Map<string, number>();
      if (Array.isArray(body.receivedItems)) {
        for (const entry of body.receivedItems as ReceiveEntry[]) {
          const q = Math.max(0, Math.floor(Number(entry.qty) || 0));
          if (q > 0) receiveMap.set(entry.itemId, q);
        }
      } else if (body.status === "RECEIVED" && order.status !== "RECEIVED") {
        for (const it of items) {
          const remaining = Math.max(0, it.quantity - (it.received ?? 0));
          if (remaining > 0) receiveMap.set(it.id, remaining);
        }
      }

      const addToStock = body.addToStock !== false;
      let allReceived = true;
      let anyReceived = false;
      let receivedValue = 0;

      for (const it of items) {
        const delta = Math.min(receiveMap.get(it.id) ?? 0, Math.max(0, it.quantity - (it.received ?? 0)));
        const newReceived = (it.received ?? 0) + delta;
        if (newReceived > 0) anyReceived = true;
        if (newReceived < it.quantity) allReceived = false;

        if (delta > 0) {
          receivedValue += delta * (Number(it.unitCost) || 0);
          await tx.purchaseItem.update({
            where: { id: it.id },
            data: { received: newReceived },
          });

          if (addToStock && it.productId) {
            const product = await tx.product.findUnique({ where: { id: it.productId } });
            if (product && assertTenantOwnership(product.tenantId, auth.tenantId)) {
              const beforeQty = Number(product.quantity) || 0;
              const afterQty = beforeQty + delta;
              const newCost =
                it.unitCost > 0 && afterQty > 0
                  ? Math.round(((beforeQty * Number(product.costPrice) + delta * it.unitCost) / afterQty) * 100) / 100
                  : product.costPrice;

              await tx.product.update({
                where: { id: it.productId },
                data: { quantity: afterQty, costPrice: newCost },
              });
              await tx.stockMovement.create({
                data: {
                  productId: it.productId,
                  type: "PURCHASE",
                  quantity: delta,
                  beforeQty,
                  afterQty,
                  reference: order.poNumber,
                  reason: `PO ${order.poNumber} (${order.supplier})`,
                  userId: auth.userId,
                },
              });
            }
          }
        }
      }

      if (receivedValue > 0 && order.supplierId) {
        await tx.supplier.update({
          where: { id: order.supplierId },
          data: { balance: { increment: receivedValue } },
        });
      }

      let nextStatus = body.status ?? order.status;
      if (receiveMap.size > 0) {
        nextStatus = allReceived ? "RECEIVED" : anyReceived ? "PARTIAL" : order.status;
      }

      return tx.purchaseOrder.update({
        where: { id },
        data: {
          status: nextStatus,
          receivedDate: nextStatus === "RECEIVED" ? new Date() : order.receivedDate,
          notes: body.notes !== undefined ? body.notes : order.notes,
        },
        include: { items: true },
      });
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "po.updated",
      entity: "purchaseOrder",
      entityId: id,
      details: { poNumber: order.poNumber, from: order.status, to: updated.status },
    });

    return ok({ order: updated });
  } catch (e) {
    console.error("update PO error", e);
    return fail("Failed to update order", 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("purchasing.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.purchaseOrder.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Order not found", 404);
    }
    const deleted = await prisma.purchaseOrder.delete({ where: { id } });
    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "po.deleted",
      entity: "purchaseOrder",
      entityId: id,
      details: { poNumber: deleted.poNumber },
    });
    return ok({ deleted: true });
  } catch {
    return fail("Failed to delete order", 500);
  }
}
