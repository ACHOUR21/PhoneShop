import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";
import { generateTicketNumber } from "@/lib/utils";

const supplierReturnSchema = z.object({
  productId: z.string().min(1, "يرجى اختيار المنتج"),
  quantity: z.coerce.number().int().min(1, "الكمية يجب أن تكون 1 على الأقل"),
  unitCost: z.coerce.number().min(0).optional(),
  reason: z.string().min(3, "يرجى ذكر سبب الإرجاع للمورد").max(500),
});

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("purchasing.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const supplier = await prisma.supplier.findUnique({ where: { id } });
  if (!supplier || !assertTenantOwnership(supplier.tenantId, auth.tenantId)) {
    return fail("Supplier not found", 404);
  }

  const returns = await prisma.supplierReturn.findMany({
    where: { supplierId: id, tenantId: auth.tenantId },
    include: {
      product: { select: { id: true, name: true, sku: true } },
      createdBy: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return ok({ data: returns });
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
    const parsed = supplierReturnSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات الإرجاع غير صالحة", 422);
    }

    const { productId, quantity, reason } = parsed.data;
    const returnNumber = generateTicketNumber("SRET");

    const result = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) {
        throw new Error("PRODUCT_NOT_FOUND");
      }
      const beforeQty = Number(product.quantity) || 0;
      if (beforeQty < quantity) {
        throw new Error(`INSUFFICIENT_STOCK:${product.name}`);
      }

      const unitCost = parsed.data.unitCost !== undefined ? parsed.data.unitCost : Number(product.costPrice) || 0;
      const totalAmount = Math.round(quantity * unitCost * 100) / 100;
      const afterQty = beforeQty - quantity;

      await tx.product.update({ where: { id: productId }, data: { quantity: afterQty } });
      await tx.stockMovement.create({
        data: {
          productId,
          type: "ADJUSTMENT",
          quantity: -quantity,
          beforeQty,
          afterQty,
          reference: returnNumber,
          reason: `Supplier return (${supplier.name}): ${reason}`,
          userId: auth.userId,
        },
      });

      const nextBalance = Math.max(0, (Number(supplier.balance) || 0) - totalAmount);
      const updatedSupplier = await tx.supplier.update({
        where: { id: supplier.id },
        data: { balance: nextBalance },
      });

      const record = await tx.supplierReturn.create({
        data: {
          tenantId: auth.tenantId,
          supplierId: supplier.id,
          returnNumber,
          productId,
          quantity,
          unitCost,
          totalAmount,
          reason: reason.trim(),
          createdById: auth.userId,
        },
      });

      return { record, supplier: updatedSupplier, productAfterQty: afterQty };
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "supplier.return_created",
      entity: "supplier",
      entityId: supplier.id,
      afterValue: {
        returnNumber,
        productId,
        quantity,
        totalAmount: result.record.totalAmount,
        newSupplierBalance: result.supplier.balance,
      },
    });

    return ok(result, 201);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "PRODUCT_NOT_FOUND") return fail("المنتج غير موجود", 404);
    if (msg.startsWith("INSUFFICIENT_STOCK:")) {
      return fail(`المخزون المتاح غير كافٍ لإرجاع: ${msg.slice(19)}`, 422);
    }
    console.error("supplier return error", e);
    return fail("فشل تسجيل مرتجع المورد", 500);
  }
}
