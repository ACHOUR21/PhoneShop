import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertBranchAccess, calculateRepairPricing } from "@/lib/repair-lifecycle";
import { broadcast } from "@/lib/sse";
import { assertTenantOwnership } from "@/lib/tenant";
import { repairPartSchema } from "@/lib/validators";

async function syncRepairCostFromParts(tx: typeof prisma, repairId: string) {
  const repair = await tx.repair.findUnique({
    where: { id: repairId },
    include: { parts: true, payments: true },
  });
  if (!repair) return;
  const pricing = calculateRepairPricing(repair, repair.parts ?? [], repair.payments ?? []);
  await tx.repair.update({
    where: { id: repairId },
    data: {
      finalCost: pricing.customerTotal,
      paidAmount: pricing.paidAmount,
      paymentStatus: pricing.paymentStatus,
    },
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const repair = await prisma.repair.findUnique({ where: { id } });
    if (!repair || !assertTenantOwnership(repair.tenantId, auth.tenantId)) {
      return fail("ملف الإصلاح غير موجود", 404);
    }
    if (!(await assertBranchAccess(auth, repair.branch))) {
      return fail("غير مصرح لك بتعديل طلبات هذا الفرع", 403);
    }

    const body = await req.json();
    const parsed = repairPartSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "بيانات قطعة الغيار غير صالحة", 422);

    const { productId, sku, name, quantity, unitCost, unitPrice, supplierSource, batchOrSerial, issueNow } =
      parsed.data;
    let lowStockProduct: { id: string; name: string; quantity: number; minQuantity: number } | null = null;

    const part = await prisma.$transaction(async (tx) => {
      let resolvedName = name;
      let resolvedSku = sku || null;
      let resolvedCost = unitCost;
      let resolvedPrice = unitPrice;

      if (productId) {
        const product = await tx.product.findUnique({ where: { id: productId } });
        if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) {
          throw new Error("PRODUCT_NOT_FOUND");
        }
        resolvedName = name || product.name;
        resolvedSku = sku || product.sku;
        resolvedCost = unitCost || product.costPrice;
        resolvedPrice = unitPrice || product.sellPrice;

        if (issueNow) {
          if (product.quantity < quantity) throw new Error(`INSUFFICIENT_STOCK:${product.quantity}`);
          const beforeQty = product.quantity;
          const afterQty = beforeQty - quantity;
          await tx.product.update({ where: { id: productId }, data: { quantity: afterQty } });
          await tx.stockMovement.create({
            data: {
              productId,
              type: "REPAIR_PART",
              quantity: -quantity,
              beforeQty,
              afterQty,
              reference: repair.ticketNumber,
              reason: `صرف قطعة للإصلاح ${repair.ticketNumber}`,
              userId: auth.userId,
            },
          });
          if (afterQty <= product.minQuantity) {
            lowStockProduct = {
              id: product.id,
              name: product.name,
              quantity: afterQty,
              minQuantity: product.minQuantity,
            };
          }
        }
      }

      const created = await tx.repairPart.create({
        data: {
          repairId: id,
          productId: productId || null,
          sku: resolvedSku,
          name: resolvedName,
          quantity,
          unitCost: resolvedCost,
          unitPrice: resolvedPrice,
          total: quantity * resolvedPrice,
          supplierSource: supplierSource || null,
          batchOrSerial: batchOrSerial || null,
          status: issueNow ? "ISSUED" : "PLANNED",
          issuedAt: issueNow ? new Date() : null,
          issuedById: issueNow ? auth.userId : null,
        },
      });

      await syncRepairCostFromParts(tx, id);
      return created;
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: issueNow ? "repair.part_issued" : "repair.part_planned",
      entity: "repair",
      entityId: id,
      details: { ticketNumber: repair.ticketNumber, partId: part.id, name: part.name, quantity, issueNow },
    });

    if (lowStockProduct) {
      const lp = lowStockProduct as { id: string; name: string; quantity: number; minQuantity: number };
      await prisma.notification.create({
        data: {
          tenantId: auth.tenantId,
          title: `مخزون منخفض: ${lp.name}`,
          message: `المتبقي ${lp.quantity} فقط (الحد الأدنى ${lp.minQuantity})`,
          type: "stock",
          link: "/inventory",
        },
      });
      broadcast({
        type: "stock.low",
        title: `مخزون منخفض: ${lp.name}`,
        message: `المتبقي ${lp.quantity} فقط`,
        link: "/inventory",
        data: { kind: "stock", id: lp.id },
      });
    }

    return ok({ part }, 201);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "PRODUCT_NOT_FOUND") return fail("المنتج غير موجود في المخزون", 404);
    if (msg.startsWith("INSUFFICIENT_STOCK:")) {
      return fail(`المخزون المتاح غير كافٍ (المتوفر: ${msg.split(":")[1]})`, 422);
    }
    console.error("add repair part error", e);
    return fail("فشل إضافة قطعة الغيار", 500);
  }
}

