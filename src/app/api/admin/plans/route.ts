import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requireSuperAdminApi } from "@/lib/api-helpers";
import { extractRequestIp, logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { toInternalPlanCode } from "@/lib/saas-plans";
import { getEffectivePlanConfig, listEffectivePlans } from "@/lib/saas-plans-server";

const updatePlanSchema = z.object({
  code: z.enum(["STARTER", "PRO", "BUSINESS", "FREE", "SILVER", "GOLD"]),
  monthlyPriceDzd: z.coerce.number().min(0).max(1_000_000),
  yearlyPriceDzd: z.coerce.number().min(0).max(10_000_000),
  trialDays: z.coerce.number().int().min(0).max(90).default(14),
  maxBranches: z.union([z.coerce.number().int().min(1).max(500), z.null()]).optional(),
  maxUsers: z.union([z.coerce.number().int().min(1).max(5000), z.null()]).optional(),
  maxMonthlyRepairs: z.union([z.coerce.number().int().min(1).max(100000), z.null()]).optional(),
});

export async function GET() {
  const auth = await requireSuperAdminApi();
  if (isAuthResponse(auth)) return auth;

  const plans = await listEffectivePlans();
  return ok({ plans });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireSuperAdminApi();
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = updatePlanSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Invalid plan config", 422);
    }

    const code = toInternalPlanCode(parsed.data.code);
    const before = await getEffectivePlanConfig(code);

    const existing = await prisma.saasPlanConfig.findUnique({ where: { code } });
    const data = {
      monthlyPriceDzd: parsed.data.monthlyPriceDzd,
      yearlyPriceDzd: parsed.data.yearlyPriceDzd,
      trialDays: parsed.data.trialDays,
      maxBranches: parsed.data.maxBranches === undefined ? before.maxBranches : parsed.data.maxBranches,
      maxUsers: parsed.data.maxUsers === undefined ? before.maxUsers : parsed.data.maxUsers,
      maxMonthlyRepairs:
        parsed.data.maxMonthlyRepairs === undefined ? before.maxMonthlyRepairs : parsed.data.maxMonthlyRepairs,
    };

    if (existing) {
      await prisma.saasPlanConfig.update({ where: { code }, data });
    } else {
      await prisma.saasPlanConfig.create({ data: { code, ...data } });
    }

    const updated = await getEffectivePlanConfig(code);
    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "saas.plan_updated",
      entity: "saas_plan",
      entityId: code,
      beforeValue: {
        monthlyPriceDzd: before.monthlyPriceDzd,
        yearlyPriceDzd: before.yearlyPriceDzd,
        trialDays: before.trialDays,
      },
      afterValue: {
        monthlyPriceDzd: updated.monthlyPriceDzd,
        yearlyPriceDzd: updated.yearlyPriceDzd,
        trialDays: updated.trialDays,
      },
      ip: extractRequestIp(req),
    });

    return ok({ plan: updated });
  } catch (e) {
    console.error("update saas plan error", e);
    return fail("Failed to update plan configuration", 500);
  }
}
