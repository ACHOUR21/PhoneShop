import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";
import { recordCashLedgerMovement } from "@/lib/treasury-sync";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("sales.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const sale = await prisma.sale.findUnique({ where: { id } });
  if (!sale || !assertTenantOwnership(sale.tenantId, auth.tenantId)) {
    return fail("Sale not found", 404);
  }

  const installments = await prisma.saleInstallment.findMany({
    where: { saleId: id },
    orderBy: { installmentNo: "asc" },
  });
  return ok({ data: installments });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("sales.create");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const sale = await prisma.sale.findUnique({ where: { id } });
    if (!sale || !assertTenantOwnership(sale.tenantId, auth.tenantId)) {
      return fail("Sale not found", 404);
    }

    const body = await req.json();
    const installmentId = String(body?.installmentId ?? "");
    const amount = Number(body?.amount) || 0;
    const paymentMethod = typeof body?.paymentMethod === "string" ? body.paymentMethod : "cash";
    if (!installmentId || amount <= 0) {
      return fail("يرجى تحديد القسط ومبلغ الدفع", 422);
    }

    const result = await prisma.$transaction(async (tx) => {
      const inst = await tx.saleInstallment.findFirst({ where: { id: installmentId, saleId: id } });
      if (!inst) throw new Error("NOT_FOUND");

      const nextPaid = Math.min(Number(inst.amount), Number(inst.paidAmount) + amount);
      const delta = nextPaid - Number(inst.paidAmount);
      if (delta <= 0) throw new Error("ALREADY_PAID");

      const nextStatus = nextPaid >= Number(inst.amount) ? "PAID" : "PARTIAL";
      const updatedInst = await tx.saleInstallment.update({
        where: { id: installmentId },
        data: {
          paidAmount: nextPaid,
          status: nextStatus,
          paidAt: nextStatus === "PAID" ? new Date() : inst.paidAt,
          notes: body?.notes ? String(body.notes) : inst.notes,
        },
      });

      const nextSalePaid = Math.min(Number(sale.total), Number(sale.amountPaid) + delta);
      const nextSaleStatus = nextSalePaid >= Number(sale.total) ? "COMPLETED" : "PENDING";
      const updatedSale = await tx.sale.update({
        where: { id },
        data: { amountPaid: nextSalePaid, status: nextSaleStatus },
      });

      await recordCashLedgerMovement(tx, {
        tenantId: auth.tenantId,
        branchName: sale.branch || "Main",
        type: "SALE",
        direction: "IN",
        amount: delta,
        paymentMethod,
        reference: `${sale.invoiceNumber}-P${inst.installmentNo}`,
        notes: `Installment #${inst.installmentNo} (${sale.invoiceNumber})`,
        userId: auth.userId,
      });

      return { installment: updatedInst, sale: updatedSale, paidDelta: delta };
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "sale.installment_paid",
      entity: "sale",
      entityId: id,
      afterValue: { installmentId, paidDelta: result.paidDelta, saleStatus: result.sale.status },
    });

    return ok(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "NOT_FOUND") return fail("القسط غير موجود", 404);
    if (msg === "ALREADY_PAID") return fail("تم سداد هذا القسط بالكامل مسبقًا", 400);
    console.error("installment payment error", e);
    return fail("فشل تسجيل دفعة القسط", 500);
  }
}
