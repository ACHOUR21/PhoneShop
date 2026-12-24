import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantWriteAllowed, getTenantOverview } from "@/lib/tenant";
import { generateTicketNumber } from "@/lib/utils";

export async function GET() {
  const auth = await requirePermissionApi("inventory.view");
  if (isAuthResponse(auth)) return auth;

  const transfers = await prisma.stockTransfer.findMany({
    where: { tenantId: auth.tenantId },
    include: { product: { select: { id: true, sku: true, name: true, quantity: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return ok({ data: transfers });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const writeCheck = await assertTenantWriteAllowed(auth.tenantId);
    if (!writeCheck.allowed) return fail(writeCheck.message, 403);

    const overview = await getTenantOverview(auth.tenantId);
    if (overview && !overview.plan.interBranchTransfer) {
      return fail("ميزة نقل المخزون بين الفروع متاحة في باقة BUSINESS. يرجى الترقية من صفحة الاشتراك.", 403);
    }

    const body = await req.json();
    const fromBranch = String(body?.fromBranch ?? "").trim();
    const toBranch = String(body?.toBranch ?? "").trim();
    const productId = String(body?.productId ?? "").trim();
    const quantity = Math.max(1, Math.floor(Number(body?.quantity) || 1));
    const imei = body?.imei ? String(body.imei).trim() : null;
    const notes = body?.notes ? String(body.notes).trim().slice(0, 300) : null;

    if (!fromBranch || !toBranch) return fail("يرجى تحديد الفرع المرسل والمستقبل", 422);
    if (fromBranch === toBranch) return fail("لا يمكن النقل إلى نفس الفرع", 422);
    if (!productId) return fail("المنتج مطلوب", 422);

    const transfer = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (!product) throw new Error("NOT_FOUND");
      if (product.quantity < quantity) throw new Error("INSUFFICIENT_STOCK");

      const referenceNumber = generateTicketNumber("TRF");
      const beforeQty = product.quantity;
      const afterQty = beforeQty - quantity;

      await tx.product.update({ where: { id: productId }, data: { quantity: afterQty } });
      await tx.stockMovement.create({
        data: {
          productId,
          type: "TRANSFER_OUT",
          quantity: -quantity,
          beforeQty,
          afterQty,
          reference: referenceNumber,
          reason: `نقل مخزون من ${fromBranch} إلى ${toBranch}${imei ? ` (IMEI: ${imei})` : ""}`,
          userId: auth.userId,
        },
      });

      return tx.stockTransfer.create({
        data: {
          tenantId: auth.tenantId,
          referenceNumber,
          fromBranch,
          toBranch,
          productId,
          quantity,
          imei,
          status: "IN_TRANSIT",
          notes,
          createdById: auth.userId,
        },
        include: { product: { select: { id: true, sku: true, name: true } } },
      });
    });

    await logAudit({
      userId: auth.userId,
      action: "transfer.created",
      entity: "stockTransfer",
      entityId: transfer.id,
      details: { referenceNumber: transfer.referenceNumber, fromBranch, toBranch, quantity, imei },
    });

    return ok({ transfer }, 201);
  } catch (e) {
    if (e instanceof Error && e.message === "NOT_FOUND") return fail("المنتج غير موجود", 404);
    if (e instanceof Error && e.message === "INSUFFICIENT_STOCK") return fail("الكمية المطلوبة غير متوفرة في المخزون", 422);
    console.error("stock transfer create error", e);
    return fail("Failed to create stock transfer", 500);
  }
}
