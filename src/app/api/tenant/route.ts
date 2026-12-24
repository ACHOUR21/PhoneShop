import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireAuth, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { getTenantOverview } from "@/lib/tenant";

export async function GET() {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  const overview = await getTenantOverview(auth.tenantId);
  if (!overview) return fail("Tenant not found", 404);

  const branches = await prisma.branch.findMany({
    where: { tenantId: auth.tenantId },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
  });

  return ok({ ...overview, branches });
}

export async function PATCH(req: NextRequest) {
  const auth = await requirePermissionApi("settings.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const data: Record<string, unknown> = {};
    const fields = ["name", "phone", "email", "address", "city", "taxId", "logoUrl", "currency", "defaultLanguage"] as const;
    for (const f of fields) {
      if (body[f] !== undefined) {
        data[f] = typeof body[f] === "string" ? body[f].trim() || null : body[f];
      }
    }
    if (data.name === null) return fail("اسم المتجر مطلوب", 422);

    const updated = await prisma.tenant.update({
      where: { id: auth.tenantId },
      data,
    });

    await logAudit({
      userId: auth.userId,
      action: "tenant.updated",
      entity: "tenant",
      entityId: auth.tenantId,
      details: { fields: Object.keys(data) },
    });

    return ok({ tenant: updated });
  } catch (e) {
    console.error("tenant update error", e);
    return fail("Failed to update tenant profile", 500);
  }
}
