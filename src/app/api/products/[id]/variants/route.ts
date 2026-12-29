import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

const variantSchema = z.object({
  sku: z.string().min(2).max(60),
  color: z.string().max(40).optional(),
  size: z.string().max(40).optional(),
  priceDelta: z.coerce.number().default(0),
  quantity: z.coerce.number().int().min(0).default(0),
});

async function syncProductQuantityFromVariants(tx: typeof prisma, productId: string) {
  const variants = await tx.productVariant.findMany({ where: { productId } });
  const totalQty = variants.reduce((s, v) => s + (Number(v.quantity) || 0), 0);
  await tx.product.update({
    where: { id: productId },
    data: { quantity: totalQty, trackVariants: true },
  });
  return totalQty;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const product = await prisma.product.findUnique({ where: { id } });
  if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) {
    return fail("Product not found", 404);
  }

  const variants = await prisma.productVariant.findMany({
    where: { productId: id },
    orderBy: [{ color: "asc" }, { size: "asc" }],
  });
  return ok({ data: variants });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) {
      return fail("Product not found", 404);
    }

    const body = await req.json();
    const parsed = variantSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات الصنف الفرعي غير صالحة", 422);
    }

    const result = await prisma.$transaction(async (tx) => {
      const variant = await tx.productVariant.create({
        data: {
          tenantId: auth.tenantId,
          productId: id,
          sku: parsed.data.sku.trim(),
          color: parsed.data.color?.trim() || null,
          size: parsed.data.size?.trim() || null,
          priceDelta: parsed.data.priceDelta,
          quantity: parsed.data.quantity,
        },
      });
      const totalQty = await syncProductQuantityFromVariants(tx, id);
      if (parsed.data.quantity > 0) {
        await tx.stockMovement.create({
          data: {
            productId: id,
            type: "ADJUSTMENT",
            quantity: parsed.data.quantity,
            beforeQty: totalQty - parsed.data.quantity,
            afterQty: totalQty,
            reference: variant.sku,
            reason: `Variant added (${variant.color ?? ""}/${variant.size ?? ""})`,
            userId: auth.userId,
          },
        });
      }
      return { variant, totalQty };
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "product.variant_created",
      entity: "product",
      entityId: id,
      afterValue: { sku: result.variant.sku, color: result.variant.color, size: result.variant.size, quantity: result.variant.quantity },
    });

    return ok(result, 201);
  } catch (e) {
    console.error("create variant error", e);
    return fail("فشل إضافة اللون/المقاس", 500);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const product = await prisma.product.findUnique({ where: { id } });
  if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) {
    return fail("Product not found", 404);
  }

  const { searchParams } = new URL(req.url);
  const variantId = searchParams.get("variantId");
  if (!variantId) return fail("variantId required", 422);

  await prisma.$transaction(async (tx) => {
    await tx.productVariant.delete({ where: { id: variantId } });
    await syncProductQuantityFromVariants(tx, id);
  });

  return ok({ deleted: true });
}
