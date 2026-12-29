import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireAuth, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import {
  ERP_MODULE_KEYS,
  ERP_MODULES,
  isPlanSufficientForModule,
  resolveEffectiveModules,
  type ErpModuleKey,
} from "@/lib/business-verticals";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  const [tenant, overrides] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: auth.tenantId } }),
    prisma.tenantModule.findMany({ where: { tenantId: auth.tenantId } }),
  ]);
  if (!tenant) return fail("Tenant not found", 404);

  const effective = resolveEffectiveModules(
    tenant.businessTypeCode as string | undefined,
    tenant.planCode,
    overrides as { moduleKey: string; enabled: boolean }[],
  );

  const modules = ERP_MODULE_KEYS.map((key) => {
    const def = ERP_MODULES[key];
    return {
      ...def,
      enabled: effective.includes(key),
      planAllowed: isPlanSufficientForModule(tenant.planCode, key),
    };
  });

  return ok({
    businessTypeCode: tenant.businessTypeCode ?? "phone_repair",
    planCode: tenant.planCode,
    effectiveModules: effective,
    modules,
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await requirePermissionApi("settings.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const moduleKey = String(body?.moduleKey ?? "") as ErpModuleKey;
    const enabled = Boolean(body?.enabled);

    if (!(ERP_MODULE_KEYS as readonly string[]).includes(moduleKey)) {
      return fail("وحدة غير معروفة", 422);
    }
    const def = ERP_MODULES[moduleKey];
    if (def.alwaysEnabled && !enabled) {
      return fail("لا يمكن تعطيل هذه الوحدة الأساسية", 422);
    }

    const tenant = await prisma.tenant.findUnique({ where: { id: auth.tenantId } });
    if (!tenant) return fail("Tenant not found", 404);

    if (enabled && !isPlanSufficientForModule(tenant.planCode, moduleKey)) {
      return fail(
        `هذه الوحدة تتطلب باقة ${def.minPlan} على الأقل — يرجى ترقية اشتراكك من صفحة الاشتراك`,
        403,
      );
    }

    const existing = await prisma.tenantModule.findFirst({
      where: { tenantId: auth.tenantId, moduleKey },
    });
    if (existing) {
      await prisma.tenantModule.update({
        where: { id: existing.id },
        data: { enabled, configJson: body?.config ? JSON.stringify(body.config) : existing.configJson },
      });
    } else {
      await prisma.tenantModule.create({
        data: {
          tenantId: auth.tenantId,
          moduleKey,
          enabled,
          configJson: body?.config ? JSON.stringify(body.config) : null,
        },
      });
    }

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: enabled ? "module.enabled" : "module.disabled",
      entity: "tenantModule",
      entityId: moduleKey,
      afterValue: { moduleKey, enabled },
    });

    const overrides = await prisma.tenantModule.findMany({ where: { tenantId: auth.tenantId } });
    const effectiveModules = resolveEffectiveModules(
      tenant.businessTypeCode as string | undefined,
      tenant.planCode,
      overrides as { moduleKey: string; enabled: boolean }[],
    );

    return ok({ moduleKey, enabled, effectiveModules });
  } catch (e) {
    console.error("toggle module error", e);
    return fail("فشل تحديث حالة الوحدة", 500);
  }
}
