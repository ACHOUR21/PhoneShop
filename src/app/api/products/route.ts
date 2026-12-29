import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { productSchema } from "@/lib/validators";

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("inventory.view");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const search = searchParams.get("search") ?? "";
  const category = searchParams.get("category") ?? "";
  const lowStock = searchParams.get("lowStock") === "1";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit")) || 20));

  const where: Record<string, unknown> = { tenantId: auth.tenantId };
  if (category) where.category = category;
  if (search) {
    where.OR = [
      { name: { contains: search } },
      { sku: { contains: search } },
      { brand: { contains: search } },
      { category: { contains: search } },
    ];
  }

  const all = await prisma.product.findMany({
    where,
    include: {
      variants: true,
      batches: true,
    },
    orderBy: { updatedAt: "desc" },
  });
  const filtered = lowStock ? all.filter((p) => p.quantity <= p.minQuantity) : all;
  const total = filtered.length;
  const data = filtered.slice((page - 1) * limit, page * limit);
  const stockValue = filtered.reduce((s, p) => s + p.quantity * p.costPrice, 0);

  const now = Date.now();
  const soonMs = now + 30 * 86_400_000;
  let expiringBatchesCount = 0;
  for (const p of all) {
    for (const b of (p.batches ?? []) as { expiryDate?: Date | string | null; quantity: number }[]) {
      if (b.quantity > 0 && b.expiryDate && new Date(b.expiryDate).getTime() <= soonMs) {
        expiringBatchesCount += 1;
      }
    }
  }

  return ok({
    data,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    stockValue,
    expiringBatchesCount,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = productSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input", 422);

    const existing = await prisma.product.findUnique({ where: { sku: parsed.data.sku } });
    if (existing) return fail("A product with this SKU already exists", 409);

    const unit = typeof body.unit === "string" && body.unit.trim() ? body.unit.trim().slice(0, 20) : "piece";
    const wholesalePrice = Math.max(0, Number(body.wholesalePrice) || 0);
    const trackBatches = Boolean(body.trackBatches);
    const trackVariants = Boolean(body.trackVariants);
    const customValuesJson =
      body.customValues && typeof body.customValues === "object"
        ? JSON.stringify(body.customValues)
        : null;

    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          tenantId: auth.tenantId,
          sku: parsed.data.sku,
          name: parsed.data.name,
          category: parsed.data.category,
          brand: parsed.data.brand || null,
          description: parsed.data.description || null,
          unit,
          costPrice: parsed.data.costPrice,
          sellPrice: parsed.data.sellPrice,
          wholesalePrice,
          quantity: parsed.data.quantity,
          minQuantity: parsed.data.minQuantity,
          trackBatches,
          trackVariants,
          customValuesJson,
        },
      });
      if (parsed.data.quantity > 0) {
        await tx.stockMovement.create({
          data: {
            productId: created.id,
            type: "INITIAL",
            quantity: parsed.data.quantity,
            beforeQty: 0,
            afterQty: parsed.data.quantity,
            reason: "Initial stock",
            userId: auth.userId,
          },
        });
      }
      return created;
    });
    return ok({ product }, 201);
  } catch (e) {
    console.error("create product error", e);
    return fail("Failed to create product", 500);
  }
}
