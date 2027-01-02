import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { extractRequestIp, logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("purchasing.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const supplier = await prisma.supplier.findUnique({
    where: { id },
    include: { purchaseOrders: { orderBy: { createdAt: "desc" }, take: 50 } },
  });
  if (!supplier || !assertTenantOwnership(supplier.tenantId, auth.tenantId)) {
    return fail("Supplier not found", 404);
  }
  return ok({ supplier });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("purchasing.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.supplier.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Supplier not found", 404);
    }
    const body = await req.json();
    const allowed = ["name", "phone", "email", "address", "city", "rating", "notes", "balance", "customValuesJson"] as const;
    const data: Record<string, unknown> = {};
    const before: Record<string, unknown> = {};
    for (const key of allowed) {
      if (body[key] !== undefined) {
        before[key] = (existing as Record<string, unknown>)[key] ?? null;
        if (key === "rating") {
          data.rating = Math.min(5, Math.max(1, Math.round(Number(body.rating) || 5)));
        } else {
          data[key] = body[key] === "" ? null : body[key];
        }
      }
    }
    const supplier = await prisma.supplier.update({ where: { id }, data });
    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "supplier.updated",
      entity: "supplier",
      entityId: id,
      beforeValue: before,
      afterValue: data,
      ip: extractRequestIp(req),
    });
    return ok({ supplier });
  } catch {
    return fail("Failed to update supplier", 500);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("purchasing.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.supplier.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Supplier not found", 404);
    }
    await prisma.supplier.delete({ where: { id } });
    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "supplier.deleted",
      entity: "supplier",
      entityId: id,
      beforeValue: { name: existing.name, balance: existing.balance },
      ip: extractRequestIp(req),
    });
    return ok({ deleted: true });
  } catch {
    return fail("Failed to delete supplier", 500);
  }
}
