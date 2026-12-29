import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireSuperAdminApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { computeSubscriptionState } from "@/lib/tenant";

// Scheduled maintenance job (Phase 5 Production Hardening)
// Callable via `Authorization: Bearer <CRON_SECRET>` from Cloud Scheduler/Cron OR by Super-Admin.
export async function POST(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization") ?? "";
  const isCronAuthorized = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

  let actorId: string | undefined;
  if (!isCronAuthorized) {
    const auth = await requireSuperAdminApi();
    if (isAuthResponse(auth)) return auth;
    actorId = auth.userId;
  }

  try {
    const now = new Date();
    const in7Days = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
    const since24h = new Date(now.getTime() - 24 * 3600 * 1000);

    // 1. Auto-expire outdated pending repair quotes & commercial sales quotes (validUntil < now)
    const [expiredQuotes, expiredSalesQuotes] = await Promise.all([
      prisma.repairQuote.findMany({
        where: { status: "PENDING_APPROVAL", validUntil: { lt: now } },
      }),
      prisma.salesQuote.findMany({
        where: { status: { in: ["DRAFT", "SENT"] }, validUntil: { lt: now } },
      }),
    ]);
    for (const q of expiredQuotes) {
      await prisma.repairQuote.update({ where: { id: q.id }, data: { status: "EXPIRED" } });
    }
    for (const sq of expiredSalesQuotes) {
      await prisma.salesQuote.update({ where: { id: sq.id }, data: { status: "EXPIRED" } });
    }

    // 1b. Mark past-due unpaid SaleInstallments as OVERDUE
    const dueInstallments = await prisma.saleInstallment.findMany({
      where: { status: { in: ["PENDING", "PARTIAL"] }, dueDate: { lt: now } },
      include: { sale: { select: { id: true, invoiceNumber: true, tenantId: true } } },
      take: 200,
    });
    for (const inst of dueInstallments) {
      await prisma.saleInstallment.update({ where: { id: inst.id }, data: { status: "OVERDUE" } });
    }

    // 2. Suspend tenants whose trial or billing period exceeded the 7-day grace window
    const tenants = await prisma.tenant.findMany({
      where: { active: true, subscriptionStatus: { in: ["TRIAL", "ACTIVE"] } },
    });
    let suspendedCount = 0;
    for (const tn of tenants) {
      const state = computeSubscriptionState(tn);
      if (state.isReadOnly) {
        await prisma.tenant.update({
          where: { id: tn.id },
          data: { subscriptionStatus: "PAST_DUE" },
        });
        suspendedCount += 1;
      }
    }

    // 3. Emit 24h-deduplicated alerts for overdue repairs, expiring warranties, overdue installments & expiring batches
    const [overdueRepairs, expiringWarranties, expiringBatches, recentNotifs] = await Promise.all([
      prisma.repair.findMany({
        where: {
          dueDate: { lt: now },
          status: { notIn: ["DELIVERED", "CANCELLED", "UNREPAIRABLE"] },
        },
        select: { id: true, tenantId: true, ticketNumber: true, brand: true, model: true },
        take: 100,
      }),
      prisma.repairWarranty.findMany({
        where: { status: "ACTIVE", endsAt: { gte: now, lte: in7Days } },
        include: { repair: { select: { id: true, tenantId: true, ticketNumber: true, brand: true, model: true } } },
        take: 100,
      }),
      prisma.productBatch.findMany({
        where: { expiryDate: { lte: in7Days }, quantity: { gt: 0 } },
        include: { product: { select: { name: true, sku: true } } },
        take: 150,
      }),
      prisma.notification.findMany({
        where: { createdAt: { gte: since24h } },
        select: { title: true, link: true },
      }),
    ]);

    const seen = new Set(recentNotifs.map((n) => `${n.title}|${n.link ?? ""}`));
    let alertsCreated = 0;
    let expiringBatchesAlerted = 0;

    for (const r of overdueRepairs) {
      const title = `تأخر إصلاح: ${r.ticketNumber}`;
      const link = `/repairs/${r.id}`;
      if (!seen.has(`${title}|${link}`)) {
        await prisma.notification.create({
          data: {
            tenantId: r.tenantId ?? "default-tenant",
            title,
            message: `${r.brand} ${r.model} تجاوز الموعد المتوقع للإنجاز`,
            type: "warning",
            link,
          },
        });
        seen.add(`${title}|${link}`);
        alertsCreated += 1;
      }
    }

    for (const w of expiringWarranties) {
      const ticket = w.repair?.ticketNumber ?? w.repairId;
      const title = `اقتراب انتهاء الضمان: ${ticket}`;
      const link = `/repairs/${w.repairId}?tab=warranty`;
      if (!seen.has(`${title}|${link}`)) {
        await prisma.notification.create({
          data: {
            tenantId: w.repair?.tenantId ?? "default-tenant",
            title,
            message: `${w.repair?.brand ?? ""} ${w.repair?.model ?? ""} — ينتهي الضمان في ${new Date(w.endsAt).toISOString().slice(0, 10)}`.trim(),
            type: "info",
            link,
          },
        });
        seen.add(`${title}|${link}`);
        alertsCreated += 1;
      }
    }

    for (const inst of dueInstallments) {
      const inv = inst.sale?.invoiceNumber ?? inst.saleId;
      const title = `قسط متأخر: ${inv} (#${inst.installmentNo})`;
      const link = "/sales";
      if (!seen.has(`${title}|${link}`)) {
        const remaining = Math.max(0, Number(inst.amount) - Number(inst.paidAmount));
        await prisma.notification.create({
          data: {
            tenantId: inst.tenantId ?? inst.sale?.tenantId ?? "default-tenant",
            title,
            message: `المبلغ المتبقي ${remaining} — تاريخ الاستحقاق ${new Date(inst.dueDate).toISOString().slice(0, 10)}`,
            type: "warning",
            link,
          },
        });
        seen.add(`${title}|${link}`);
        alertsCreated += 1;
      }
    }

    for (const b of expiringBatches) {
      const prodName = b.product?.name ?? b.batchNumber;
      const isExpired = b.expiryDate ? new Date(b.expiryDate).getTime() < now.getTime() : false;
      const title = isExpired ? `دفعة منتهية الصلاحية: ${b.batchNumber}` : `اقتراب انتهاء الصلاحية: ${b.batchNumber}`;
      const link = "/inventory";
      if (!seen.has(`${title}|${link}`)) {
        await prisma.notification.create({
          data: {
            tenantId: b.tenantId ?? "default-tenant",
            title,
            message: `${prodName} (الكمية: ${b.quantity}) — ${b.expiryDate ? new Date(b.expiryDate).toISOString().slice(0, 10) : ""}`,
            type: "warning",
            link,
          },
        });
        seen.add(`${title}|${link}`);
        alertsCreated += 1;
        expiringBatchesAlerted += 1;
      }
    }

    const summary = {
      expiredQuotes: expiredQuotes.length,
      expiredSalesQuotes: expiredSalesQuotes.length,
      overdueInstallments: dueInstallments.length,
      expiringBatchesAlerted,
      pastDueTenants: suspendedCount,
      alertsCreated,
      ranAt: now.toISOString(),
    };

    await logAudit({
      userId: actorId,
      action: "cron.maintenance_ran",
      entity: "system",
      details: summary,
    });

    return ok({ summary });
  } catch (e) {
    console.error("cron maintenance error", e);
    return fail("Maintenance job failed", 500);
  }
}
