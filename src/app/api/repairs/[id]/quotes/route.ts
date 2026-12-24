import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertBranchAccess } from "@/lib/repair-lifecycle";
import { getSetting } from "@/lib/settings";
import { broadcast } from "@/lib/sse";
import { assertTenantOwnership } from "@/lib/tenant";
import { repairQuoteSchema } from "@/lib/validators";

// Create a new versioned quote (if price changed after approval, forces a fresh version requiring new approval)
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const repair = await prisma.repair.findUnique({
      where: { id },
      include: { quotes: { orderBy: { version: "desc" } }, customer: true },
    });
    if (!repair || !assertTenantOwnership(repair.tenantId, auth.tenantId)) {
      return fail("ملف الإصلاح غير موجود", 404);
    }
    if (!(await assertBranchAccess(auth, repair.branch))) {
      return fail("غير مصرح لك بالوصول إلى هذا الفرع", 403);
    }

    const body = await req.json();
    const parsed = repairQuoteSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات عرض السعر غير صالحة", 422);
    }

    const d = parsed.data;
    const itemsPartsTotal = d.items.reduce((sum, it) => sum + it.quantity * it.unitPrice, 0);
    const partsTotal = itemsPartsTotal > 0 ? itemsPartsTotal : d.partsTotal;
    const defaultTax = Number(await getSetting("default_tax_rate")) || 0;
    const taxRate = d.taxRate !== undefined ? d.taxRate : defaultTax;
    const taxableBase = Math.max(0, partsTotal + d.laborCost + d.extraServices - d.discount);
    const tax = Math.round(taxableBase * (taxRate / 100));
    const total = Math.max(0, taxableBase + tax);
    const validUntil = new Date(Date.now() + d.validDays * 86_400_000);

    const lastVersion = (repair.quotes ?? [])[0]?.version ?? 0;
    const nextVersion = lastVersion + 1;
    const initialStatus = d.sendForApproval ? "PENDING_APPROVAL" : "DRAFT";

    const quote = await prisma.$transaction(async (tx) => {
      // Mark previous non-final or superseded approved quotes as CANCELLED so approval is required on the new price
      for (const prev of repair.quotes ?? []) {
        if (prev.status === "DRAFT" || prev.status === "PENDING_APPROVAL" || prev.status === "APPROVED") {
          await tx.repairQuote.update({
            where: { id: prev.id },
            data: { status: "CANCELLED" },
          });
        }
      }

      const created = await tx.repairQuote.create({
        data: {
          repairId: id,
          version: nextVersion,
          faultSummary: d.faultSummary,
          proposedWork: d.proposedWork,
          items: JSON.stringify(
            d.items.map((it) => ({ ...it, total: it.quantity * it.unitPrice }))
          ),
          partsTotal,
          laborCost: d.laborCost,
          extraServices: d.extraServices,
          discount: d.discount,
          tax,
          total,
          validUntil,
          status: initialStatus,
          createdById: auth.userId,
        },
        include: { createdBy: { select: { id: true, name: true } } },
      });

      const nextRepairStatus =
        d.sendForApproval && !["DELIVERED", "CANCELLED"].includes(repair.status)
          ? "WAITING_APPROVAL"
          : repair.status;

      await tx.repair.update({
        where: { id },
        data: {
          estimatedCost: total,
          laborCost: d.laborCost,
          extraServicesCost: d.extraServices,
          discount: d.discount,
          tax,
          quoteStatus: d.sendForApproval ? "PENDING" : "DRAFT",
          status: nextRepairStatus,
          history: {
            create: {
              fromStatus: repair.status,
              toStatus: nextRepairStatus,
              changedById: auth.userId,
              note: `إنشاء عرض سعر v${nextVersion} بمبلغ ${total}${lastVersion > 0 ? " (تعديل يتطلب موافقة جديدة)" : ""}`,
            },
          },
        },
      });

      return created;
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "repair.quote_created",
      entity: "repair",
      entityId: id,
      details: { ticketNumber: repair.ticketNumber, quoteId: quote.id, version: nextVersion, total, status: initialStatus },
    });

    return ok({ quote }, 201);
  } catch (e) {
    console.error("create quote error", e);
    return fail("فشل إنشاء عرض السعر", 500);
  }
}

