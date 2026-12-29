import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireAuth, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { BUSINESS_TYPE_CODES, getBusinessVertical } from "@/lib/business-verticals";
import { prisma } from "@/lib/prisma";
import { getTenantOverview } from "@/lib/tenant";

export async function GET() {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  const overview = await getTenantOverview(auth.tenantId);
  if (!overview) return fail("Tenant not found", 404);

  const [branches, warehouses, customFields, customRoles] = await Promise.all([
    prisma.branch.findMany({
      where: { tenantId: auth.tenantId },
      orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    }),
    prisma.warehouse.findMany({
      where: { tenantId: auth.tenantId, active: true },
      orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    }),
    prisma.customFieldDefinition.findMany({
      where: { tenantId: auth.tenantId, active: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.customRole.findMany({
      where: { tenantId: auth.tenantId },
      orderBy: { name: "asc" },
    }),
  ]);

  return ok({ ...overview, branches, warehouses, customFields, customRoles });
}

export async function PATCH(req: NextRequest) {
  const auth = await requirePermissionApi("settings.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const before = await prisma.tenant.findUnique({ where: { id: auth.tenantId } });
    const body = await req.json();
    const data: Record<string, unknown> = {};
    const stringFields = [
      "name",
      "phone",
      "email",
      "address",
      "city",
      "taxId",
      "logoUrl",
      "currency",
      "defaultLanguage",
      "primaryColor",
      "accentColor",
      "invoicePrefix",
    ] as const;

    for (const f of stringFields) {
      if (body[f] !== undefined) {
        data[f] = typeof body[f] === "string" ? body[f].trim() || null : body[f];
      }
    }

    if (body.businessTypeCode !== undefined) {
      const code = String(body.businessTypeCode).trim();
      if (!(BUSINESS_TYPE_CODES as readonly string[]).includes(code)) {
        return fail("نشاط تجاري غير مدعوم", 422);
      }
      data.businessTypeCode = code;
    }

    if (body.taxRate !== undefined) {
      const rate = Number(body.taxRate);
      if (Number.isNaN(rate) || rate < 0 || rate > 100) return fail("نسبة الضريبة غير صالحة", 422);
      data.taxRate = rate;
    }

    if (typeof body.allowNegativeStock === "boolean") {
      data.allowNegativeStock = body.allowNegativeStock;
    }

    if (data.name === null) return fail("اسم المؤسسة مطلوب", 422);

    const updated = await prisma.tenant.update({
      where: { id: auth.tenantId },
      data,
    });

    // If businessTypeCode changed and resetModulesToVertical is true, clear manual overrides
    if (body.businessTypeCode && body.resetModulesToVertical === true) {
      await prisma.tenantModule.deleteMany({ where: { tenantId: auth.tenantId } });
    }

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "tenant.updated",
      entity: "tenant",
      entityId: auth.tenantId,
      beforeValue: before ? { name: before.name, businessTypeCode: before.businessTypeCode, primaryColor: before.primaryColor } : null,
      afterValue: { name: updated.name, businessTypeCode: updated.businessTypeCode, primaryColor: updated.primaryColor },
      details: { fields: Object.keys(data) },
    });

    return ok({
      tenant: updated,
      vertical: getBusinessVertical(updated.businessTypeCode as string | undefined),
    });
  } catch (e) {
    console.error("tenant update error", e);
    return fail("Failed to update tenant profile", 500);
  }
}