// Issue a PLANNED part (deduct stock once) OR Return an ISSUED part (reverse stock movement, keep audit record)
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const repair = await prisma.repair.findUnique({ where: { id } });
    if (!repair || !assertTenantOwnership(repair.tenantId, auth.tenantId)) {
      return fail("ملف الإصلاح غير موجود", 404);
    }
    if (!(await assertBranchAccess(auth, repair.branch))) {
      return fail("غير مصرح لك بتعديل طلبات هذا الفرع", 403);
    }

    const body = await req.json();
    const partId = String(body?.partId ?? "");
    const action = String(body?.action ?? "");
    const reason = body?.reason ? String(body.reason).trim() : "";

    if (!partId || (action !== "issue" && action !== "return")) {
      return fail("إجراء غير صالح", 422);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const part = await tx.repairPart.findFirst({ where: { id: partId, repairId: id } });
      if (!part) throw new Error("PART_NOT_FOUND");

      if (action === "issue") {
        if (part.status === "ISSUED") throw new Error("ALREADY_ISSUED");
        if (part.status === "RETURNED") throw new Error("ALREADY_RETURNED");

        if (part.productId) {
          const product = await tx.product.findUnique({ where: { id: part.productId } });
          if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) {
            throw new Error("PRODUCT_NOT_FOUND");
          }
          if (product.quantity < part.quantity) {
            throw new Error(`INSUFFICIENT_STOCK:${product.quantity}`);
          }
          const beforeQty = product.quantity;
          const afterQty = beforeQty - part.quantity;
          await tx.product.update({ where: { id: part.productId }, data: { quantity: afterQty } });
          await tx.stockMovement.create({
            data: {
              productId: part.productId,
              type: "REPAIR_PART",
              quantity: -part.quantity,
              beforeQty,
              afterQty,
              reference: repair.ticketNumber,
              reason: `صرف فعلي للإصلاح ${repair.ticketNumber}`,
              userId: auth.userId,
            },
          });
        }

        const res = await tx.repairPart.update({
          where: { id: partId },
          data: { status: "ISSUED", issuedAt: new Date(), issuedById: auth.userId },
        });
        await syncRepairCostFromParts(tx, id);
        return res;
      } else {
        if (part.status !== "ISSUED") throw new Error("NOT_ISSUED");

        if (part.productId) {
          const product = await tx.product.findUnique({ where: { id: part.productId } });
          if (product && assertTenantOwnership(product.tenantId, auth.tenantId)) {
            const beforeQty = product.quantity;
            const afterQty = beforeQty + part.quantity;
            await tx.product.update({ where: { id: part.productId }, data: { quantity: afterQty } });
            await tx.stockMovement.create({
              data: {
                productId: part.productId,
                type: "REFUND",
                quantity: part.quantity,
                beforeQty,
                afterQty,
                reference: repair.ticketNumber,
                reason: reason || `إرجاع قطعة من الإصلاح ${repair.ticketNumber}`,
                userId: auth.userId,
              },
            });
          }
        }

        const res = await tx.repairPart.update({
          where: { id: partId },
          data: { status: "RETURNED", returnedAt: new Date() },
        });
        await syncRepairCostFromParts(tx, id);
        return res;
      }
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: action === "issue" ? "repair.part_issued" : "repair.part_returned",
      entity: "repair",
      entityId: id,
      details: { ticketNumber: repair.ticketNumber, partId, name: updated.name, reason },
    });

    return ok({ part: updated });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "PART_NOT_FOUND") return fail("قطعة الغيار غير موجودة", 404);
    if (msg === "ALREADY_ISSUED") return fail("تم صرف هذه القطعة مسبقاً — لا يمكن الخصم مرتين", 409);
    if (msg === "ALREADY_RETURNED") return fail("تم إرجاع هذه القطعة مسبقاً", 409);
    if (msg === "NOT_ISSUED") return fail("لا يمكن إرجاع قطعة لم يتم صرفها بعد", 422);
    if (msg === "PRODUCT_NOT_FOUND") return fail("المنتج غير موجود في المخزون", 404);
    if (msg.startsWith("INSUFFICIENT_STOCK:")) {
      return fail(`المخزون المتاح غير كافٍ (المتوفر: ${msg.split(":")[1]})`, 422);
    }
    console.error("patch repair part error", e);
    return fail("فشل تحديث حالة قطعة الغيار", 500);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const repairHeader = await prisma.repair.findUnique({ where: { id } });
  if (!repairHeader || !assertTenantOwnership(repairHeader.tenantId, auth.tenantId)) {
    return fail("ملف الإصلاح غير موجود", 404);
  }
  if (!(await assertBranchAccess(auth, repairHeader.branch))) {
    return fail("غير مصرح لك بتعديل طلبات هذا الفرع", 403);
  }

  const { searchParams } = new URL(req.url);
  const partId = searchParams.get("partId");
  if (!partId) return fail("partId required", 422);

  try {
    await prisma.$transaction(async (tx) => {
      const part = await tx.repairPart.findFirst({ where: { id: partId, repairId: id } });
      if (!part) throw new Error("PART_NOT_FOUND");
      const repair = await tx.repair.findUnique({ where: { id } });

      if (part.status === "ISSUED") {
        // Document reverse stock movement and mark RETURNED instead of deleting issued history
        if (part.productId) {
          const product = await tx.product.findUnique({ where: { id: part.productId } });
          if (product && assertTenantOwnership(product.tenantId, auth.tenantId)) {
            const beforeQty = product.quantity;
            const afterQty = beforeQty + part.quantity;
            await tx.product.update({ where: { id: part.productId }, data: { quantity: afterQty } });
            await tx.stockMovement.create({
              data: {
                productId: part.productId,
                type: "REFUND",
                quantity: part.quantity,
                beforeQty,
                afterQty,
                reference: repair?.ticketNumber ?? id,
                reason: `إرجاع قطعة من الإصلاح ${repair?.ticketNumber ?? id}`,
                userId: auth.userId,
              },
            });
          }
        }
        await tx.repairPart.update({
          where: { id: partId },
          data: { status: "RETURNED", returnedAt: new Date() },
        });
      } else {
        await tx.repairPart.delete({ where: { id: partId } });
      }
      await syncRepairCostFromParts(tx, id);
    });

    return ok({ deleted: true });
  } catch (e) {
    if (e instanceof Error && e.message === "PART_NOT_FOUND") return fail("قطعة الغيار غير موجودة", 404);
    return fail("فشل إزالة قطعة الغيار", 500);
  }
}
