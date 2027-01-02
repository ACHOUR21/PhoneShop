// ============================================================
// Smart ERP Multi-Business Platform — Dynamic SaaS Plan Server Loader
// Merges Super-Admin DB overrides (SaasPlanConfig) over SAAS_PLANS defaults.
// ============================================================

import { prisma } from "@/lib/prisma";
import {
  getPlanDefinition,
  SAAS_PLAN_LIST,
  toInternalPlanCode,
  type AnyPlanCode,
  type BillingCycle,
  type PlanCode,
  type SaasPlanDefinition,
} from "@/lib/saas-plans";

export interface EffectiveSaasPlan extends SaasPlanDefinition {
  trialDays: number;
}

export async function getEffectivePlanConfig(code?: AnyPlanCode | string | null): Promise<EffectiveSaasPlan> {
  const internalCode: PlanCode = toInternalPlanCode(code);
  const base = getPlanDefinition(internalCode);
  const override = await prisma.saasPlanConfig.findUnique({ where: { code: internalCode } });
  if (!override) {
    return { ...base, trialDays: 14 };
  }
  return {
    ...base,
    monthlyPriceDzd: Number(override.monthlyPriceDzd ?? base.monthlyPriceDzd),
    yearlyPriceDzd: Number(override.yearlyPriceDzd ?? base.yearlyPriceDzd),
    trialDays: Math.max(0, Math.min(90, Number(override.trialDays ?? 14))),
    maxBranches: override.maxBranches === undefined ? base.maxBranches : override.maxBranches,
    maxUsers: override.maxUsers === undefined ? base.maxUsers : override.maxUsers,
    maxMonthlyRepairs:
      override.maxMonthlyRepairs === undefined ? base.maxMonthlyRepairs : override.maxMonthlyRepairs,
  };
}

export async function listEffectivePlans(): Promise<EffectiveSaasPlan[]> {
  const overrides = await prisma.saasPlanConfig.findMany();
  const byCode = new Map<string, Record<string, unknown>>(
    overrides.map((o: Record<string, unknown>) => [String(o.code), o]),
  );
  return SAAS_PLAN_LIST.map((base) => {
    const ov = byCode.get(base.code);
    if (!ov) return { ...base, trialDays: 14 };
    return {
      ...base,
      monthlyPriceDzd: Number(ov.monthlyPriceDzd ?? base.monthlyPriceDzd),
      yearlyPriceDzd: Number(ov.yearlyPriceDzd ?? base.yearlyPriceDzd),
      trialDays: Math.max(0, Math.min(90, Number(ov.trialDays ?? 14))),
      maxBranches: ov.maxBranches === undefined ? base.maxBranches : (ov.maxBranches as number | null),
      maxUsers: ov.maxUsers === undefined ? base.maxUsers : (ov.maxUsers as number | null),
      maxMonthlyRepairs:
        ov.maxMonthlyRepairs === undefined ? base.maxMonthlyRepairs : (ov.maxMonthlyRepairs as number | null),
    };
  });
}

export async function getEffectivePlanPrice(code: AnyPlanCode | string, cycle: BillingCycle): Promise<number> {
  const plan = await getEffectivePlanConfig(code);
  return cycle === "YEARLY" ? plan.yearlyPriceDzd : plan.monthlyPriceDzd;
}
