import { isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { getUserBranch } from "@/lib/repair-lifecycle";

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

const CLOSED_REPAIR_STATUSES = ["DELIVERED", "CANCELLED", "UNREPAIRABLE"];

// Deduplicated 24h proactive workshop alerts for overdue repairs and expiring warranties
async function syncProactiveWorkshopAlerts(
  tenantId: string,
  overdueRepairs: { id: string; ticketNumber: string; brand: string; model: string }[],
  expiringWarranties: { id: string; repairId: string; endsAt: Date; repair?: { ticketNumber?: string; brand?: string; model?: string } | null }[],
) {
  try {
    const since24h = new Date(Date.now() - 24 * 3600 * 1000);
    const recent = await prisma.notification.findMany({
      where: { tenantId, createdAt: { gte: since24h } },
      select: { title: true, link: true },
      take: 200,
    });
    const seen = new Set(recent.map((n) => `${n.title}|${n.link ?? ""}`));

    for (const r of overdueRepairs.slice(0, 5)) {
      const title = `تأخر إصلاح: ${r.ticketNumber}`;
      const link = `/repairs/${r.id}`;
      if (!seen.has(`${title}|${link}`)) {
        await prisma.notification.create({
          data: {
            tenantId,
            title,
            message: `${r.brand} ${r.model} تجاوز التاريخ المتوقع للإنجاز`,
            type: "warning",
            link,
          },
        });
        seen.add(`${title}|${link}`);
      }
    }

    for (const w of expiringWarranties.slice(0, 5)) {
      const ticket = w.repair?.ticketNumber ?? w.repairId;
      const title = `اقتراب انتهاء الضمان: ${ticket}`;
      const link = `/repairs/${w.repairId}?tab=warranty`;
      if (!seen.has(`${title}|${link}`)) {
        await prisma.notification.create({
          data: {
            tenantId,
            title,
            message: `${w.repair?.brand ?? ""} ${w.repair?.model ?? ""} — ينتهي الضمان في ${new Date(w.endsAt).toISOString().slice(0, 10)}`.trim(),
            type: "info",
            link,
          },
        });
        seen.add(`${title}|${link}`);
      }
    }
  } catch {
    // Non-blocking: never fail dashboard load on notification sync
  }
}

export async function GET() {
  const auth = await requirePermissionApi("dashboard.view");
  if (isAuthResponse(auth)) return auth;

  const userBranch = await getUserBranch(auth.userId);
  const tenantFilter = { tenantId: auth.tenantId };
  const branchFilter = userBranch ? { ...tenantFilter, branch: userBranch } : tenantFilter;

  const now = new Date();
  const in7Days = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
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
      where: { ...tenantFilter, createdAt: { gte: monthStart }, status: { in: ["COMPLETED", "PENDING"] } },
      include: { items: { include: { product: { select: { costPrice: true } } } } },
    }),
    prisma.sale.aggregate({ _sum: { total: true }, where: { ...tenantFilter, createdAt: { gte: todayStart }, status: { in: ["COMPLETED", "PENDING"] } } }),
    prisma.repair.findMany({
      where: { ...branchFilter, createdAt: { gte: monthStart }, status: { not: "CANCELLED" } },
      include: { parts: true },
    }),
    prisma.expense.aggregate({ _sum: { amount: true }, where: { ...tenantFilter, date: { gte: monthStart } } }),
    prisma.repair.count({ where: { ...branchFilter, status: { notIn: CLOSED_REPAIR_STATUSES } } }),
    prisma.repair.count({ where: { ...branchFilter, status: "READY" } }),
    prisma.customer.count({ where: tenantFilter }),
    prisma.product.findMany({ where: tenantFilter, select: { id: true, sku: true, name: true, quantity: true, minQuantity: true } }),
    prisma.repair.groupBy({ by: ["status"], where: branchFilter, _count: { status: true } }),
    prisma.repair.findMany({
      where: branchFilter,
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, ticketNumber: true, brand: true, model: true, status: true },
    }),
    prisma.sale.findMany({
      where: tenantFilter,
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, invoiceNumber: true, total: true, createdAt: true },
    }),
    prisma.sale.findMany({
      where: { ...tenantFilter, createdAt: { gte: weekStart }, status: { in: ["COMPLETED", "PENDING"] } },
      select: { total: true, createdAt: true },
    }),
  ]);

  const [overdueRepairs, pendingQuotes, waitingPartsRepairs, readyRepairs, expiringWarrantiesRaw, supplierAgg] = await Promise.all([
    prisma.repair.findMany({
      where: {
        ...branchFilter,
        dueDate: { lt: now },
        status: { notIn: CLOSED_REPAIR_STATUSES },
      },
      include: { customer: { select: { name: true, phone: true } } },
      orderBy: { dueDate: "asc" },
      take: 5,
    }),
    prisma.repair.findMany({
      where: {
        ...branchFilter,
        OR: [{ quoteStatus: "PENDING" }, { quoteStatus: "PENDING_APPROVAL" }, { status: "WAITING_APPROVAL" }],
        status: { notIn: CLOSED_REPAIR_STATUSES },
      },
      include: { customer: { select: { name: true } } },
      orderBy: { updatedAt: "desc" },
      take: 5,
    }),
    prisma.repair.findMany({
      where: { ...branchFilter, status: "WAITING_PARTS" },
      include: { customer: { select: { name: true } } },
      orderBy: { updatedAt: "desc" },
      take: 5,
    }),
    prisma.repair.findMany({
      where: { ...branchFilter, status: "READY" },
      include: { customer: { select: { name: true, phone: true } } },
      orderBy: { updatedAt: "desc" },
      take: 6,
    }),
    prisma.repairWarranty.findMany({
      where: {
        status: "ACTIVE",
        endsAt: { gte: now, lte: in7Days },
      },
      include: {
        repair: {
          select: {
            id: true,
            tenantId: true,
            ticketNumber: true,
            brand: true,
            model: true,
            branch: true,
            customer: { select: { name: true, phone: true } },
          },
        },
      },
      orderBy: { endsAt: "asc" },
      take: 15,
    }),
    prisma.supplier.aggregate({ where: tenantFilter, _sum: { balance: true } }),
  ]);

  const expiringWarranties = (
    expiringWarrantiesRaw as {
      id: string;
      repairId: string;
      warrantyDays: number;
      endsAt: Date;
      repair?: { id?: string; tenantId?: string; ticketNumber?: string; brand?: string; model?: string; branch?: string; customer?: { name: string; phone: string } | null } | null;
    }[]
  )
    .filter((w) => (w.repair?.tenantId || "default-tenant") === auth.tenantId && (!userBranch || (w.repair?.branch || "Main") === userBranch))
    .slice(0, 5);

  // Trigger non-blocking 24h-deduplicated proactive notifications
  await syncProactiveWorkshopAlerts(
    auth.tenantId,
    overdueRepairs as { id: string; ticketNumber: string; brand: string; model: string }[],
    expiringWarranties,
  );

  // POS sales revenue + COGS
  let posRevenueMonth = 0;
  let posCogsMonth = 0;
  for (const s of salesMonthRows) {
    posRevenueMonth += Number(s.total) || 0;
    for (const it of (s.items ?? []) as { quantity: number; product?: { costPrice?: number } | null }[]) {
      posCogsMonth += (Number(it.quantity) || 0) * (Number(it.product?.costPrice) || 0);
    }
  }

  // Repair collected revenue + actual ISSUED parts cost only (exclude PLANNED / RETURNED)
  let repairRevenueMonth = 0;
  let repairPartsCost = 0;
  for (const r of repairsMonthRows) {
    repairRevenueMonth += Math.max(Number(r.paidAmount ?? 0), Number(r.deposit ?? 0));
    for (const p of (r.parts ?? []) as { quantity: number; unitCost: number; status?: string }[]) {
      if (p.status === "PLANNED" || p.status === "RETURNED") continue;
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
    waitingPartsRepairs,
    readyRepairs,
    expiringWarranties,
    revenueByDay: days,
    repairsByStatus: repairsByStatusRaw.map((r) => ({ status: r.status, count: r._count.status })),
    recentRepairs,
    recentSales,
  });
}
