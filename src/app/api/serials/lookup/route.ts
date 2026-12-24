import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("inventory.view");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const imei = (searchParams.get("imei") ?? "").trim();
  if (!imei) return fail("imei query parameter required", 422);

  const [rawSerial, repairs, tradeIns] = await Promise.all([
    prisma.serializedItem.findUnique({
      where: { imei },
      include: {
        product: { select: { id: true, tenantId: true, sku: true, name: true, brand: true, sellPrice: true, quantity: true } },
        sale: {
          include: { customer: { select: { id: true, name: true, phone: true } } },
        },
        purchaseOrder: { select: { poNumber: true, supplier: true, createdAt: true } },
      },
    }),
    prisma.repair.findMany({
      where: { tenantId: auth.tenantId, serial: { contains: imei } },
      include: { customer: { select: { id: true, name: true, phone: true } } },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.tradeIn.findMany({
      where: { tenantId: auth.tenantId, imei: { contains: imei } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
  ]);

  const serial =
    rawSerial && assertTenantOwnership(rawSerial.product?.tenantId, auth.tenantId)
      ? rawSerial
      : null;

  if (!serial && repairs.length === 0 && tradeIns.length === 0) {
    return fail("IMEI / serial not found", 404);
  }

  return ok({ serial, repairs, tradeIns });
}
