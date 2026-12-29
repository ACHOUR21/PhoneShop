import { NextRequest } from "next/server";
import { isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/rbac";
import { calculateRepairPricing, getUserBranch } from "@/lib/repair-lifecycle";

function pctChange(curr: number, prev: number): number {
  if (prev <= 0) return curr > 0 ? 100 : 0;
  return Math.round(((curr - prev) / prev) * 1000) / 10;
}

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("reports.view");
  if (isAuthResponse(auth)) return auth;

  const canViewProfits = hasPermission(auth.role, "profits.view", auth.customPermissions);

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

  // Equal-length preceding period for period-over-period comparison
  const spanMs = Math.max(86_400_000, toDate.getTime() - fromDate.getTime() + 1);
  const prevTo = new Date(fromDate.getTime() - 1);
  const prevFrom = new Date(prevTo.getTime() - spanMs + 1);

  const [sales, prevSales, repairs, prevRepairs, expenses, prevExpenses, shifts, tradeIns, allProducts] = await Promise.all([
    prisma.sale.findMany({
      where: { ...tenantFilter, createdAt: { gte: fromDate, lte: toDate }, status: { in: ["COMPLETED", "PENDING"] } },
      include: { items: { include: { product: { select: { id: true, costPrice: true, name: true, sku: true } } } } },
    }),
    prisma.sale.findMany({
      where: { ...tenantFilter, createdAt: { gte: prevFrom, lte: prevTo }, status: { in: ["COMPLETED", "PENDING"] } },
      select: { total: true },
    }),
    prisma.repair.findMany({
      where: { ...branchFilter, createdAt: { gte: fromDate, lte: toDate }, status: { not: "CANCELLED" } },
      include: { parts: true, payments: true, assignedTo: { select: { id: true, name: true, commissionRate: true } } },
    }),
    prisma.repair.findMany({
      where: { ...branchFilter, createdAt: { gte: prevFrom, lte: prevTo }, status: { not: "CANCELLED" } },
      select: { paidAmount: true, deposit: true },
    }),
    prisma.expense.findMany({
      where: { ...tenantFilter, date: { gte: fromDate, lte: toDate } },
    }),
    prisma.expense.findMany({
      where: { ...tenantFilter, date: { gte: prevFrom, lte: prevTo } },
      select: { amount: true },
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
    prisma.product.findMany({
      where: tenantFilter,
      select: { id: true, sku: true, name: true, category: true, quantity: true, costPrice: true, sellPrice: true },
    }),
  ]);

  let salesRevenue = 0;
  let posCogs = 0;
  const soldProductIds = new Set<string>();
  const paymentBreakdown: Record<string, number> = { cash: 0, card: 0, transfer: 0 };
  const productStats = new Map<string, { name: string; qty: number; revenue: number; profit: number }>();
  const dailyMap = new Map<string, { day: string; sales: number; repairs: number; expenses: number }>();
  const branchMap = new Map<string, { branch: string; salesCount: number; repairsCount: number; revenue: number }>();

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

    const bKey = String((s as { branch?: string | null }).branch || "Main");
    const bCur = branchMap.get(bKey) ?? { branch: bKey, salesCount: 0, repairsCount: 0, revenue: 0 };
    bCur.salesCount += 1;
    bCur.revenue += total;
    branchMap.set(bKey, bCur);

    for (const it of (s.items ?? []) as { productId?: string | null; name: string; quantity: number; total: number; product?: { id?: string; costPrice?: number; name?: string } | null }[]) {
      if (it.productId) soldProductIds.add(it.productId);
      if (it.product?.id) soldProductIds.add(it.product.id);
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

    const bKey = String(r.branch || "Main");
    const bCur = branchMap.get(bKey) ?? { branch: bKey, salesCount: 0, repairsCount: 0, revenue: 0 };
    bCur.repairsCount += 1;
    bCur.revenue += rev;
    branchMap.set(bKey, bCur);

    for (const pay of (r.payments ?? []) as { amount: number; paymentMethod?: string }[]) {
      const m = pay.paymentMethod || "cash";
      paymentBreakdown[m] = (paymentBreakdown[m] ?? 0) + (Number(pay.amount) || 0);
    }

    const brandKey = (r.brand || "").trim() || "Other";
    const bBrand = brandMap.get(brandKey) ?? { brand: brandKey, count: 0, revenue: 0 };
    bBrand.count += 1;
    bBrand.revenue += rev;
    brandMap.set(brandKey, bBrand);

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

  const prevRevenue =
    prevSales.reduce((s, x) => s + (Number(x.total) || 0), 0) +
    prevRepairs.reduce((s, r) => s + Math.max(Number(r.paidAmount ?? 0), Number(r.deposit ?? 0)), 0);
  const prevExpensesTotal = prevExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);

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
    .slice(0, 10)
    .map((p) => ({
      ...p,
      profit: canViewProfits ? p.profit : null,
    }));

  // Dead stock: in-stock items with 0 sales during the selected period
  const deadStockAll = allProducts
    .filter((p) => Number(p.quantity) > 0 && !soldProductIds.has(p.id))
    .map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      quantity: Number(p.quantity),
      stockValue: Number(p.quantity) * Number(p.costPrice),
    }))
    .sort((a, b) => b.stockValue - a.stockValue);
  const deadStockCapital = deadStockAll.reduce((s, x) => s + x.stockValue, 0);

  const technicianPerformance = Array.from(techMap.values()).sort((a, b) => b.revenue - a.revenue);
  const branchPerformance = Array.from(branchMap.values()).sort((a, b) => b.revenue - a.revenue);
  const brandBreakdown = Array.from(brandMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return ok({
    range: { from: fromDate.toISOString(), to: toDate.toISOString() },
    summary: {
      salesRevenue,
      repairRevenue,
      totalRevenue,
      cogs: canViewProfits ? cogs : null,
      grossProfit: canViewProfits ? grossProfit : null,
      grossMarginPct: canViewProfits ? grossMarginPct : null,
      totalExpenses,
      netProfit: canViewProfits ? netProfit : null,
      netMarginPct: canViewProfits ? netMarginPct : null,
      canViewProfits,
      avgTurnaroundHours,
      salesCount: sales.length,
      repairsCount: repairs.length,
    },
    comparison: {
      prevRevenue,
      revenueDeltaPct: pctChange(totalRevenue, prevRevenue),
      prevExpenses: prevExpensesTotal,
      expensesDeltaPct: pctChange(totalExpenses, prevExpensesTotal),
      prevSalesCount: prevSales.length,
    },
    deadStock: deadStockAll.slice(0, 15),
    deadStockCount: deadStockAll.length,
    deadStockCapital,
    branchPerformance,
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
