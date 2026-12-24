// ============================================================
// PhoneShop Pro - Server-side Repair Lifecycle Domain Engine
// Re-exports browser-safe pricing/QC utilities plus DB-backed
// branch access control helpers.
// ============================================================

import { prisma } from "@/lib/prisma";

export {
  calculateRepairPricing,
  DEFAULT_QC_ITEMS,
  getQcChecklistForDevice,
  type PricingPart,
  type PricingPayment,
  type QualityCheckTemplateItem,
  type RepairPricingBreakdown,
  type RepairPricingInput,
} from "./repair-pricing";

export async function getUserBranch(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { branch: true, role: true } });
  if (!user || user.role === "ADMIN") return null;
  return user.branch ? String(user.branch) : null;
}

export async function assertBranchAccess(
  auth: { userId: string; role: string },
  repairBranch?: string | null
): Promise<boolean> {
  if (auth.role === "ADMIN") return true;
  const userBranch = await getUserBranch(auth.userId);
  if (!userBranch) return true;
  return (repairBranch || "Main") === userBranch;
}
