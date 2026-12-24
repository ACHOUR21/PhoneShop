import { NextRequest } from "next/server";
import { isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { toCSV } from "@/lib/csv";
import { prisma } from "@/lib/prisma";
import { calculateRepairPricing, getUserBranch } from "@/lib/repair-lifecycle";

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("reports.view");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");
  const branchParam = (searchParams.get("branch") ?? "").trim();
  const format = (searchParams.get("format") ?? "").trim();

  const now = new Date();
  const fromDate = fromParam ? new Date(fromParam) : new Date(now.getTime() - 29 * 24 * 3600 * 1000);
  fromDate.setHours(0, 0, 0, 0);
  const toDate = toParam ? new Date(toParam) : new Date(now);
  toDate.setHours(23, 59, 59, 999);

  const userBranch = await getUserBranch(auth.userId);
  const effectiveBranch = userBranch ?? (branchParam || null);

  const where: Record<string, unknown> = {
    tenantId: auth.tenantId,
    createdAt: { gte: fromDate, lte: toDate },
  };
  if (effectiveBranch) where.branch = effectiveBranch;

  const repairs = await prisma.repair.findMany({
    where,
    include: {
      customer: { select: { name: true, phone: true } },
      assignedTo: { select: { id: true, name: true, commissionRate: true } },
      parts: true,
      payments: true,
      warranties: true,
    },
    orderBy: { createdAt: "desc" },
  });

  if (format === "csv") {
    const csv = toCSV(
      repairs.map((r) => {
        const p = calculateRepairPricing(r, r.parts ?? [], r.payments ?? []);
        return {
          ticketNumber: r.ticketNumber,
          branch: r.branch ?? "Main",
          date: new Date(r.createdAt).toISOString().slice(0, 10),
          customer: r.customer?.name ?? "",
          phone: r.customer?.phone ?? "",
          brand: r.brand,
          model: r.model,
          issue: r.issue,
          status: r.status,
          technician: r.assignedTo?.name ?? "",
          isWarrantyRepair: r.isWarrantyRepair ? "YES" : "NO",
          partsCost: p.partsCost,
          laborCost: p.laborCost,
          customerTotal: p.customerTotal,
          paidAmount: p.paidAmount,
          remainingBalance: p.remainingBalance,
          estimatedProfit: p.estimatedProfit,
        };
      })
    );
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="phoneshop-repairs-analytics-${fromDate.toISOString().slice(0, 10)}_${toDate.toISOString().slice(0, 10)}.csv"`,
      },
    });
  }

  const byStatus: Record<string, number> = {};
  const faultMap = new Map<string, { brand: string; model: string; issue: string; count: number }>();
  const techMap = new Map<
    string,
    { name: string; total: number; delivered: number; reRepairs: number; revenue: number; partsCost: number; laborCost: number; profit: number; avgHours: number | null; _hrsSum: number; _hrsN: number }
  >();

  let totalRevenue = 0;
  let totalPartsCost = 0;
  let totalLaborCost = 0;
  let totalEstimatedProfit = 0;
  let overdueCount = 0;
  let warrantyRepairsCount = 0;
  let reRepairsCount = 0;
  let turnaroundSum = 0;
  let turnaroundN = 0;

  const CLOSED = ["DELIVERED", "CANCELLED", "UNREPAIRABLE"];

  for (const r of repairs) {
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    if (!CLOSED.includes(r.status) && r.dueDate && new Date(r.dueDate).getTime() < now.getTime()) {
      overdueCount += 1;
    }
    if (r.isWarrantyRepair) warrantyRepairsCount += 1;
    if (r.parentRepairId || r.status === "RE_REPAIR") reRepairsCount += 1;

    const p = calculateRepairPricing(r, r.parts ?? [], r.payments ?? []);
    if (r.status !== "CANCELLED") {
      totalRevenue += p.paidAmount;
      totalPartsCost += p.partsCost;
      totalLaborCost += p.laborCost;
      totalEstimatedProfit += p.estimatedProfit;
    }

    let hrs: number | null = null;
    if (r.returnedAt) {
      const diff = (new Date(r.returnedAt).getTime() - new Date(r.createdAt).getTime()) / 3_600_000;
      if (diff >= 0 && diff < 24 * 365) {
        hrs = diff;
        turnaroundSum += diff;
        turnaroundN += 1;
      }
    }

    const faultKey = `${(r.brand || "Other").trim()}|${(r.model || "").trim()}|${r.issue.trim().slice(0, 40).toLowerCase()}`;
    const fc = faultMap.get(faultKey) ?? {
      brand: (r.brand || "Other").trim(),
      model: (r.model || "").trim(),
      issue: r.issue.trim().slice(0, 60),
      count: 0,
    };
    fc.count += 1;
    faultMap.set(faultKey, fc);

    const techName = r.assignedTo?.name ?? "Unassigned";
    const tc = techMap.get(techName) ?? {
      name: techName,
      total: 0,
      delivered: 0,
      reRepairs: 0,
      revenue: 0,
      partsCost: 0,
      laborCost: 0,
      profit: 0,
      avgHours: null,
      _hrsSum: 0,
      _hrsN: 0,
    };
    tc.total += 1;
    if (r.status === "DELIVERED" || r.status === "READY") tc.delivered += 1;
    if (r.parentRepairId || r.status === "RE_REPAIR") tc.reRepairs += 1;
    if (r.status !== "CANCELLED") {
      tc.revenue += p.paidAmount;
      tc.partsCost += p.partsCost;
      tc.laborCost += p.laborCost;
      tc.profit += p.estimatedProfit;
    }
    if (hrs !== null) {
      tc._hrsSum += hrs;
      tc._hrsN += 1;
    }
    techMap.set(techName, tc);
  }

  const totalCount = repairs.length;
  const reRepairRatePct = totalCount > 0 ? Math.round((reRepairsCount / totalCount) * 1000) / 10 : 0;
  const avgTurnaroundHours = turnaroundN > 0 ? Math.round((turnaroundSum / turnaroundN) * 10) / 10 : null;
  const profitMarginPct = totalRevenue > 0 ? Math.round((totalEstimatedProfit / totalRevenue) * 1000) / 10 : 0;

  return ok({
    range: { from: fromDate.toISOString(), to: toDate.toISOString() },
    summary: {
      totalCount,
      overdueCount,
      avgTurnaroundHours,
      totalRevenue,
      totalPartsCost,
      totalLaborCost,
      totalEstimatedProfit,
      profitMarginPct,
      warrantyRepairsCount,
      reRepairsCount,
      reRepairRatePct,
    },
    byStatus: Object.entries(byStatus).map(([status, count]) => ({ status, count })),
    topFaults: Array.from(faultMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    technicians: Array.from(techMap.values())
      .map((t) => ({
        name: t.name,
        total: t.total,
        delivered: t.delivered,
        reRepairs: t.reRepairs,
        revenue: t.revenue,
        partsCost: t.partsCost,
        laborCost: t.laborCost,
        profit: t.profit,
        avgHours: t._hrsN > 0 ? Math.round((t._hrsSum / t._hrsN) * 10) / 10 : null,
      }))
      .sort((a, b) => b.revenue - a.revenue),
  });
}
