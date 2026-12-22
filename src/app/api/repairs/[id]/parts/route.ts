import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { broadcast } from "@/lib/sse";
import { repairPartSchema } from "@/lib/validators";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const repair = await prisma.repair.findUnique({ where: { id } });
    if (!repair) return fail("Repair not found", 404);

    const body = await req.json();
    const parsed = repairPartSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input", 422);

    const { productId, name, quantity, unitCost, unitPrice } = parsed.data;
    let lowStockProduct: { id: string; name: string; quantity: number; minQuantity: number } | null = null;

    const part = await prisma.$transaction(async (tx) => {
      let resolvedName = name;
      let resolvedCost = unitCost;
      let resolvedPrice = unitPrice;

      if (productId) {
        const product = await tx.product.findUnique({ where: { id: productId } });
        if (!product) throw new Error("PRODUCT_NOT_FOUND");
        if (product.quantity < quantity) throw new Error(`INSUFFICIENT_STOCK:${product.quantity}`);

        resolvedName = name || product.name;
        resolvedCost = unitCost || product.costPrice;
        resolvedPrice = unitPrice || product.sellPrice;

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
            reason: `Used in repair ${repair.ticketNumber}`,
            userId: auth.userId,
          },
        });

        if (afterQty <= product.minQuantity) {
          lowStockProduct = { id: product.id, name: product.name, quantity: afterQty, minQuantity: product.minQuantity };
        }
      }

      const created = await tx.repairPart.create({
        data: {
          repairId: id,
          productId: productId || null,
          name: resolvedName,
          quantity,
          unitCost: resolvedCost,
          unitPrice: resolvedPrice,
          total: quantity * resolvedPrice,
        },
      });

      // Auto-add part total to finalCost if finalCost is being tracked
      const parts = await tx.repairPart.findMany({ where: { repairId: id } });
      const partsTotal = parts.reduce((sum, p) => sum + Number(p.total), 0);
      if (Number(repair.finalCost) < partsTotal) {
        await tx.repair.update({ where: { id }, data: { finalCost: partsTotal } });
      }

      return created;
    });

    if (lowStockProduct) {
      const lp = lowStockProduct as { id: string; name: string; quantity: number; minQuantity: number };
      await prisma.notification.create({
        data: {
          title: `Low stock: ${lp.name}`,
          message: `Only ${lp.quantity} left (min ${lp.minQuantity})`,
          type: "stock",
          link: "/inventory",
        },
      });
      broadcast({
        type: "stock.low",
        title: `Low stock: ${lp.name}`,
        message: `Only ${lp.quantity} left`,
        link: "/inventory",
        data: { kind: "stock", id: lp.id },
      });
    }

    return ok({ part }, 201);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "PRODUCT_NOT_FOUND") return fail("Product not found", 404);
    if (msg.startsWith("INSUFFICIENT_STOCK:")) {
      return fail(`Insufficient stock (have ${msg.split(":")[1]})`, 422);
    }
    console.error("add repair part error", e);
    return fail("Failed to add spare part", 500);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const partId = searchParams.get("partId");
  if (!partId) return fail("partId required", 422);

  try {
    await prisma.$transaction(async (tx) => {
      const part = await tx.repairPart.findFirst({ where: { id: partId, repairId: id } });
      if (!part) throw new Error("PART_NOT_FOUND");
      const repair = await tx.repair.findUnique({ where: { id } });

      if (part.productId) {
        const product = await tx.product.findUnique({ where: { id: part.productId } });
        if (product) {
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
              reason: `Removed from repair ${repair?.ticketNumber ?? id}`,
              userId: auth.userId,
            },
          });
        }
      }
      await tx.repairPart.delete({ where: { id: partId } });
    });

    return ok({ deleted: true });
  } catch (e) {
    if (e instanceof Error && e.message === "PART_NOT_FOUND") return fail("Part not found", 404);
    return fail("Failed to remove spare part", 500);
  }
}
