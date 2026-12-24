import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";
import { stockAdjustmentSchema } from "@/lib/validators";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const body = await req.json();
    const parsed = stockAdjustmentSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input", 422);

    const { delta, reason } = parsed.data;
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Product not found", 404);
    }

    const afterQty = existing.quantity + delta;
    if (afterQty < 0) return fail(`Insufficient stock (current: ${existing.quantity})`, 422);

    const result = await prisma.$transaction(async (tx) => {
      const product = await tx.product.update({
        where: { id },
        data: { quantity: afterQty },
      });
      const movement = await tx.stockMovement.create({
        data: {
          productId: id,
          type: "ADJUSTMENT",
          quantity: delta,
          beforeQty: existing.quantity,
          afterQty,
          reason,
          userId: auth.userId,
        },
      });
      return { product, movement };
    });

    await logAudit({
      userId: auth.userId,
      action: "inventory.adjusted",
      entity: "product",
      entityId: id,
      details: { delta, beforeQty: existing.quantity, afterQty, reason },
    });

    return ok(result);
  } catch (e) {
    console.error("stock adjust error", e);
    return fail("Failed to adjust stock", 500);
  }
}
