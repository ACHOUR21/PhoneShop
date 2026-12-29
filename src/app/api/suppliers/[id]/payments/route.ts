import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { PAYMENT_METHODS } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { getShopSettings } from "@/lib/settings";
import { assertTenantOwnership } from "@/lib/tenant";
import { recordCashLedgerMovement } from "@/lib/treasury-sync";

const paymentSchema = z.object({
  amount: z.coerce.number().min(0.01, "Amount must be greater than 0"),
  paymentMethod: z.enum(PAYMENT_METHODS as unknown as [string, ...string[]]).default("cash"),
  reference: z.string().max(100).optional(),
  notes: z.string().max(500).optional(),
});

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("purchasing.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const supplier = await prisma.supplier.findUnique({ where: { id } });
  if (!supplier || !assertTenantOwnership(supplier.tenantId, auth.tenantId)) {
    return fail("Supplier not found", 404);
  }

  const [payments, purchaseOrders, shop] = await Promise.all([
    prisma.supplierPayment.findMany({
      where: { supplierId: id },
      include: { createdBy: { select: { name: true } } },
      orderBy: { paidAt: "desc" },
      take: 50,
    }),
    prisma.purchaseOrder.findMany({
      where: { tenantId: auth.tenantId, supplierId: id },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    getShopSettings(),
  ]);

  return ok({ supplier, payments, purchaseOrders, shop });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("purchasing.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const supplier = await prisma.supplier.findUnique({ where: { id } });
    if (!supplier || !assertTenantOwnership(supplier.tenantId, auth.tenantId)) {
      return fail("Supplier not found", 404);
    }

    const body = await req.json();
    const parsed = paymentSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid payment", 422);

    const { amount, paymentMethod, reference, notes } = parsed.data;

    const result = await prisma.$transaction(async (tx) => {
      const payment = await tx.supplierPayment.create({
        data: {
          supplierId: id,
          amount,
          paymentMethod,
          reference: reference || null,
          notes: notes || null,
          createdById: auth.userId,
        },
      });
      const updatedSupplier = await tx.supplier.update({
        where: { id },
        data: { balance: Math.max(0, Number(supplier.balance ?? 0) - amount) },
      });
      await recordCashLedgerMovement(tx, {
        tenantId: auth.tenantId,
        type: "SUPPLIER",
        direction: "OUT",
        amount,
        paymentMethod,
        reference: reference || `SUP-${payment.id.slice(-6).toUpperCase()}`,
        notes: `${supplier.name}${notes ? ` — ${notes}` : ""}`,
        userId: auth.userId,
      });
      return { payment, supplier: updatedSupplier };
    });

    await logAudit({
      userId: auth.userId,
      action: "supplier.payment",
      entity: "supplier",
      entityId: id,
      details: { supplier: supplier.name, amount, paymentMethod },
    });

    return ok(result, 201);
  } catch (e) {
    console.error("supplier payment error", e);
    return fail("Failed to record supplier payment", 500);
  }
}
