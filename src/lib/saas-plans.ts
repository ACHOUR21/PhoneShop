// ============================================================
// PhoneShop Pro - Browser-safe SaaS Plans & Quotas Catalog
// Zero Node.js / DB imports so UI & server share one source of truth.
// ============================================================

export type PlanCode = "STARTER" | "PRO" | "BUSINESS";
export type BillingCycle = "MONTHLY" | "YEARLY";
export type SubscriptionStatus = "TRIAL" | "ACTIVE" | "PAST_DUE" | "SUSPENDED" | "CANCELLED";

export interface SaasPlanDefinition {
  code: PlanCode;
  monthlyPriceDzd: number;
  yearlyPriceDzd: number;
  maxBranches: number | null;       // null = unlimited
  maxUsers: number | null;          // null = unlimited
  maxMonthlyRepairs: number | null; // null = unlimited
  whiteLabelTracking: boolean;
  interBranchTransfer: boolean;
  advancedAnalytics: boolean;
  prioritySupport: boolean;
}

export const SAAS_PLANS: Record<PlanCode, SaasPlanDefinition> = {
  STARTER: {
    code: "STARTER",
    monthlyPriceDzd: 0,
    yearlyPriceDzd: 0,
    maxBranches: 1,
    maxUsers: 2,
    maxMonthlyRepairs: 100,
    whiteLabelTracking: false,
    interBranchTransfer: false,
    advancedAnalytics: false,
    prioritySupport: false,
  },
  PRO: {
    code: "PRO",
    monthlyPriceDzd: 3500,
    yearlyPriceDzd: 35000,
    maxBranches: 1,
    maxUsers: 6,
    maxMonthlyRepairs: null,
    whiteLabelTracking: true,
    interBranchTransfer: false,
    advancedAnalytics: true,
    prioritySupport: false,
  },
  BUSINESS: {
    code: "BUSINESS",
    monthlyPriceDzd: 7900,
    yearlyPriceDzd: 79000,
    maxBranches: null,
    maxUsers: null,
    maxMonthlyRepairs: null,
    whiteLabelTracking: true,
    interBranchTransfer: true,
    advancedAnalytics: true,
    prioritySupport: true,
  },
};

export const SAAS_PLAN_LIST: SaasPlanDefinition[] = [
  SAAS_PLANS.STARTER,
  SAAS_PLANS.PRO,
  SAAS_PLANS.BUSINESS,
];

export function getPlanDefinition(code?: string | null): SaasPlanDefinition {
  const upper = String(code ?? "STARTER").toUpperCase() as PlanCode;
  return SAAS_PLANS[upper] ?? SAAS_PLANS.STARTER;
}

export function getPlanPrice(code: PlanCode, cycle: BillingCycle): number {
  const plan = getPlanDefinition(code);
  return cycle === "YEARLY" ? plan.yearlyPriceDzd : plan.monthlyPriceDzd;
}

export function slugifyTenantName(input: string): string {
  const clean = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return clean || `shop-${Math.floor(1000 + Math.random() * 9000)}`;
}
