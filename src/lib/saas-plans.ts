// ============================================================
// PhoneShop Pro - Browser-safe SaaS Plans & Quotas Catalog
// Zero Node.js / DB imports so UI & server share one source of truth.
// ============================================================

export type PlanCode = "STARTER" | "PRO" | "BUSINESS";
export type CanonicalPlanTier = "FREE" | "SILVER" | "GOLD";
export type AnyPlanCode = PlanCode | CanonicalPlanTier;
export type BillingCycle = "MONTHLY" | "YEARLY";
export type SubscriptionStatus = "TRIAL" | "ACTIVE" | "PAST_DUE" | "SUSPENDED" | "CANCELLED";

export interface SaasPlanDefinition {
  code: PlanCode;
  tier: CanonicalPlanTier;
  monthlyPriceDzd: number;
  yearlyPriceDzd: number;
  maxBranches: number | null;       // null = unlimited
  maxUsers: number | null;          // null = unlimited
  maxMonthlyRepairs: number | null; // null = unlimited
  whiteLabelTracking: boolean;
  interBranchTransfer: boolean;
  advancedAnalytics: boolean;
  aiAssistant: boolean;
  customRoles: boolean;
  customFields: boolean;
  prioritySupport: boolean;
}

export const SAAS_PLANS: Record<PlanCode, SaasPlanDefinition> = {
  STARTER: {
    code: "STARTER",
    tier: "FREE",
    monthlyPriceDzd: 0,
    yearlyPriceDzd: 0,
    maxBranches: 1,
    maxUsers: 2,
    maxMonthlyRepairs: 100,
    whiteLabelTracking: false,
    interBranchTransfer: false,
    advancedAnalytics: false,
    aiAssistant: false,
    customRoles: false,
    customFields: false,
    prioritySupport: false,
  },
  PRO: {
    code: "PRO",
    tier: "SILVER",
    monthlyPriceDzd: 3500,
    yearlyPriceDzd: 35000,
    maxBranches: 1,
    maxUsers: 6,
    maxMonthlyRepairs: null,
    whiteLabelTracking: true,
    interBranchTransfer: false,
    advancedAnalytics: true,
    aiAssistant: false,
    customRoles: true,
    customFields: true,
    prioritySupport: false,
  },
  BUSINESS: {
    code: "BUSINESS",
    tier: "GOLD",
    monthlyPriceDzd: 7900,
    yearlyPriceDzd: 79000,
    maxBranches: null,
    maxUsers: null,
    maxMonthlyRepairs: null,
    whiteLabelTracking: true,
    interBranchTransfer: true,
    advancedAnalytics: true,
    aiAssistant: true,
    customRoles: true,
    customFields: true,
    prioritySupport: true,
  },
};

export const SAAS_PLAN_LIST: SaasPlanDefinition[] = [
  SAAS_PLANS.STARTER,
  SAAS_PLANS.PRO,
  SAAS_PLANS.BUSINESS,
];

const TIER_TO_PLAN: Record<string, PlanCode> = {
  FREE: "STARTER",
  STARTER: "STARTER",
  SILVER: "PRO",
  PRO: "PRO",
  GOLD: "BUSINESS",
  BUSINESS: "BUSINESS",
};

export function toInternalPlanCode(code?: string | null): PlanCode {
  const upper = String(code ?? "STARTER").toUpperCase();
  return TIER_TO_PLAN[upper] ?? "STARTER";
}

export function normalizePlanCode(code?: string | null): CanonicalPlanTier {
  return getPlanDefinition(code).tier;
}

export function getPlanDefinition(code?: string | null): SaasPlanDefinition {
  return SAAS_PLANS[toInternalPlanCode(code)];
}

export function getPlanPrice(code: AnyPlanCode, cycle: BillingCycle): number {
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
