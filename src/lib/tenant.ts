// ============================================================
// PhoneShop Pro - Server-side Multi-Tenancy & Quota Engine
// Enforces tenant isolation, read-only subscription lock,
// and plan usage quotas (branches, users, monthly repairs).
// ============================================================

import {
  getBusinessVertical,
  resolveEffectiveModules,
  type BusinessVerticalDefinition,
  type ErpModuleKey,
} from "@/lib/business-verticals";
import { prisma } from "@/lib/prisma";
import { type SaasPlanDefinition } from "@/lib/saas-plans";
import { getEffectivePlanConfig } from "@/lib/saas-plans-server";

export const DEFAULT_TENANT_ID = "default-tenant";
const GRACE_PERIOD_DAYS = 7;

export interface TenantUsageSnapshot {
  branchesCount: number;
  usersCount: number;
  monthlyRepairsCount: number;
  customersCount: number;
  productsCount: number;
}

export interface TenantOverview {
  tenant: {
    id: string;
    slug: string;
    name: string;
    businessTypeCode?: string;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    city?: string | null;
    taxId?: string | null;
    logoUrl?: string | null;
    primaryColor?: string;
    accentColor?: string;
    invoicePrefix?: string;
    taxRate?: number;
    allowNegativeStock?: boolean;
    currency: string;
    defaultLanguage: string;
    planCode: string;
    subscriptionStatus: string;
    trialEndsAt?: Date | null;
    currentPeriodEnd?: Date | null;
    active: boolean;
  };
  plan: SaasPlanDefinition;
  vertical: BusinessVerticalDefinition;
  effectiveModules: ErpModuleKey[];
  usage: TenantUsageSnapshot;
  isReadOnly: boolean;
  daysRemaining: number | null;
}

export function assertTenantOwnership(recordTenantId: string | null | undefined, authTenantId: string): boolean {
  const rec = recordTenantId || DEFAULT_TENANT_ID;
  const current = authTenantId || DEFAULT_TENANT_ID;
  return rec === current;
}

export function computeSubscriptionState(tenant: {
  subscriptionStatus: string;
  trialEndsAt?: Date | string | null;
  currentPeriodEnd?: Date | string | null;
  active: boolean;
}): { isReadOnly: boolean; daysRemaining: number | null } {
  if (!tenant.active) return { isReadOnly: true, daysRemaining: 0 };
  if (tenant.subscriptionStatus === "SUSPENDED" || tenant.subscriptionStatus === "CANCELLED") {
    return { isReadOnly: true, daysRemaining: 0 };
  }

  const now = Date.now();
  const targetDateRaw =
    tenant.subscriptionStatus === "TRIAL" ? tenant.trialEndsAt : tenant.currentPeriodEnd;
  if (!targetDateRaw) return { isReadOnly: false, daysRemaining: null };

  const targetMs = new Date(targetDateRaw).getTime();
  const diffDays = Math.ceil((targetMs - now) / (24 * 3600 * 1000));
  const graceCutoffMs = targetMs + GRACE_PERIOD_DAYS * 24 * 3600 * 1000;
  const isReadOnly = now > graceCutoffMs;

  return { isReadOnly, daysRemaining: Math.max(0, diffDays) };
}

export async function getTenantOverview(tenantId: string): Promise<TenantOverview | null> {
  const id = tenantId || DEFAULT_TENANT_ID;
  const tenant = await prisma.tenant.findUnique({ where: { id } });
  if (!tenant) return null;

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const [branchesCount, usersCount, monthlyRepairsCount, customersCount, productsCount, moduleOverrides] =
    await Promise.all([
      prisma.branch.count({ where: { tenantId: id, active: true } }),
      prisma.user.count({ where: { tenantId: id, active: true } }),
      prisma.repair.count({ where: { tenantId: id, createdAt: { gte: monthStart } } }),
      prisma.customer.count({ where: { tenantId: id } }),
      prisma.product.count({ where: { tenantId: id } }),
      prisma.tenantModule.findMany({ where: { tenantId: id } }),
    ]);

  const plan = await getEffectivePlanConfig(tenant.planCode);
  const vertical = getBusinessVertical(tenant.businessTypeCode as string | undefined);
  const effectiveModules = resolveEffectiveModules(
    tenant.businessTypeCode as string | undefined,
    tenant.planCode,
    moduleOverrides as { moduleKey: string; enabled: boolean }[],
  );
  const { isReadOnly, daysRemaining } = computeSubscriptionState(tenant);

  return {
    tenant,
    plan,
    vertical,
    effectiveModules,
    usage: {
      branchesCount,
      usersCount,
      monthlyRepairsCount,
      customersCount,
      productsCount,
    },
    isReadOnly,
    daysRemaining,
  };
}

export async function assertTenantWriteAllowed(
  tenantId: string,
): Promise<{ allowed: true } | { allowed: false; message: string }> {
  const overview = await getTenantOverview(tenantId);
  if (!overview) return { allowed: false, message: "المتجر غير موجود" };
  if (overview.isReadOnly) {
    return {
      allowed: false,
      message: "الاشتراك منتهي أو موقوف — الحساب في وضع القراءة فقط. يرجى تجديد الباقة من صفحة الاشتراك.",
    };
  }
  return { allowed: true };
}

export async function assertTenantQuota(
  tenantId: string,
  resource: "branch" | "user" | "repair",
): Promise<{ allowed: true } | { allowed: false; message: string }> {
  const overview = await getTenantOverview(tenantId);
  if (!overview) return { allowed: false, message: "المتجر غير موجود" };
  if (overview.isReadOnly) {
    return {
      allowed: false,
      message: "الاشتراك منتهي أو موقوف — الحساب في وضع القراءة فقط.",
    };
  }

  if (resource === "branch" && overview.plan.maxBranches !== null) {
    if (overview.usage.branchesCount >= overview.plan.maxBranches) {
      return {
        allowed: false,
        message: `بلغت الحد الأقصى للفروع في باقة ${overview.plan.code} (${overview.plan.maxBranches}). قم بالترقية إلى باقة Business لإضافة فروع غير محدودة.`,
      };
    }
  }
  if (resource === "user" && overview.plan.maxUsers !== null) {
    if (overview.usage.usersCount >= overview.plan.maxUsers) {
      return {
        allowed: false,
        message: `بلغت الحد الأقصى للمستخدمين في باقة ${overview.plan.code} (${overview.plan.maxUsers}). يرجى ترقية الباقة.`,
      };
    }
  }
  if (resource === "repair" && overview.plan.maxMonthlyRepairs !== null) {
    if (overview.usage.monthlyRepairsCount >= overview.plan.maxMonthlyRepairs) {
      return {
        allowed: false,
        message: `بلغت الحد الشهري لملفات الإصلاح في باقة ${overview.plan.code} (${overview.plan.maxMonthlyRepairs}/شهر). يرجى الترقية إلى Pro أو Business.`,
      };
    }
  }

  return { allowed: true };
}
