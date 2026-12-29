import { NextRequest } from "next/server";
import { isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("inventory.view");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const windowDays = Math.min(365, Math.max(1, Number(searchParams.get("days")) || 30));
  const statusFilter = (searchParams.get("status") ?? "all").toLowerCase();
  const includeEmpty = searchParams.get("includeEmpty") === "1";

  const rawBatches = await prisma.productBatch.findMany({
    where: { tenantId: auth.tenantId },
    include: {
      product: { select: { id: true, name: true, sku: true, unit: true } },
      warehouse: { select: { id: true, name: true, code: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });

  const nowMs = Date.now();
  const dayMs = 86_400_000;

  let expiredCount = 0;
  let expiringSoonCount = 0;
  let okCount = 0;
  let expiredValue = 0;
  let expiringSoonValue = 0;

  const enriched = rawBatches
    .filter((b: { quantity: number }) => includeEmpty || Number(b.quantity) > 0)
    .map((b: Record<string, unknown>) => {
      const qty = Number(b.quantity) || 0;
      const unitCost = Number(b.unitCost) || 0;
      const stockValue = Math.round(qty * unitCost * 100) / 100;
      let daysRemaining: number | null = null;
      let expiryStatus: "EXPIRED" | "EXPIRING_SOON" | "OK" = "OK";

      if (b.expiryDate) {
        const expMs = new Date(String(b.expiryDate)).getTime();
        if (!Number.isNaN(expMs)) {
          daysRemaining = Math.ceil((expMs - nowMs) / dayMs);
          if (daysRemaining < 0) {
            expiryStatus = "EXPIRED";
          } else if (daysRemaining <= windowDays) {
            expiryStatus = "EXPIRING_SOON";
          }
        }
      }

      if (expiryStatus === "EXPIRED") {
        expiredCount++;
        expiredValue += stockValue;
      } else if (expiryStatus === "EXPIRING_SOON") {
        expiringSoonCount++;
        expiringSoonValue += stockValue;
      } else {
        okCount++;
      }

      return {
        ...b,
        daysRemaining,
        expiryStatus,
        stockValue,
      };
    })
    .sort((a: { daysRemaining: number | null }, b: { daysRemaining: number | null }) => {
      if (a.daysRemaining === null && b.daysRemaining === null) return 0;
      if (a.daysRemaining === null) return 1;
      if (b.daysRemaining === null) return -1;
      return a.daysRemaining - b.daysRemaining;
    });

  const filtered = enriched.filter((b: { expiryStatus: string }) => {
    if (statusFilter === "expired") return b.expiryStatus === "EXPIRED";
    if (statusFilter === "expiring_soon") return b.expiryStatus === "EXPIRING_SOON";
    if (statusFilter === "at_risk") return b.expiryStatus === "EXPIRED" || b.expiryStatus === "EXPIRING_SOON";
    if (statusFilter === "ok") return b.expiryStatus === "OK";
    return true;
  });

  return ok({
    data: filtered,
    summary: {
      totalBatches: enriched.length,
      expiredCount,
      expiringSoonCount,
      okCount,
      expiredValue: Math.round(expiredValue * 100) / 100,
      expiringSoonValue: Math.round(expiringSoonValue * 100) / 100,
      atRiskValue: Math.round((expiredValue + expiringSoonValue) * 100) / 100,
      windowDays,
    },
  });
}