// Record quote status/decision (SEND, APPROVED, REJECTED, CANCELLED, EXPIRED)
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const repair = await prisma.repair.findUnique({ where: { id }, include: { customer: true } });
    if (!repair || !assertTenantOwnership(repair.tenantId, auth.tenantId)) {
      return fail("ملف الإصلاح غير موجود", 404);
    }
    if (!(await assertBranchAccess(auth, repair.branch))) {
      return fail("غير مصرح لك بالوصول إلى هذا الفرع", 403);
    }

    const body = await req.json();
    const quoteId = String(body?.quoteId ?? "");
    const decision = String(body?.status ?? "");
    const decisionNotes = body?.decisionNotes ? String(body.decisionNotes).trim() : null;

    if (!quoteId || !["PENDING_APPROVAL", "APPROVED", "REJECTED", "CANCELLED", "EXPIRED"].includes(decision)) {
      return fail("قرار غير صالح لعرض السعر", 422);
    }

    const existing = await prisma.repairQuote.findFirst({ where: { id: quoteId, repairId: id } });
    if (!existing) return fail("عرض السعر غير موجود", 404);

    const now = new Date();
    const updatedQuote = await prisma.$transaction(async (tx) => {
      const q = await tx.repairQuote.update({
        where: { id: quoteId },
        data: {
          status: decision,
          decidedAt: decision === "APPROVED" || decision === "REJECTED" ? now : existing.decidedAt,
          decidedById: decision === "APPROVED" || decision === "REJECTED" ? auth.userId : existing.decidedById,
          decisionNotes: decisionNotes ?? existing.decisionNotes,
        },
        include: {
          createdBy: { select: { id: true, name: true } },
          decidedBy: { select: { id: true, name: true } },
        },
      });

      let nextRepairStatus = repair.status;
      let nextQuoteStatus = repair.quoteStatus;
      const extraRepairData: Record<string, unknown> = {};

      if (decision === "PENDING_APPROVAL") {
        nextQuoteStatus = "PENDING";
        if (!["DELIVERED", "CANCELLED"].includes(repair.status)) nextRepairStatus = "WAITING_APPROVAL";
      } else if (decision === "APPROVED") {
        nextQuoteStatus = "APPROVED";
        if (!["DELIVERED", "CANCELLED", "IN_REPAIR", "TESTING", "READY"].includes(repair.status)) {
          nextRepairStatus = "APPROVED";
        }
        extraRepairData.finalCost = existing.total;
        extraRepairData.laborCost = existing.laborCost;
        extraRepairData.extraServicesCost = existing.extraServices;
        extraRepairData.discount = existing.discount;
        extraRepairData.tax = existing.tax;
        extraRepairData.quoteRespondedAt = now;
      } else if (decision === "REJECTED") {
        nextQuoteStatus = "REJECTED";
        if (!["DELIVERED", "CANCELLED"].includes(repair.status)) nextRepairStatus = "REJECTED";
        extraRepairData.quoteRespondedAt = now;
      } else if (decision === "CANCELLED" || decision === "EXPIRED") {
        nextQuoteStatus = decision;
      }

      await tx.repair.update({
        where: { id },
        data: {
          ...extraRepairData,
          quoteStatus: nextQuoteStatus,
          status: nextRepairStatus,
          history: {
            create: {
              fromStatus: repair.status,
              toStatus: nextRepairStatus,
              changedById: auth.userId,
              note: `عرض السعر v${existing.version} → ${decision}${decisionNotes ? ` — ${decisionNotes}` : ""}`,
            },
          },
        },
      });

      return q;
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: `repair.quote_${decision.toLowerCase()}`,
      entity: "repair",
      entityId: id,
      details: { ticketNumber: repair.ticketNumber, quoteId, version: existing.version, decision, decisionNotes },
    });

    if (decision === "APPROVED" || decision === "REJECTED") {
      await prisma.notification.create({
        data: {
          tenantId: auth.tenantId,
          title:
            decision === "APPROVED"
              ? `موافقة الزبون على عرض السعر ${repair.ticketNumber}`
              : `رفض الزبون لعرض السعر ${repair.ticketNumber}`,
          message: `${repair.customer.name} — v${existing.version} (${existing.total})`,
          type: decision === "APPROVED" ? "success" : "warning",
          link: `/repairs/${id}`,
        },
      });
      broadcast({
        type: "repair.updated",
        title: `تحديث عرض السعر ${repair.ticketNumber}`,
        message: `${decision} — v${existing.version}`,
        link: `/repairs/${id}`,
        data: { kind: "repair", id },
      });
    }

    return ok({ quote: updatedQuote });
  } catch (e) {
    console.error("update quote error", e);
    return fail("فشل تحديث عرض السعر", 500);
  }
}
