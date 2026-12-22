import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("sales.create");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const shift = await prisma.cashShift.findUnique({ where: { id } });
    if (!shift) return fail("Shift not found", 404);
    if (shift.status === "CLOSED") return fail("Shift already closed", 400);
    if (shift.userId !== auth.userId && auth.role !== "ADMIN" && auth.role !== "MANAGER") {
      return fail("Forbidden", 403);
    }

    const body = await req.json();
    const closingCash = Math.max(0, Number(body?.closingCash) || 0);

    const sales = await prisma.sale.findMany({
      where: { shiftId: id, status: { in: ["COMPLETED", "PENDING"] } },
    });
    let totalCashSales = 0;
    let totalCardSales = 0;
    let totalTransferSales = 0;
    for (const s of sales) {
      const paid = Math.min(Number(s.total), Number(s.amountPaid ?? s.total));
      if (s.paymentMethod === "cash") totalCashSales += paid;
      else if (s.paymentMethod === "card") totalCardSales += paid;
      else totalTransferSales += paid;
    }

    const expectedCash = Number(shift.openingCash) + totalCashSales;
    const difference = closingCash - expectedCash;

    const updated = await prisma.cashShift.update({
      where: { id },
      data: {
        status: "CLOSED",
        totalCashSales,
        totalCardSales,
        totalTransferSales,
        expectedCash,
        closingCash,
        difference,
        notes: body?.notes !== undefined ? String(body.notes) : shift.notes,
        closedAt: new Date(),
      },
    });

    await logAudit({
      userId: auth.userId,
      action: "shift.closed",
      entity: "cashShift",
      entityId: id,
      details: { expectedCash, closingCash, difference },
    });

    return ok({ shift: updated });
  } catch (e) {
    console.error("close shift error", e);
    return fail("Failed to close shift", 500);
  }
}
