import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { ERP_ROLE_PERMISSIONS, ERP_ROLES, PERMISSIONS } from "@/lib/rbac";
import { assertTenantOwnership } from "@/lib/tenant";

const customRoleSchema = z.object({
  name: z.string().min(2, "اسم الدور مطلوب").max(60),
  description: z.string().max(300).optional(),
  permissions: z.array(z.string()).min(1, "يرجى اختيار صلاحية واحدة على الأقل"),
});

export async function GET() {
  const auth = await requirePermissionApi("users.manage");
  if (isAuthResponse(auth)) return auth;

  const customRoles = await prisma.customRole.findMany({
    where: { tenantId: auth.tenantId },
    orderBy: { createdAt: "desc" },
  });

  const systemRoles = ERP_ROLES.map((code) => ({
    code,
    permissions: ERP_ROLE_PERMISSIONS[code],
    isSystem: true,
  }));

  return ok({
    allPermissions: PERMISSIONS,
    systemRoles,
    customRoles: customRoles.map((r) => ({
      ...r,
      permissions: (() => {
        try {
          return JSON.parse(String(r.permissionsJson || "[]"));
        } catch {
          return [];
        }
      })(),
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("roles.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = customRoleSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات الدور غير صالحة", 422);
    }

    const validPerms = parsed.data.permissions.filter((p) =>
      (PERMISSIONS as readonly string[]).includes(p),
    );
    if (validPerms.length === 0) return fail("لم يتم تحديد أي صلاحية صالحة", 422);

    const role = await prisma.customRole.create({
      data: {
        tenantId: auth.tenantId,
        name: parsed.data.name.trim(),
        description: parsed.data.description?.trim() || null,
        permissionsJson: JSON.stringify(Array.from(new Set(validPerms))),
        isSystem: false,
      },
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "role.created",
      entity: "customRole",
      entityId: role.id,
      afterValue: { name: role.name, permissions: validPerms },
    });

    return ok({ role: { ...role, permissions: validPerms } }, 201);
  } catch (e) {
    console.error("create custom role error", e);
    return fail("فشل إنشاء الدور المخصص", 500);
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requirePermissionApi("roles.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const id = String(body?.id ?? "");
    if (!id) return fail("id required", 422);

    const existing = await prisma.customRole.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("الدور غير موجود", 404);
    }

    const parsed = customRoleSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات الدور غير صالحة", 422);
    }
    const validPerms = Array.from(
      new Set(parsed.data.permissions.filter((p) => (PERMISSIONS as readonly string[]).includes(p))),
    );

    const updated = await prisma.customRole.update({
      where: { id },
      data: {
        name: parsed.data.name.trim(),
        description: parsed.data.description?.trim() || null,
        permissionsJson: JSON.stringify(validPerms),
      },
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "role.updated",
      entity: "customRole",
      entityId: id,
      beforeValue: { name: existing.name, permissionsJson: existing.permissionsJson },
      afterValue: { name: updated.name, permissions: validPerms },
    });

    return ok({ role: { ...updated, permissions: validPerms } });
  } catch (e) {
    console.error("update custom role error", e);
    return fail("فشل تعديل الدور المخصص", 500);
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requirePermissionApi("roles.manage");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return fail("id required", 422);

  const existing = await prisma.customRole.findUnique({ where: { id } });
  if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
    return fail("الدور غير موجود", 404);
  }

  // Clear assignment on users cleanly before deleting
  await prisma.user.updateMany({ where: { customRoleId: id }, data: { customRoleId: null } });
  await prisma.customRole.delete({ where: { id } });

  await logAudit({
    userId: auth.userId,
    tenantId: auth.tenantId,
    action: "role.deleted",
    entity: "customRole",
    entityId: id,
    beforeValue: { name: existing.name },
  });

  return ok({ deleted: true });
}
