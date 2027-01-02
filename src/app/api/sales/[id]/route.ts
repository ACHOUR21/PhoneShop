import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { getShopSettings } from "@/lib/settings";
import { assertTenantOwnership } from "@/lib/tenant";
import { recordCashLedgerMovement } from "@/lib/treasury-sync";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("sales.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const sale = await prisma.sale.findUnique({
    where: { id },
    include: {
      customer: true,
      cashier: { select: { id: true, name: true } },
      items: { include: { product: { select: { sku: true, name: true } } } },
      serializedItems: true,
    },
  });
  if (!sale || !assertTenantOwnership(sale.tenantId, auth.tenantId)) {
    return fail("Sale not found", 404);
  }
  const shop = await getShopSettings();
  return ok({ sale, shop });
}

// Refund, cancel, or settle balance on a sale
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action ?? "");

  if (action === "refund" || action === "cancel") {
    const auth = await requirePermissionApi("sales.refund");
    if (isAuthResponse(auth)) return auth;

    const { id } = await params;
    const reason = String(body?.reason ?? "").trim() || (action === "refund" ? "Customer refund" : "Sale cancelled");
    const targetStatus = action === "refund" ? "REFUNDED" : "CANCELLED";

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const sale = await tx.sale.findUnique({ where: { id }, include: { items: true } });
        if (!sale || !assertTenantOwnership(sale.tenantId, auth.tenantId)) throw new Error("NOT_FOUND");
        if (sale.status === "REFUNDED" || sale.status === "CANCELLED") {
          throw new Error("ALREADY_REVERSED");
        }

        // Restore stock for each linked product
        for (const item of sale.items as { productId: string | null; quantity: number }[]) {
          if (!item.productId) continue;
          const product = await tx.product.findUnique({ where: { id: item.productId } });
          if (product) {
            const beforeQty = product.quantity;
            const afterQty = beforeQty + item.quantity;
            await tx.product.update({ where: { id: item.productId }, data: { quantity: afterQty } });
            await tx.stockMovement.create({
              data: {
                productId: item.productId,
                type: "REFUND",
                quantity: item.quantity,
                beforeQty,
                afterQty,
                reference: sale.invoiceNumber,
                reason: `${targetStatus}: ${reason}`,
                userId: auth.userId,
              },
            });
          }
        }

        // Release any IMEI serials tied to this sale and sync trade-in lifecycle
        const soldSerials = await tx.serializedItem.findMany({ where: { saleId: id } });
        await tx.serializedItem.updateMany({
          where: { saleId: id },
          data: { status: "IN_STOCK", saleId: null, warrantyUntil: null },
        });
        for (const s of soldSerials) {
          const tradeIn = await tx.tradeIn.findUnique({ where: { imei: s.imei } });
          if (tradeIn && tradeIn.status === "SOLD") {
            await tx.tradeIn.update({
              where: { id: tradeIn.id },
              data: { status: "IN_STOCK" },
            });
          }
        }

        const reversed = await tx.sale.update({
          where: { id },
          data: { status: targetStatus, refundReason: reason, refundedAt: new Date() },
          include: { items: true },
        });

        const cashOut = Math.min(Number(sale.amountPaid) || 0, Number(sale.total) || 0);
        if (cashOut > 0) {
          await recordCashLedgerMovement(tx, {
            tenantId: auth.tenantId,
            branchName: sale.branch,
            type: "SALE",
            direction: "OUT",
            amount: cashOut,
            paymentMethod: sale.paymentMethod,
            reference: `${sale.invoiceNumber}-REF`,
            notes: `${targetStatus}: ${reason}`,
            userId: auth.userId,
          });
        }

        return reversed;
      });

      await logAudit({
        userId: auth.userId,
        tenantId: auth.tenantId,
        action: `sale.${action}`,
        entity: "sale",
        entityId: id,
        details: { invoiceNumber: updated.invoiceNumber, reason },
      });

      return ok({ sale: updated });
    } catch (e) {
      if (e instanceof Error && e.message === "NOT_FOUND") return fail("Sale not found", 404);
      if (e instanceof Error && e.message === "ALREADY_REVERSED") return fail("Sale already refunded or cancelled", 400);
      console.error("refund sale error", e);
      return fail("Failed to reverse sale", 500);
    }
  }

  // Settle remaining balance on a PENDING (credit) sale
  if (action === "pay") {
    const auth = await requirePermissionApi("sales.create");
    if (isAuthResponse(auth)) return auth;

    const { id } = await params;
    const amount = Number(body?.amount) || 0;
    const paymentMethod = typeof body?.paymentMethod === "string" ? body.paymentMethod : "cash";
    if (amount <= 0) return fail("Payment amount must be greater than 0", 422);

    const sale = await prisma.sale.findUnique({ where: { id } });
    if (!sale || !assertTenantOwnership(sale.tenantId, auth.tenantId)) {
      return fail("Sale not found", 404);
    }
    const nextPaid = Number(sale.amountPaid) + amount;
    const nextStatus = nextPaid >= Number(sale.total) ? "COMPLETED" : "PENDING";

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.sale.update({
        where: { id },
        data: { amountPaid: nextPaid, status: nextStatus },
      });
      await recordCashLedgerMovement(tx, {
        tenantId: auth.tenantId,
        branchName: sale.branch,
        type: "SALE",
        direction: "IN",
        amount,
        paymentMethod,
        reference: `${sale.invoiceNumber}-BAL`,
        notes: `Balance settlement (${sale.invoiceNumber})`,
        userId: auth.userId,
      });
      return saved;
    });
    return ok({ sale: updated });
  }

  return fail("Unknown action", 400);
}
