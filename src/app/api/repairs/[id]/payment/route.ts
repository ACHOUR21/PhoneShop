import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireAuth } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { hasAnyPermission } from "@/lib/rbac";
import { assertBranchAccess, calculateRepairPricing } from "@/lib/repair-lifecycle";
import { getShopSettings } from "@/lib/settings";
import { broadcast } from "@/lib/sse";
import { assertTenantOwnership } from "@/lib/tenant";
import { recordCashLedgerMovement } from "@/lib/treasury-sync";
import { generateTicketNumber } from "@/lib/utils";
import { repairPaymentSchema } from "@/lib/validators";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;
  if (!hasAnyPermission(auth.role, ["repairs.edit", "sales.create"])) {
    return fail("Forbidden", 403);
  }

  try {
    const { id } = await params;
    const repair = await prisma.repair.findUnique({
      where: { id },
      include: { customer: true, parts: true, payments: true },
    });
    if (!repair || !assertTenantOwnership(repair.tenantId, auth.tenantId)) {
      return fail("ملف الإصلاح غير موجود", 404);
    }
    if (!(await assertBranchAccess(auth, repair.branch))) {
      return fail("غير مصرح لك بتسجيل دفعات لهذا الفرع", 403);
    }

    const body = await req.json();
    const parsed = repairPaymentSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "قيمة الدفع غير صالحة", 422);

    const { amount, paymentMethod, note } = parsed.data;
    const referenceNumber = generateTicketNumber("PAY");

    const { updated, payment, pricing } = await prisma.$transaction(async (tx) => {
      const createdPayment = await tx.repairPayment.create({
        data: {
          repairId: id,
          referenceNumber,
          amount,
          paymentMethod,
          notes: note || null,
          receivedById: auth.userId,
        },
        include: { receivedBy: { select: { name: true } } },
      });

      const allPayments = [...(repair.payments ?? []), createdPayment];
      const nextPricing = calculateRepairPricing(
        { ...repair, paidAmount: Math.max(Number(repair.paidAmount ?? 0), Number(repair.deposit ?? 0)) + amount },
        repair.parts ?? [],
        allPayments
      );

      const updatedRepair = await tx.repair.update({
        where: { id },
        data: {
          paidAmount: nextPricing.paidAmount,
          paymentStatus: nextPricing.paymentStatus,
          paymentMethod,
          history: {
            create: {
              fromStatus: repair.status,
              toStatus: repair.status,
              changedById: auth.userId,
              note: `دفعة مستلمة ${referenceNumber}: ${amount} (${paymentMethod})${note ? ` — ${note}` : ""}`,
            },
          },
        },
      });

      await recordCashLedgerMovement(tx, {
        tenantId: auth.tenantId,
        branchName: repair.branch,
        type: "REPAIR",
        direction: "IN",
        amount,
        paymentMethod,
        reference: referenceNumber,
        notes: `${repair.ticketNumber} (${repair.brand} ${repair.model})${note ? ` — ${note}` : ""}`,
        userId: auth.userId,
      });

      return { updated: updatedRepair, payment: createdPayment, pricing: nextPricing };
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "repair.payment",
      entity: "repair",
      entityId: id,
      details: {
        ticketNumber: repair.ticketNumber,
        referenceNumber,
        amount,
        paymentMethod,
        newPaid: pricing.paidAmount,
        remainingBalance: pricing.remainingBalance,
        paymentStatus: pricing.paymentStatus,
      },
    });

    await prisma.notification.create({
      data: {
        tenantId: auth.tenantId,
        title: `دفعة صيانة ${repair.ticketNumber}`,
        message: `${referenceNumber} — ${amount} (${paymentMethod})`,
        type: "success",
        link: `/repairs/${id}`,
      },
    });
    broadcast({
      type: "repair.updated",
      title: `دفعة صيانة ${repair.ticketNumber}`,
      message: `${amount} (${paymentMethod})`,
      link: `/repairs/${id}`,
      data: { kind: "repair", id },
    });

    const shop = await getShopSettings();
    return ok({ repair: updated, payment, pricing, shop }, 201);
  } catch (e) {
    console.error("repair payment error", e);
    return fail("فشل تسجيل الدفعة", 500);
  }
}
