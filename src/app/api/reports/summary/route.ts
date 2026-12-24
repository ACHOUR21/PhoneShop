import { NextRequest } from "next/server";
import { isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { calculateRepairPricing, getUserBranch } from "@/lib/repair-lifecycle";

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("reports.view");
  if (isAuthResponse(auth)) return auth;

  const userBranch = await getUserBranch(auth.userId);
  const tenantFilter = { tenantId: auth.tenantId };
  const branchFilter = userBranch ? { ...tenantFilter, branch: userBranch } : tenantFilter;

  const { searchParams } = new URL(req.url);
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");

  const now = new Date();
  const fromDate = fromParam ? new Date(fromParam) : new Date(now.getTime() - 29 * 24 * 3600 * 1000);
  fromDate.setHours(0, 0, 0, 0);
  const toDate = toParam ? new Date(toParam) : new Date(now);
  toDate.setHours(23, 59, 59, 999);

  const [sales, repairs, expenses, shifts, tradeIns] = await Promise.all([
    prisma.sale.findMany({
      where: { ...tenantFilter, createdAt: { gte: fromDate, lte: toDate }, status: { in: ["COMPLETED", "PENDING"] } },
      include: { items: { include: { product: { select: { costPrice: true, name: true, sku: true } } } } },
    }),
    prisma.repair.findMany({
      where: { ...branchFilter, createdAt: { gte: fromDate, lte: toDate }, status: { not: "CANCELLED" } },
      include: { parts: true, payments: true, assignedTo: { select: { id: true, name: true, commissionRate: true } } },
    }),
    prisma.expense.findMany({
      where: { ...tenantFilter, date: { gte: fromDate, lte: toDate } },
    }),
    prisma.cashShift.findMany({
      where: { ...tenantFilter, openedAt: { gte: fromDate, lte: toDate } },
      include: { user: { select: { name: true } } },
      orderBy: { openedAt: "desc" },
      take: 20,
    }),
    prisma.tradeIn.findMany({
      where: { ...tenantFilter, createdAt: { gte: fromDate, lte: toDate } },
    }),
  ]);

  let salesRevenue = 0;
  let posCogs = 0;
  const paymentBreakdown: Record<string, number> = { cash: 0, card: 0, transfer: 0 };
  const productStats = new Map<string, { name: string; qty: number; revenue: number; profit: number }>();
  const dailyMap = new Map<string, { day: string; sales: number; repairs: number; expenses: number }>();

  const touchDay = (date: Date | string) => {
    const key = new Date(date).toISOString().slice(0, 10);
    if (!dailyMap.has(key)) dailyMap.set(key, { day: key.slice(5), sales: 0, repairs: 0, expenses: 0 });
    return dailyMap.get(key)!;
  };

  for (const s of sales) {
    const total = Number(s.total) || 0;
    salesRevenue += total;
    paymentBreakdown[s.paymentMethod] = (paymentBreakdown[s.paymentMethod] ?? 0) + total;
    touchDay(s.createdAt).sales += total;

    for (const it of (s.items ?? []) as { name: string; quantity: number; total: number; product?: { costPrice?: number; name?: string } | null }[]) {
      const qty = Number(it.quantity) || 0;
      const cost = (Number(it.product?.costPrice) || 0) * qty;
      const rev = Number(it.total) || 0;
      posCogs += cost;
      const key = it.product?.name ?? it.name;
      const cur = productStats.get(key) ?? { name: key, qty: 0, revenue: 0, profit: 0 };
      cur.qty += qty;
      cur.revenue += rev;
      cur.profit += rev - cost;
      productStats.set(key, cur);
    }
  }

  let repairRevenue = 0;
  let partsCogs = 0;
  let turnaroundSumHrs = 0;
  let turnaroundCount = 0;
  const brandMap = new Map<string, { brand: string; count: number; revenue: number }>();
  const techMap = new Map<
    string,
    { name: string; total: number; completed: number; revenue: number; laborProfit: number; commissionRate: number; commissionEarned: number }
  >();

  for (const r of repairs) {
    const pricing = calculateRepairPricing(r, r.parts ?? [], r.payments ?? []);
    const rev = pricing.paidAmount;
    const repairPartsCost = pricing.partsCost;

    repairRevenue += rev;
    partsCogs += repairPartsCost;
    touchDay(r.createdAt).repairs += rev;

    for (const pay of (r.payments ?? []) as { amount: number; paymentMethod?: string }[]) {
      const m = pay.paymentMethod || "cash";
      paymentBreakdown[m] = (paymentBreakdown[m] ?? 0) + (Number(pay.amount) || 0);
    }

    const brandKey = (r.brand || "").trim() || "Other";
    const bCur = brandMap.get(brandKey) ?? { brand: brandKey, count: 0, revenue: 0 };
    bCur.count += 1;
    bCur.revenue += rev;
    brandMap.set(brandKey, bCur);

    if (r.returnedAt) {
      const hrs = (new Date(r.returnedAt).getTime() - new Date(r.createdAt).getTime()) / 3_600_000;
      if (hrs >= 0 && hrs < 24 * 365) {
        turnaroundSumHrs += hrs;
        turnaroundCount += 1;
      }
    }

    const techName = r.assignedTo?.name ?? "Unassigned";
    const rate = Number(r.assignedTo?.commissionRate ?? 0) || 0;
    const labor = Math.max(0, rev - repairPartsCost);
    const cur = techMap.get(techName) ?? {
      name: techName,
      total: 0,
      completed: 0,
      revenue: 0,
      laborProfit: 0,
      commissionRate: rate,
      commissionEarned: 0,
    };
    cur.total += 1;
    if (r.status === "READY" || r.status === "DELIVERED") cur.completed += 1;
    cur.revenue += rev;
    cur.laborProfit += labor;
    cur.commissionEarned = Math.round(cur.laborProfit * (cur.commissionRate / 100));
    techMap.set(techName, cur);
  }

  let totalExpenses = 0;
  const expensesByCategory: Record<string, number> = {};
  for (const e of expenses) {
    const amt = Number(e.amount) || 0;
    totalExpenses += amt;
    expensesByCategory[e.category] = (expensesByCategory[e.category] ?? 0) + amt;
    touchDay(e.date).expenses += amt;
  }

  const tradeInSummary = {
    count: tradeIns.length,
    inStock: tradeIns.filter((t) => t.status === "IN_STOCK").length,
    sold: tradeIns.filter((t) => t.status === "SOLD").length,
    buyTotal: tradeIns.reduce((s, t) => s + (Number(t.buyPrice) || 0), 0),
    resaleTotal: tradeIns.reduce((s, t) => s + (Number(t.resalePrice) || 0), 0),
    expectedProfit: tradeIns.reduce((s, t) => s + ((Number(t.resalePrice) || 0) - (Number(t.buyPrice) || 0)), 0),
  };

  const totalRevenue = salesRevenue + repairRevenue;
  const cogs = posCogs + partsCogs;
  const grossProfit = totalRevenue - cogs;
  const netProfit = grossProfit - totalExpenses;
  const grossMarginPct = totalRevenue > 0 ? Math.round((grossProfit / totalRevenue) * 1000) / 10 : 0;
  const netMarginPct = totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 1000) / 10 : 0;
  const avgTurnaroundHours =
    turnaroundCount > 0 ? Math.round((turnaroundSumHrs / turnaroundCount) * 10) / 10 : null;

  const dailySeries = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, v]) => v);

  const topProducts = Array.from(productStats.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  const technicianPerformance = Array.from(techMap.values()).sort((a, b) => b.revenue - a.revenue);
  const brandBreakdown = Array.from(brandMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return ok({
    range: { from: fromDate.toISOString(), to: toDate.toISOString() },
    summary: {
      salesRevenue,
      repairRevenue,
      totalRevenue,
      cogs,
      grossProfit,
      grossMarginPct,
      totalExpenses,
      netProfit,
      netMarginPct,
      avgTurnaroundHours,
      salesCount: sales.length,
      repairsCount: repairs.length,
    },
    tradeInSummary,
    brandBreakdown,
    dailySeries,
    paymentBreakdown: Object.entries(paymentBreakdown).map(([method, amount]) => ({ method, amount })),
    expensesByCategory: Object.entries(expensesByCategory).map(([category, amount]) => ({ category, amount })),
    topProducts,
    technicianPerformance,
    shifts,
  });
}
