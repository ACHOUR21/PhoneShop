import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { extractRequestIp, logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { supplierSchema } from "@/lib/validators";

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("purchasing.view");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const search = searchParams.get("search") ?? "";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit")) || 50));

  const where: Record<string, unknown> = { tenantId: auth.tenantId };
  if (search) {
    where.OR = [
      { name: { contains: search } },
      { phone: { contains: search } },
      { email: { contains: search } },
      { city: { contains: search } },
    ];
  }

  const [total, suppliers] = await Promise.all([
    prisma.supplier.count({ where }),
    prisma.supplier.findMany({
      where,
      include: { _count: { select: { purchaseOrders: true } } },
      orderBy: { name: "asc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return ok({ data: suppliers, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("purchasing.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = supplierSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input", 422);

    const customValuesJson =
      typeof body.customValuesJson === "string" && body.customValuesJson.trim()
        ? body.customValuesJson.trim()
        : null;

    const supplier = await prisma.supplier.create({
      data: {
        tenantId: auth.tenantId,
        name: parsed.data.name,
        phone: parsed.data.phone || null,
        email: parsed.data.email || null,
        address: parsed.data.address || null,
        city: parsed.data.city || null,
        rating: parsed.data.rating ?? 5,
        notes: parsed.data.notes || null,
        customValuesJson,
      },
    });
    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "supplier.created",
      entity: "supplier",
      entityId: supplier.id,
      afterValue: { name: supplier.name, rating: supplier.rating },
      ip: extractRequestIp(req),
    });
    return ok({ supplier }, 201);
  } catch (e) {
    console.error("create supplier error", e);
    return fail("Failed to create supplier", 500);
  }
}
