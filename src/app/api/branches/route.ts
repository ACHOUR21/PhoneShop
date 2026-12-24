import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireAuth, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantQuota } from "@/lib/tenant";

export async function GET() {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  const branches = await prisma.branch.findMany({
    where: { tenantId: auth.tenantId },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
  });

  return ok({ branches });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("settings.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const quota = await assertTenantQuota(auth.tenantId, "branch");
    if (!quota.allowed) return fail(quota.message, 403);

    const body = await req.json();
    const name = String(body?.name ?? "").trim();
    if (name.length < 2) return fail("اسم الفرع مطلوب (حرفان على الأقل)", 422);

    const code =
      String(body?.code ?? "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, "")
        .slice(0, 16) || name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "BR";

    const isDefault = Boolean(body?.isDefault);
    if (isDefault) {
      await prisma.branch.updateMany({
        where: { tenantId: auth.tenantId },
        data: { isDefault: false },
      });
    }

    const branch = await prisma.branch.create({
      data: {
        tenantId: auth.tenantId,
        name,
        code,
        phone: body?.phone ? String(body.phone).trim() : null,
        address: body?.address ? String(body.address).trim() : null,
        city: body?.city ? String(body.city).trim() : null,
        isDefault,
        active: true,
      },
    });

    await logAudit({
      userId: auth.userId,
      action: "branch.created",
      entity: "branch",
      entityId: branch.id,
      details: { name: branch.name, code: branch.code, tenantId: auth.tenantId },
    });

    return ok({ branch }, 201);
  } catch (e) {
    console.error("create branch error", e);
    return fail("Failed to create branch", 500);
  }
}
