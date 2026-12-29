import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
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
    const allowed = ["name", "phone", "email", "address", "city", "rating", "notes", "balance"] as const;
    const data: Record<string, unknown> = {};
    for (const key of allowed) {
      if (body[key] !== undefined) {
        if (key === "rating") {
          data.rating = Math.min(5, Math.max(1, Math.round(Number(body.rating) || 5)));
        } else {
          data[key] = body[key] === "" ? null : body[key];
        }
      }
    }
    const supplier = await prisma.supplier.update({ where: { id }, data });
    return ok({ supplier });
  } catch {
    return fail("Failed to update supplier", 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("purchasing.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.supplier.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Supplier not found", 404);
    }
    await prisma.supplier.delete({ where: { id } });
    return ok({ deleted: true });
  } catch {
    return fail("Failed to delete supplier", 500);
  }
}
