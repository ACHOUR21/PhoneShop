import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { extractRequestIp, logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const product = await prisma.product.findUnique({
    where: { id },
    include: {
      stockMovements: {
        include: { user: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 50,
      },
      serializedItems: {
        orderBy: { createdAt: "desc" },
        take: 100,
      },
    },
  });
  if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) {
    return fail("Product not found", 404);
  }
  return ok({ product });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Product not found", 404);
    }

    const body = await req.json();
    const allowed = [
      "sku",
      "name",
      "category",
      "brand",
      "description",
      "unit",
      "costPrice",
      "sellPrice",
      "wholesalePrice",
      "quantity",
      "minQuantity",
      "trackBatches",
      "trackVariants",
      "customValuesJson",
    ] as const;
    const data: Record<string, unknown> = {};
    const before: Record<string, unknown> = {};
    for (const key of allowed) {
      if (body[key] !== undefined) {
        before[key] = (existing as Record<string, unknown>)[key] ?? null;
        data[key] = body[key];
      }
    }

    const product = await prisma.$transaction(async (tx) => {
      const updated = await tx.product.update({ where: { id }, data });
      if (typeof data.quantity === "number" && data.quantity !== existing.quantity) {
        const delta = data.quantity - existing.quantity;
        await tx.stockMovement.create({
          data: {
            productId: id,
            type: "ADJUSTMENT",
            quantity: delta,
            beforeQty: existing.quantity,
            afterQty: data.quantity,
            reason: body.reason ? String(body.reason) : "Manual edit",
            userId: auth.userId,
          },
        });
      }
      return updated;
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "product.updated",
      entity: "product",
      entityId: id,
      beforeValue: before,
      afterValue: data,
      details: data,
      ip: extractRequestIp(req),
    });

    return ok({ product });
  } catch {
    return fail("Failed to update product", 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Product not found", 404);
    }
    const deleted = await prisma.product.delete({ where: { id } });
    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "product.deleted",
      entity: "product",
      entityId: id,
      details: { sku: deleted.sku, name: deleted.name },
    });
    return ok({ deleted: true });
  } catch {
    return fail("Failed to delete product (it may be used in sales)", 400);
  }
}
