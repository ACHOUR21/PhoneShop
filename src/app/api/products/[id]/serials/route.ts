import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";
import { serializedItemSchema } from "@/lib/validators";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("inventory.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const product = await prisma.product.findUnique({ where: { id } });
  if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) {
    return fail("Product not found", 404);
  }
  const serials = await prisma.serializedItem.findMany({
    where: { productId: id },
    include: { sale: { select: { invoiceNumber: true, createdAt: true } } },
    orderBy: { createdAt: "desc" },
  });
  return ok({ serials });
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
    const parsed = serializedItemSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid IMEI", 422);

    const existing = await prisma.serializedItem.findUnique({ where: { imei: parsed.data.imei.trim() } });
    if (existing) return fail("IMEI / serial number already exists", 409);

    const item = await prisma.serializedItem.create({
      data: {
        productId: id,
        imei: parsed.data.imei.trim(),
        status: "IN_STOCK",
        notes: parsed.data.notes || null,
      },
    });
    return ok({ item }, 201);
  } catch (e) {
    console.error("add serial error", e);
    return fail("Failed to add IMEI/serial", 500);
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
  const serialId = searchParams.get("serialId");
  if (!serialId) return fail("serialId required", 422);

  const existing = await prisma.serializedItem.findFirst({ where: { id: serialId, productId: id } });
  if (!existing) return fail("Serial item not found", 404);
  if (existing.status === "SOLD") return fail("Cannot delete a sold IMEI", 400);

  await prisma.serializedItem.delete({ where: { id: serialId } });
  return ok({ deleted: true });
}
