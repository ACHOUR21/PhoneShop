import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertBranchAccess } from "@/lib/repair-lifecycle";
import { broadcast } from "@/lib/sse";
import { assertTenantOwnership } from "@/lib/tenant";
import { repairQualityCheckBatchSchema } from "@/lib/validators";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
    const parsed = repairQualityCheckBatchSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات الاختبارات غير صالحة", 422);
    }

    const { checks, overrideReason } = parsed.data;
    const failedCore = checks.filter((c) => c.isCore && c.result === "FAIL");
    const canOverride = auth.role === "ADMIN" || auth.role === "MANAGER";
    const hasValidOverride = Boolean(canOverride && overrideReason?.trim());

    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      // Replace/upsert check results cleanly per repairId + itemKey
      const existingChecks = await tx.repairQualityCheck.findMany({ where: { repairId: id } });
      const byKey = new Map<string, string>(
        existingChecks.map((ec) => [String(ec.itemKey), String(ec.id)])
      );

      const saved: unknown[] = [];
      for (const c of checks) {
        const existingId = byKey.get(c.itemKey);
        const payload = {
          label: c.label,
          isCore: c.isCore,
          result: c.result,
          notes: c.notes || null,
          checkedById: auth.userId,
          checkedAt: now,
          overrideReason: c.isCore && c.result === "FAIL" && hasValidOverride ? overrideReason!.trim() : null,
          overriddenById: c.isCore && c.result === "FAIL" && hasValidOverride ? auth.userId : null,
        };
        if (existingId) {
          saved.push(
            await tx.repairQualityCheck.update({
              where: { id: existingId },
              data: payload,
              include: { checkedBy: { select: { id: true, name: true } } },
            })
          );
        } else {
          saved.push(
            await tx.repairQualityCheck.create({
              data: { repairId: id, itemKey: c.itemKey, ...payload },
              include: { checkedBy: { select: { id: true, name: true } } },
            })
          );
        }
      }

      let nextStatus = repair.status;
      let historyNote = `تم تسجيل نتائج اختبارات الجودة (${checks.filter((c) => c.result === "PASS").length} ناجح / ${failedCore.length} فشل أساسي)`;

      if (failedCore.length > 0 && !hasValidOverride && !["DELIVERED", "CANCELLED"].includes(repair.status)) {
        nextStatus = "RE_REPAIR";
        historyNote = `فشل اختبار أساسي (${failedCore.map((f) => f.label).join("، ")}) — تم إعادة الطلب للإصلاح`;
      } else if (failedCore.length === 0 && repair.status === "TESTING") {
        nextStatus = "READY";
        historyNote = "نجحت جميع الاختبارات الأساسية — الجهاز جاهز للتسليم";
      } else if (failedCore.length > 0 && hasValidOverride) {
        nextStatus = "READY";
        historyNote = `تم قبول الجاهزية باستثناء إداري موثق: ${overrideReason!.trim()}`;
      }

      const updatedRepair = await tx.repair.update({
        where: { id },
        data: {
          status: nextStatus,
          readyAt: nextStatus === "READY" ? now : repair.readyAt,
          history: {
            create: {
              fromStatus: repair.status,
              toStatus: nextStatus,
              changedById: auth.userId,
              note: historyNote,
            },
          },
        },
      });

      return { checks: saved, repair: updatedRepair, failedCoreCount: failedCore.length };
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "repair.quality_checked",
      entity: "repair",
      entityId: id,
      details: {
        ticketNumber: repair.ticketNumber,
        failedCoreCount: result.failedCoreCount,
        nextStatus: result.repair.status,
        overrideReason: hasValidOverride ? overrideReason : null,
      },
    });

    if (result.repair.status === "READY") {
      await prisma.notification.create({
        data: {
          tenantId: auth.tenantId,
          title: `الجهاز جاهز للتسليم ${repair.ticketNumber}`,
          message: `${repair.customer.name} — ${repair.brand} ${repair.model}`,
          type: "success",
          link: `/repairs/${id}`,
        },
      });
      broadcast({
        type: "repair.updated",
        title: `جاهز للتسليم ${repair.ticketNumber}`,
        message: `${repair.brand} ${repair.model}`,
        link: `/repairs/${id}`,
        data: { kind: "repair", id, status: "READY" },
      });
    }

    return ok(result);
  } catch (e) {
    console.error("quality checks error", e);
    return fail("فشل حفظ نتائج اختبارات الجودة", 500);
  }
}
