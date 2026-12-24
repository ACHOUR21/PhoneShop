import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { getShopSettings } from "@/lib/settings";
import { generateTicketNumber } from "@/lib/utils";
import { purchaseOrderSchema } from "@/lib/validators";

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("purchasing.view");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status") ?? "";
  const search = searchParams.get("search") ?? "";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit")) || 20));

  const where: Record<string, unknown> = { tenantId: auth.tenantId };
  if (status) where.status = status;
  if (search) {
    where.OR = [
      { poNumber: { contains: search } },
      { supplier: { contains: search } },
    ];
  }

  const [total, orders, shop] = await Promise.all([
    prisma.purchaseOrder.count({ where }),
    prisma.purchaseOrder.findMany({
      where,
      include: {
        items: true,
        supplierRef: { select: { id: true, name: true, phone: true, email: true, address: true, city: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    getShopSettings(),
  ]);

  return ok({ data: orders, shop, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("purchasing.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = purchaseOrderSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input", 422);

    const { supplierId, supplier, status, expectedDate, notes, items } = parsed.data;
    const subtotal = items.reduce((s, i) => s + i.quantity * i.unitCost, 0);

    const order = await prisma.purchaseOrder.create({
      data: {
        tenantId: auth.tenantId,
        poNumber: generateTicketNumber("PO"),
        supplierId: supplierId || null,
        supplier,
        status,
        expectedDate: expectedDate ? new Date(expectedDate) : null,
        subtotal,
        notes: notes || null,
        items: {
          create: items.map((i) => ({
            productId: i.productId || null,
            name: i.name,
            quantity: i.quantity,
            unitCost: i.unitCost,
            total: i.quantity * i.unitCost,
            received: 0,
          })),
        },
      },
      include: { items: true },
    });
    return ok({ order }, 201);
  } catch (e) {
    console.error("create PO error", e);
    return fail("Failed to create purchase order", 500);
  }
}
