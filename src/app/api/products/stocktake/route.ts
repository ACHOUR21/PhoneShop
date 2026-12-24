import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";
import { generateTicketNumber } from "@/lib/utils";

const stocktakeSchema = z.object({
  reason: z.string().max(300).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        countedQty: z.coerce.number().int().min(0),
      })
    )
    .min(1, "At least one product count is required")
    .max(500),
});

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = stocktakeSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Invalid stocktake payload", 422);
    }

    const reference = generateTicketNumber("ST");
    const reason = parsed.data.reason?.trim() || `Physical stocktake (${reference})`;

    const result = await prisma.$transaction(async (tx) => {
      const adjustments: {
        productId: string;
        sku: string;
        name: string;
        beforeQty: number;
        afterQty: number;
        delta: number;
        valueDelta: number;
      }[] = [];
      let netUnitsDelta = 0;
      let netValueDelta = 0;

      // Deduplicate by productId (last count wins)
      const byId = new Map<string, number>();
      for (const item of parsed.data.items) {
        byId.set(item.productId, item.countedQty);
      }

      for (const [productId, countedQty] of byId.entries()) {
        const product = await tx.product.findUnique({ where: { id: productId } });
        if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) continue;

        const beforeQty = Number(product.quantity) || 0;
        if (countedQty === beforeQty) continue;

        const delta = countedQty - beforeQty;
        const valueDelta = delta * (Number(product.costPrice) || 0);

        await tx.product.update({
          where: { id: productId },
          data: { quantity: countedQty },
        });
        await tx.stockMovement.create({
          data: {
            productId,
            type: "ADJUSTMENT",
            quantity: delta,
            beforeQty,
            afterQty: countedQty,
            reference,
            reason,
            userId: auth.userId,
          },
        });

        netUnitsDelta += delta;
        netValueDelta += valueDelta;
        adjustments.push({
          productId,
          sku: product.sku,
          name: product.name,
          beforeQty,
          afterQty: countedQty,
          delta,
          valueDelta,
        });
      }

      return { reference, adjustedCount: adjustments.length, netUnitsDelta, netValueDelta, adjustments };
    });

    if (result.adjustedCount > 0) {
      await logAudit({
        userId: auth.userId,
        action: "inventory.stocktake",
        entity: "product",
        details: {
          reference: result.reference,
          adjustedCount: result.adjustedCount,
          netUnitsDelta: result.netUnitsDelta,
          netValueDelta: result.netValueDelta,
        },
      });
    }

    return ok(result);
  } catch (e) {
    console.error("stocktake error", e);
    return fail("Failed to apply stocktake", 500);
  }
}
