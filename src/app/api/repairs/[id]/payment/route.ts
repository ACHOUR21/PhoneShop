import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { repairPaymentSchema } from "@/lib/validators";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const repair = await prisma.repair.findUnique({ where: { id } });
    if (!repair) return fail("Repair not found", 404);

    const body = await req.json();
    const parsed = repairPaymentSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid payment", 422);

    const { amount, paymentMethod, note } = parsed.data;
    const prevPaid = Math.max(Number(repair.paidAmount ?? 0), Number(repair.deposit ?? 0));
    const newPaid = prevPaid + amount;
    const bill = Number(repair.finalCost) || Number(repair.estimatedCost) || 0;
    const paymentStatus = bill > 0 && newPaid >= bill ? "PAID" : "PARTIAL";

    const updated = await prisma.$transaction(async (tx) => {
      const r = await tx.repair.update({
        where: { id },
        data: {
          paidAmount: newPaid,
          paymentStatus,
          paymentMethod,
          history: {
            create: {
              fromStatus: repair.status,
              toStatus: repair.status,
              changedById: auth.userId,
              note: `Payment received: ${amount} (${paymentMethod})${note ? ` — ${note}` : ""}`,
            },
          },
        },
      });
      return r;
    });

    await logAudit({
      userId: auth.userId,
      action: "repair.payment",
      entity: "repair",
      entityId: id,
      details: { ticketNumber: repair.ticketNumber, amount, paymentMethod, newPaid, paymentStatus },
    });

    return ok({ repair: updated });
  } catch (e) {
    console.error("repair payment error", e);
    return fail("Failed to record payment", 500);
  }
}
