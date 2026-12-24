import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { calculateShiftMetrics } from "@/lib/cash-shift";
import { prisma } from "@/lib/prisma";
import { getShopSettings } from "@/lib/settings";
import { assertTenantOwnership } from "@/lib/tenant";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("sales.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const shift = await prisma.cashShift.findUnique({
    where: { id },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  if (!shift || !assertTenantOwnership(shift.tenantId, auth.tenantId)) {
    return fail("Shift not found", 404);
  }

  const metrics = await calculateShiftMetrics({
    id: String(shift.id),
    userId: String(shift.userId),
    openingCash: Number(shift.openingCash) || 0,
    openedAt: shift.openedAt as Date | string,
    closedAt: (shift.closedAt as Date | string | null | undefined) ?? null,
  });

  const shop = await getShopSettings();
  return ok({
    shift: {
      ...shift,
      ...metrics,
      // Preserve closed snapshot values if already closed, while keeping live breakdown fields
      totalCashSales: shift.status === "CLOSED" ? shift.totalCashSales : metrics.totalCashSales,
      totalCardSales: shift.status === "CLOSED" ? shift.totalCardSales : metrics.totalCardSales,
      totalTransferSales: shift.status === "CLOSED" ? shift.totalTransferSales : metrics.totalTransferSales,
      totalRepairCash: shift.status === "CLOSED" ? shift.totalRepairCash : metrics.totalRepairCash,
      totalExpenses: shift.status === "CLOSED" ? shift.totalExpenses : metrics.totalExpenses,
      expectedCash: shift.status === "CLOSED" ? shift.expectedCash : metrics.expectedCash,
    },
    shop,
  });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("sales.create");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const shift = await prisma.cashShift.findUnique({ where: { id } });
    if (!shift || !assertTenantOwnership(shift.tenantId, auth.tenantId)) {
      return fail("Shift not found", 404);
    }
    if (shift.status === "CLOSED") return fail("Shift already closed", 400);
    if (shift.userId !== auth.userId && auth.role !== "ADMIN" && auth.role !== "MANAGER") {
      return fail("Forbidden", 403);
    }

    const body = await req.json();
    const closingCash = Math.max(0, Number(body?.closingCash) || 0);
    const closedAt = new Date();

    const metrics = await calculateShiftMetrics({
      id: String(shift.id),
      userId: String(shift.userId),
      openingCash: Number(shift.openingCash) || 0,
      openedAt: shift.openedAt as Date | string,
      closedAt,
    });

    const difference = closingCash - metrics.expectedCash;

    const updated = await prisma.cashShift.update({
      where: { id },
      data: {
        status: "CLOSED",
        totalCashSales: metrics.totalCashSales,
        totalCardSales: metrics.totalCardSales,
        totalTransferSales: metrics.totalTransferSales,
        totalRepairCash: metrics.totalRepairCash,
        totalExpenses: metrics.totalExpenses,
        expectedCash: metrics.expectedCash,
        closingCash,
        difference,
        notes: body?.notes !== undefined ? String(body.notes) : shift.notes,
        closedAt,
      },
    });

    await logAudit({
      userId: auth.userId,
      action: "shift.closed",
      entity: "cashShift",
      entityId: id,
      details: {
        expectedCash: metrics.expectedCash,
        closingCash,
        difference,
        totalRepairCash: metrics.totalRepairCash,
        totalExpenses: metrics.totalExpenses,
        totalTradeInCash: metrics.totalTradeInCash,
      },
    });

    return ok({ shift: { ...updated, totalTradeInCash: metrics.totalTradeInCash, salesCount: metrics.salesCount } });
  } catch (e) {
    console.error("close shift error", e);
    return fail("Failed to close shift", 500);
  }
}
