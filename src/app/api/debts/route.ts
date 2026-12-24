import { isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { calculateRepairPricing, getUserBranch } from "@/lib/repair-lifecycle";

export async function GET() {
  const auth = await requirePermissionApi("customers.view");
  if (isAuthResponse(auth)) return auth;

  const userBranch = await getUserBranch(auth.userId);
  const tenantFilter = { tenantId: auth.tenantId };
  const branchFilter = userBranch ? { ...tenantFilter, branch: userBranch } : tenantFilter;

  const [customers, repairs, sales] = await Promise.all([
    prisma.customer.findMany({ where: tenantFilter, orderBy: { name: "asc" } }),
    prisma.repair.findMany({
      where: {
        ...branchFilter,
        status: { notIn: ["CANCELLED", "UNREPAIRABLE", "REJECTED"] },
      },
      include: { parts: true, payments: true },
    }),
    prisma.sale.findMany({ where: { ...tenantFilter, status: { in: ["COMPLETED", "PENDING"] } } }),
  ]);

  const map = new Map<
    string,
    {
      customerId: string;
      name: string;
      phone: string;
      secondaryPhone?: string | null;
      repairDue: number;
      salesDue: number;
      totalDue: number;
      unpaidRepairs: number;
      unpaidSales: number;
    }
  >();

  const custById = new Map<string, { id: string; name: string; phone: string; secondaryPhone?: string | null }>(
    customers.map((c) => [
      String(c.id),
      { id: String(c.id), name: String(c.name), phone: String(c.phone ?? ""), secondaryPhone: c.secondaryPhone ?? null },
    ])
  );

  const touch = (customerId: string) => {
    let entry = map.get(customerId);
    if (!entry) {
      const c = custById.get(customerId);
      entry = {
        customerId,
        name: c?.name ?? "Unknown",
        phone: c?.phone ?? "",
        secondaryPhone: c?.secondaryPhone ?? null,
        repairDue: 0,
        salesDue: 0,
        totalDue: 0,
        unpaidRepairs: 0,
        unpaidSales: 0,
      };
      map.set(customerId, entry);
    }
    return entry;
  };

  for (const r of repairs) {
    const pricing = calculateRepairPricing(r, r.parts ?? [], r.payments ?? []);
    const due = pricing.remainingBalance;
    if (due > 0 && r.customerId) {
      const e = touch(r.customerId);
      e.repairDue += due;
      e.totalDue += due;
      e.unpaidRepairs += 1;
    }
  }

  for (const s of sales) {
    const due = Math.max(0, Number(s.total) - Number(s.amountPaid ?? s.total));
    if (due > 0 && s.customerId) {
      const e = touch(s.customerId);
      e.salesDue += due;
      e.totalDue += due;
      e.unpaidSales += 1;
    }
  }

  const debts = Array.from(map.values()).sort((a, b) => b.totalDue - a.totalDue);
  const totalReceivables = debts.reduce((sum, d) => sum + d.totalDue, 0);

  return ok({ data: debts, totalReceivables });
}
