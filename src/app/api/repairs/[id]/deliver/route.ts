import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireAuth } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { hasAnyPermission } from "@/lib/rbac";
import { assertBranchAccess, calculateRepairPricing } from "@/lib/repair-lifecycle";
import { getSetting, getShopSettings } from "@/lib/settings";
import { broadcast } from "@/lib/sse";
import { assertTenantOwnership } from "@/lib/tenant";
import { repairDeliverySchema } from "@/lib/validators";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;
  if (!hasAnyPermission(auth.role, ["repairs.status", "repairs.edit", "sales.create"])) {
    return fail("Forbidden", 403);
  }

  try {
    const { id } = await params;
    const repair = await prisma.repair.findUnique({
      where: { id },
      include: { customer: true, parts: true, payments: true, qualityChecks: true },
    });
    if (!repair || !assertTenantOwnership(repair.tenantId, auth.tenantId)) {
      return fail("ملف الإصلاح غير موجود", 404);
    }
    if (!(await assertBranchAccess(auth, repair.branch))) {
      return fail("غير مصرح لك بتسليم طلبات هذا الفرع", 403);
    }
    if (repair.status === "DELIVERED") {
      return fail("تم تسليم هذا الجهاز مسبقاً", 409);
    }

    const body = await req.json();
    const parsed = repairDeliverySchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات التسليم غير مكتملة", 422);
    }

    const pricing = calculateRepairPricing(repair, repair.parts ?? [], repair.payments ?? []);
    if (pricing.remainingBalance > 0) {
      const allowCredit = (await getSetting("allow_credit_delivery")) === "true";
      const canOverride = (auth.role === "ADMIN" || auth.role === "MANAGER") && parsed.data.allowUnpaidOverride;
      if (!allowCredit && !canOverride) {
        return fail(
          `لا يمكن التسليم مع وجود رصيد متبقي (${pricing.remainingBalance}) إلا بعد التحصيل أو بصلاحية إدارية صريحة`,
          422
        );
      }
    }

    const shop = await getShopSettings();
    const now = new Date();
    const warrantyDays = parsed.data.warrantyDays;
    const warrantyTerms = parsed.data.warrantyTerms?.trim() || shop.warranty_terms;

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.repair.update({
        where: { id },
        data: {
          status: "DELIVERED",
          readyAt: repair.readyAt ?? now,
          returnedAt: now,
          deliveredById: auth.userId,
          receivedByName: parsed.data.receivedByName.trim(),
          warrantyDays,
          notifiedAt: parsed.data.notifyMethod ? now : repair.notifiedAt,
          notifyMethod: parsed.data.notifyMethod || repair.notifyMethod,
          paidAmount: pricing.paidAmount,
          paymentStatus: pricing.paymentStatus,
          history: {
            create: {
              fromStatus: repair.status,
              toStatus: "DELIVERED",
              changedById: auth.userId,
              note: `تم التسليم إلى: ${parsed.data.receivedByName.trim()} | الضمان: ${warrantyDays} يوم | المتبقي: ${pricing.remainingBalance}${parsed.data.notes ? ` — ${parsed.data.notes}` : ""}`,
            },
          },
        },
      });

      let warranty = null;
      if (warrantyDays > 0) {
        const endsAt = new Date(now.getTime() + warrantyDays * 86_400_000);
        warranty = await tx.repairWarranty.create({
          data: {
            repairId: id,
            warrantyDays,
            startsAt: now,
            endsAt,
            terms: warrantyTerms,
            status: "ACTIVE",
          },
        });
      }

      return { repair: updated, warranty };
    });

    await logAudit({
      userId: auth.userId,
      action: "repair.delivered",
      entity: "repair",
      entityId: id,
      details: {
        ticketNumber: repair.ticketNumber,
        receivedByName: parsed.data.receivedByName.trim(),
        warrantyDays,
        paidAmount: pricing.paidAmount,
        remainingBalance: pricing.remainingBalance,
      },
    });

    broadcast({
      type: "repair.updated",
      title: `تم تسليم ${repair.ticketNumber}`,
      message: `${repair.customer.name} — ${parsed.data.receivedByName.trim()}`,
      link: `/repairs/${id}`,
      data: { kind: "repair", id, status: "DELIVERED" },
    });

    return ok({ ...result, pricing, shop });
  } catch (e) {
    console.error("deliver repair error", e);
    return fail("فشل تسجيل عملية التسليم", 500);
  }
}
