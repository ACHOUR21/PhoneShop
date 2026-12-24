import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireSuperAdminApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

// Super-Admin approval/rejection for BaridiMob / CCP / manual subscription invoices
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdminApi();
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const body = await req.json();
    const action = body?.action === "approve" ? "approve" : body?.action === "reject" ? "reject" : null;
    if (!action) return fail("action must be approve or reject", 422);

    const invoice = await prisma.subscriptionInvoice.findUnique({ where: { id } });
    if (!invoice) return fail("الفاتورة غير موجودة", 404);
    if (invoice.status !== "PENDING") return fail("تمت معالجة هذه الفاتورة مسبقًا", 409);

    const now = new Date();
    const days = invoice.billingCycle === "YEARLY" ? 365 : 30;
    const periodEnd = new Date(now.getTime() + days * 24 * 3600 * 1000);

    const updated = await prisma.$transaction(async (tx) => {
      const inv = await tx.subscriptionInvoice.update({
        where: { id },
        data: {
          status: action === "approve" ? "PAID" : "REJECTED",
          reviewedById: auth.userId,
          paidAt: action === "approve" ? now : null,
          periodStart: action === "approve" ? now : invoice.periodStart,
          periodEnd: action === "approve" ? periodEnd : invoice.periodEnd,
          proofNote: body?.note ? String(body.note).slice(0, 300) : invoice.proofNote,
        },
      });

      if (action === "approve") {
        await tx.tenant.update({
          where: { id: invoice.tenantId },
          data: {
            planCode: invoice.planCode,
            subscriptionStatus: "ACTIVE",
            currentPeriodEnd: periodEnd,
            active: true,
          },
        });
      }

      await tx.notification.create({
        data: {
          tenantId: invoice.tenantId,
          title: action === "approve" ? `تم تفعيل باقة ${invoice.planCode}` : `تم رفض وصل الدفع ${invoice.invoiceNumber}`,
          message:
            action === "approve"
              ? `تم تأكيد الفاتورة ${invoice.invoiceNumber} وتفعيل الاشتراك بنجاح.`
              : body?.note
                ? String(body.note)
                : `يرجى مراجعة بيانات وصل الدفع للفاتورة ${invoice.invoiceNumber}.`,
          type: action === "approve" ? "success" : "warning",
          link: "/billing",
        },
      });

      return inv;
    });

    await logAudit({
      userId: auth.userId,
      action: action === "approve" ? "admin.invoice_approved" : "admin.invoice_rejected",
      entity: "subscriptionInvoice",
      entityId: id,
      details: { tenantId: invoice.tenantId, planCode: invoice.planCode, amount: invoice.amount },
    });

    return ok({ invoice: updated });
  } catch (e) {
    console.error("admin invoice review error", e);
    return fail("Failed to review invoice", 500);
  }
}
