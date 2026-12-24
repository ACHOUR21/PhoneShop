import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireSuperAdminApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { getPlanDefinition } from "@/lib/saas-plans";

export async function GET() {
  const auth = await requireSuperAdminApi();
  if (isAuthResponse(auth)) return auth;

  const [tenants, users, branches, repairs, invoices] = await Promise.all([
    prisma.tenant.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.user.findMany({ select: { id: true, tenantId: true, active: true } }),
    prisma.branch.findMany({ select: { id: true, tenantId: true } }),
    prisma.repair.findMany({ select: { id: true, tenantId: true } }),
    prisma.subscriptionInvoice.findMany({
      include: { tenant: { select: { id: true, name: true, slug: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  const userCounts = new Map<string, number>();
  const branchCounts = new Map<string, number>();
  const repairCounts = new Map<string, number>();

  for (const u of users) userCounts.set(u.tenantId, (userCounts.get(u.tenantId) ?? 0) + 1);
  for (const b of branches) branchCounts.set(b.tenantId, (branchCounts.get(b.tenantId) ?? 0) + 1);
  for (const r of repairs) repairCounts.set(r.tenantId, (repairCounts.get(r.tenantId) ?? 0) + 1);

  let activeTenants = 0;
  let trialTenants = 0;
  let suspendedTenants = 0;
  let mrrDzd = 0;

  const enrichedTenants = tenants.map((t) => {
    if (!t.active || t.subscriptionStatus === "SUSPENDED") suspendedTenants += 1;
    else if (t.subscriptionStatus === "TRIAL") trialTenants += 1;
    else if (t.subscriptionStatus === "ACTIVE") {
      activeTenants += 1;
      mrrDzd += getPlanDefinition(t.planCode).monthlyPriceDzd;
    }

    return {
      ...t,
      counts: {
        users: userCounts.get(t.id) ?? 0,
        branches: branchCounts.get(t.id) ?? 0,
        repairs: repairCounts.get(t.id) ?? 0,
      },
    };
  });

  const pendingInvoices = invoices.filter((i) => i.status === "PENDING");

  return ok({
    kpis: {
      totalTenants: tenants.length,
      activeTenants,
      trialTenants,
      suspendedTenants,
      mrrDzd,
      pendingInvoicesCount: pendingInvoices.length,
    },
    tenants: enrichedTenants,
    invoices,
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireSuperAdminApi();
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const tenantId = String(body?.tenantId ?? "");
    if (!tenantId) return fail("tenantId is required", 422);

    const existing = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!existing) return fail("المتجر غير موجود", 404);

    const data: Record<string, unknown> = {};
    if (body.planCode && ["STARTER", "PRO", "BUSINESS"].includes(String(body.planCode).toUpperCase())) {
      data.planCode = String(body.planCode).toUpperCase();
    }
    if (
      body.subscriptionStatus &&
      ["TRIAL", "ACTIVE", "PAST_DUE", "SUSPENDED", "CANCELLED"].includes(String(body.subscriptionStatus).toUpperCase())
    ) {
      data.subscriptionStatus = String(body.subscriptionStatus).toUpperCase();
    }
    if (typeof body.active === "boolean") {
      data.active = body.active;
      if (!body.active) data.subscriptionStatus = "SUSPENDED";
    }
    if (Number(body.extendDays) > 0) {
      const days = Math.min(3650, Math.floor(Number(body.extendDays)));
      const base = existing.currentPeriodEnd && new Date(existing.currentPeriodEnd).getTime() > Date.now()
        ? new Date(existing.currentPeriodEnd).getTime()
        : Date.now();
      data.currentPeriodEnd = new Date(base + days * 24 * 3600 * 1000);
      data.subscriptionStatus = "ACTIVE";
      data.active = true;
    }

    const updated = await prisma.tenant.update({ where: { id: tenantId }, data });

    await logAudit({
      userId: auth.userId,
      action: "admin.tenant_updated",
      entity: "tenant",
      entityId: tenantId,
      details: data,
    });

    return ok({ tenant: updated });
  } catch (e) {
    console.error("admin tenant update error", e);
    return fail("Failed to update tenant", 500);
  }
}
