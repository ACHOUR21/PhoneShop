import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

const warehouseSchema = z.object({
  name: z.string().min(2, "اسم المخزن مطلوب").max(80),
  code: z.string().min(2, "رمز المخزن مطلوب").max(20),
  branchName: z.string().min(1).max(60).default("Main"),
});

export async function GET() {
  const auth = await requirePermissionApi("inventory.view");
  if (isAuthResponse(auth)) return auth;

  const warehouses = await prisma.warehouse.findMany({
    where: { tenantId: auth.tenantId, active: true },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
  });
  return ok({ data: warehouses });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = warehouseSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات المخزن غير صالحة", 422);
    }

    const warehouse = await prisma.warehouse.create({
      data: {
        tenantId: auth.tenantId,
        name: parsed.data.name.trim(),
        code: parsed.data.code.trim().toUpperCase(),
        branchName: parsed.data.branchName.trim(),
        isDefault: false,
        active: true,
      },
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "warehouse.created",
      entity: "warehouse",
      entityId: warehouse.id,
      afterValue: parsed.data,
    });

    return ok({ warehouse }, 201);
  } catch (e) {
    console.error("create warehouse error", e);
    return fail("فشل إنشاء المخزن", 500);
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return fail("id required", 422);

  const existing = await prisma.warehouse.findUnique({ where: { id } });
  if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
    return fail("المخزن غير موجود", 404);
  }
  if (existing.isDefault) return fail("لا يمكن حذف المخزن الرئيسي", 400);

  await prisma.warehouse.update({ where: { id }, data: { active: false } });
  await logAudit({
    userId: auth.userId,
    tenantId: auth.tenantId,
    action: "warehouse.deactivated",
    entity: "warehouse",
    entityId: id,
  });

  return ok({ deleted: true });
}
