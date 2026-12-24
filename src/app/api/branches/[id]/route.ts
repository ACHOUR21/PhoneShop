import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("settings.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.branch.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("الفرع غير موجود", 404);
    }

    const body = await req.json();
    const data: Record<string, unknown> = {};
    if (body.name && String(body.name).trim()) data.name = String(body.name).trim();
    if (body.code && String(body.code).trim()) data.code = String(body.code).trim().toUpperCase().slice(0, 16);
    if (body.phone !== undefined) data.phone = body.phone ? String(body.phone).trim() : null;
    if (body.address !== undefined) data.address = body.address ? String(body.address).trim() : null;
    if (body.city !== undefined) data.city = body.city ? String(body.city).trim() : null;
    if (typeof body.active === "boolean") {
      if (existing.isDefault && !body.active) {
        return fail("لا يمكن تعطيل الفرع الافتراضي", 422);
      }
      data.active = body.active;
    }
    if (body.isDefault === true) {
      await prisma.branch.updateMany({ where: { tenantId: auth.tenantId }, data: { isDefault: false } });
      data.isDefault = true;
      data.active = true;
    }

    const branch = await prisma.branch.update({ where: { id }, data });
    await logAudit({
      userId: auth.userId,
      action: "branch.updated",
      entity: "branch",
      entityId: id,
      details: data,
    });
    return ok({ branch });
  } catch (e) {
    console.error("update branch error", e);
    return fail("Failed to update branch", 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("settings.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.branch.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("الفرع غير موجود", 404);
    }
    if (existing.isDefault) {
      return fail("لا يمكن حذف الفرع الافتراضي للمتجر", 422);
    }

    await prisma.branch.delete({ where: { id } });
    await logAudit({
      userId: auth.userId,
      action: "branch.deleted",
      entity: "branch",
      entityId: id,
      details: { name: existing.name },
    });
    return ok({ deleted: true });
  } catch (e) {
    console.error("delete branch error", e);
    return fail("Failed to delete branch", 500);
  }
}
