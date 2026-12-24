import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { getShopSettings } from "@/lib/settings";
import { assertTenantOwnership } from "@/lib/tenant";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const tradeIn = await prisma.tradeIn.findUnique({
    where: { id },
    include: { createdBy: { select: { name: true } } },
  });
  if (!tradeIn || !assertTenantOwnership(tradeIn.tenantId, auth.tenantId)) {
    return fail("Trade-in not found", 404);
  }
  const shop = await getShopSettings();
  return ok({ tradeIn, shop });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.tradeIn.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Trade-in not found", 404);
    }
    const body = await req.json();
    const data: Record<string, unknown> = {};
    if (body.status && ["IN_STOCK", "SOLD", "RETURNED"].includes(body.status)) data.status = body.status;
    if (body.resalePrice !== undefined) data.resalePrice = Number(body.resalePrice) || 0;
    if (body.notes !== undefined) data.notes = body.notes || null;

    const tradeIn = await prisma.tradeIn.update({ where: { id }, data });
    if (body.resalePrice !== undefined && tradeIn.productId) {
      await prisma.product
        .update({ where: { id: tradeIn.productId }, data: { sellPrice: Number(body.resalePrice) || 0 } })
        .catch(() => {});
    }
    return ok({ tradeIn });
  } catch {
    return fail("Failed to update trade-in", 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.tradeIn.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Trade-in not found", 404);
    }
    await prisma.tradeIn.delete({ where: { id } });
    return ok({ deleted: true });
  } catch {
    return fail("Failed to delete trade-in", 500);
  }
}
