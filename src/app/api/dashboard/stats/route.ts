import { isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export async function GET() {
  const auth = await requirePermissionApi("dashboard.view");
  if (isAuthResponse(auth)) return auth;

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const todayStart = startOfDay(now);
  const weekStart = new Date(now.getTime() - 6 * 24 * 3600 * 1000);

  const [
    salesMonthRows,
    salesToday,
    repairsMonthRows,
    expensesMonth,
    activeRepairs,
    pendingPickup,
    totalCustomers,
    products,
    repairsByStatusRaw,
    recentRepairs,
    recentSales,
    salesWeek,
  ] = await Promise.all([
    prisma.sale.findMany({
      where: { createdAt: { gte: monthStart }, status: { in: ["COMPLETED", "PENDING"] } },
      include: { items: { include: { product: { select: { costPrice: true } } } } },
    }),
    prisma.sale.aggregate({ _sum: { total: true }, where: { createdAt: { gte: todayStart }, status: { in: ["COMPLETED", "PENDING"] } } }),
    prisma.repair.findMany({
      where: { createdAt: { gte: monthStart }, status: { not: "CANCELLED" } },
      include: { parts: true },
    }),
    prisma.expense.aggregate({ _sum: { amount: true }, where: { date: { gte: monthStart } } }),
    prisma.repair.count({ where: { status: { notIn: ["DELIVERED", "CANCELLED"] } } }),
    prisma.repair.count({ where: { status: "READY" } }),
    prisma.customer.count(),
    prisma.product.findMany({ select: { id: true, sku: true, name: true, quantity: true, minQuantity: true } }),
    prisma.repair.groupBy({ by: ["status"], _count: { status: true } }),
    prisma.repair.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, ticketNumber: true, brand: true, model: true, status: true },
    }),
    prisma.sale.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, invoiceNumber: true, total: true, createdAt: true },
    }),
    prisma.sale.findMany({
      where: { createdAt: { gte: weekStart }, status: { in: ["COMPLETED", "PENDING"] } },
      select: { total: true, createdAt: true },
    }),
  ]);

  const [overdueRepairs, pendingQuotes, readyRepairs, supplierAgg] = await Promise.all([
    prisma.repair.findMany({
      where: {
        dueDate: { lt: now },
        status: { notIn: ["DELIVERED", "CANCELLED"] },
      },
      include: { customer: { select: { name: true, phone: true } } },
      orderBy: { dueDate: "asc" },
      take: 5,
    }),
    prisma.repair.findMany({
      where: {
        quoteStatus: "PENDING",
        status: { notIn: ["DELIVERED", "CANCELLED"] },
      },
      include: { customer: { select: { name: true } } },
      orderBy: { updatedAt: "desc" },
      take: 5,
    }),
    prisma.repair.findMany({
      where: { status: "READY" },
      include: { customer: { select: { name: true, phone: true } } },
      orderBy: { updatedAt: "desc" },
      take: 6,
    }),
    prisma.supplier.aggregate({ _sum: { balance: true } }),
  ]);

  // POS sales revenue + COGS
  let posRevenueMonth = 0;
  let posCogsMonth = 0;
  for (const s of salesMonthRows) {
    posRevenueMonth += Number(s.total) || 0;
    for (const it of (s.items ?? []) as { quantity: number; product?: { costPrice?: number } | null }[]) {
      posCogsMonth += (Number(it.quantity) || 0) * (Number(it.product?.costPrice) || 0);
    }
  }

  // Repair collected revenue + parts cost
  let repairRevenueMonth = 0;
  let repairPartsCost = 0;
  for (const r of repairsMonthRows) {
    repairRevenueMonth += Math.max(Number(r.paidAmount ?? 0), Number(r.deposit ?? 0));
    for (const p of (r.parts ?? []) as { quantity: number; unitCost: number }[]) {
      repairPartsCost += (Number(p.quantity) || 0) * (Number(p.unitCost) || 0);
    }
  }

  const revenueMonth = posRevenueMonth + repairRevenueMonth;
  const cogsMonth = posCogsMonth + repairPartsCost;
  const expenses = expensesMonth._sum.amount ?? 0;
  const grossProfit = revenueMonth - cogsMonth;
  const profit = grossProfit - expenses;

  // Build 7-day revenue series (sales + repairs)
  const repairsWeek = repairsMonthRows.filter((r) => new Date(r.createdAt).getTime() >= weekStart.getTime());
  const days: { day: string; total: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 24 * 3600 * 1000);
    const key = d.toISOString().slice(0, 10);
    const sTotal = salesWeek
      .filter((s) => new Date(s.createdAt).toISOString().slice(0, 10) === key)
      .reduce((sum, s) => sum + Number(s.total), 0);
    const rTotal = repairsWeek
      .filter((r) => new Date(r.createdAt).toISOString().slice(0, 10) === key)
      .reduce((sum, r) => sum + Math.max(Number(r.paidAmount ?? 0), Number(r.deposit ?? 0)), 0);
    days.push({ day: d.toLocaleDateString("en", { weekday: "short" }), total: sTotal + rTotal });
  }

  const lowStockItems = products.filter((p) => p.quantity <= p.minQuantity);

  return ok({
    revenueMonth,
    posRevenueMonth,
    repairRevenueMonth,
    cogsMonth,
    grossProfit,
    todaySales: salesToday._sum.total ?? 0,
    expensesMonth: expenses,
    profit,
    supplierPayables: supplierAgg._sum.balance ?? 0,
    activeRepairs,
    pendingPickup,
    totalCustomers,
    lowStockCount: lowStockItems.length,
    lowStockItems: lowStockItems.slice(0, 5),
    overdueRepairs,
    pendingQuotes,
    readyRepairs,
    revenueByDay: days,
    repairsByStatus: repairsByStatusRaw.map((r) => ({ status: r.status, count: r._count.status })),
    recentRepairs,
    recentSales,
  });
}
