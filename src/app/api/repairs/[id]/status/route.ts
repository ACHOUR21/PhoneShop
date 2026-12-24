import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { normalizeStatus } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { assertBranchAccess, calculateRepairPricing } from "@/lib/repair-lifecycle";
import { getSetting } from "@/lib/settings";
import { broadcast } from "@/lib/sse";
import { assertTenantOwnership } from "@/lib/tenant";
import { repairStatusSchema, validateStatusTransition } from "@/lib/validators";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.status");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const body = await req.json();
    const parsed = repairStatusSchema.safeParse(body);
    if (!parsed.success) return fail("حالة غير صالحة", 422);

    const repair = await prisma.repair.findUnique({
      where: { id },
      include: {
        customer: true,
        quotes: { orderBy: { version: "desc" } },
        qualityChecks: true,
        parts: true,
        payments: true,
      },
    });
    if (!repair || !assertTenantOwnership(repair.tenantId, auth.tenantId)) {
      return fail("ملف الإصلاح غير موجود", 404);
    }

    if (!(await assertBranchAccess(auth, repair.branch))) {
      return fail("غير مصرح لك بتعديل طلبات هذا الفرع", 403);
    }

    const toStatus = normalizeStatus(parsed.data.status);
    const check = validateStatusTransition(repair.status, toStatus);
    if (!check.ok) return fail(check.error ?? "انتقال غير مسموح بين الحالات", 422);

    // Business guardrail 1: Cannot start repair if approval is required and no quote is approved
    if (toStatus === "IN_REPAIR" && repair.requiresApproval) {
      const latestQuote = (repair.quotes ?? [])[0];
      const hasApproved =
        repair.quoteStatus === "APPROVED" || (latestQuote && latestQuote.status === "APPROVED");
      if (!hasApproved && (repair.quotes?.length ?? 0) > 0) {
        return fail("لا يمكن بدء الإصلاح قبل تسجيل موافقة الزبون على عرض السعر", 422);
      }
    }

    // Business guardrail 2: Cannot mark READY if any core QC check FAILED unless ADMIN/MANAGER overrides with reason
    if (toStatus === "READY") {
      const failedCore = (repair.qualityChecks ?? []).filter(
        (qc: { isCore: boolean; result: string }) => qc.isCore && qc.result === "FAIL"
      );
      if (failedCore.length > 0) {
        const canOverride = auth.role === "ADMIN" || auth.role === "MANAGER";
        const overrideReason = parsed.data.overrideReason?.trim();
        if (!canOverride || !overrideReason) {
          return fail(
            "فشل اختبار جودة أساسي — يجب إعادة الجهاز للإصلاح أو توثيق استثناء إداري",
            422
          );
        }
      }
    }

    // Business guardrail 3: Delivery with remaining unpaid balance requires permission or shop setting
    if (toStatus === "DELIVERED") {
      const pricing = calculateRepairPricing(repair, repair.parts ?? [], repair.payments ?? []);
      if (pricing.remainingBalance > 0) {
        const allowCredit = (await getSetting("allow_credit_delivery")) === "true";
        const canOverride = auth.role === "ADMIN" || auth.role === "MANAGER";
        if (!allowCredit && !canOverride) {
          return fail("لا يمكن تسليم الجهاز مع وجود رصيد متبقي إلا بصلاحية المدير أو تفعيل التسليم الآجل", 422);
        }
      }
    }

    const now = new Date();
    const updateData: Record<string, unknown> = {
      status: toStatus,
      quoteStatus:
        toStatus === "WAITING_APPROVAL" || (toStatus === "DIAGNOSED" && repair.quoteStatus === "NONE" && repair.estimatedCost > 0)
          ? "PENDING"
          : toStatus === "APPROVED"
            ? "APPROVED"
            : toStatus === "REJECTED"
              ? "REJECTED"
              : repair.quoteStatus,
      startedAt: toStatus === "IN_REPAIR" && !repair.startedAt ? now : repair.startedAt,
      readyAt: toStatus === "READY" ? now : repair.readyAt,
      returnedAt: toStatus === "DELIVERED" ? now : repair.returnedAt,
      history: {
        create: {
          fromStatus: repair.status,
          toStatus,
          changedById: auth.userId,
          note: [parsed.data.note, parsed.data.overrideReason ? `[استثناء إداري: ${parsed.data.overrideReason}]` : ""]
            .filter(Boolean)
            .join(" — ") || null,
        },
      },
    };

    const updated = await prisma.repair.update({
      where: { id },
      data: updateData,
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "repair.status_changed",
      entity: "repair",
      entityId: id,
      details: {
        ticketNumber: repair.ticketNumber,
        from: repair.status,
        to: toStatus,
        note: parsed.data.note ?? null,
        overrideReason: parsed.data.overrideReason ?? null,
      },
    });

    await prisma.notification.create({
      data: {
        tenantId: auth.tenantId,
        title: `تحديث حالة ${repair.ticketNumber} → ${toStatus}`,
        message: `${repair.customer.name} — ${repair.brand} ${repair.model}`,
        type: toStatus === "READY" ? "success" : toStatus === "RE_REPAIR" ? "warning" : "repair",
        link: `/repairs/${repair.id}`,
      },
    });
    broadcast({
      type: "repair.updated",
      title: `تحديث حالة ${repair.ticketNumber}`,
      message: `${repair.brand} ${repair.model} → ${toStatus}`,
      link: `/repairs/${repair.id}`,
      data: { kind: "repair", id: repair.id, status: toStatus },
    });

    return ok({ repair: updated });
  } catch (e) {
    console.error("status change error", e);
    return fail("فشل تغيير حالة الإصلاح", 500);
  }
}
