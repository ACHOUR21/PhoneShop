import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";
import { generateTicketNumber } from "@/lib/utils";
import { calculateSaleTotals } from "@/lib/validators";

const quoteItemSchema = z.object({
  productId: z.string().optional().nullable(),
  name: z.string().min(1).max(160),
  quantity: z.coerce.number().int().min(1),
  unitPrice: z.coerce.number().min(0),
});

const salesQuoteSchema = z.object({
  customerId: z.string().optional().nullable(),
  branch: z.string().max(60).optional(),
  saleType: z.enum(["RETAIL", "WHOLESALE"]).default("RETAIL"),
  items: z.array(quoteItemSchema).min(1, "يرجى إضافة منتج واحد على الأقل لعرض السعر"),
  discount: z.coerce.number().min(0).default(0),
  tax: z.coerce.number().min(0).default(0),
  validDays: z.coerce.number().int().min(1).max(365).default(15),
  notes: z.string().max(1000).optional().nullable(),
});

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("sales.view");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status") ?? "";
  const search = searchParams.get("search") ?? "";

  const where: Record<string, unknown> = { tenantId: auth.tenantId };
  if (status) where.status = status;
  if (search) {
    where.OR = [
      { quoteNumber: { contains: search } },
      { notes: { contains: search } },
    ];
  }

  const quotes = await prisma.salesQuote.findMany({
    where,
    include: {
      customer: { select: { id: true, name: true, phone: true } },
      createdBy: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  const mapped = quotes.map((q: Record<string, unknown>) => {
    let items: unknown[] = [];
    try {
      items = JSON.parse(String(q.itemsJson ?? "[]"));
    } catch {
      items = [];
    }
    return { ...q, items };
  });

  return ok({ data: mapped });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("sales.create");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = salesQuoteSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات عرض السعر غير صالحة", 422);
    }

    const { customerId, branch, saleType, items, discount, tax, validDays, notes } = parsed.data;

    if (customerId) {
      const customer = await prisma.customer.findUnique({ where: { id: customerId } });
      if (!customer || !assertTenantOwnership(customer.tenantId, auth.tenantId)) {
        return fail("العميل غير موجود", 404);
      }
    }

    // Validate products belong to this tenant WITHOUT deducting inventory
    for (const item of items) {
      if (item.productId) {
        const product = await prisma.product.findUnique({ where: { id: item.productId } });
        if (!product || !assertTenantOwnership(product.tenantId, auth.tenantId)) {
          return fail(`المنتج غير موجود: ${item.name}`, 404);
        }
      }
    }

    const normalizedItems = items.map((i) => ({
      productId: i.productId || null,
      name: i.name.trim(),
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      total: Math.round(i.quantity * i.unitPrice * 100) / 100,
    }));

    const { subtotal, total } = calculateSaleTotals(normalizedItems, discount, tax);
    const quoteNumber = generateTicketNumber("QUO");
    const validUntil = new Date(Date.now() + validDays * 86_400_000);

    const quote = await prisma.salesQuote.create({
      data: {
        tenantId: auth.tenantId,
        quoteNumber,
        customerId: customerId || null,
        branch: branch?.trim() || "Main",
        saleType,
        itemsJson: JSON.stringify(normalizedItems),
        subtotal,
        discount,
        tax,
        total,
        validUntil,
        status: "DRAFT",
        notes: notes?.trim() || null,
        createdById: auth.userId,
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        createdBy: { select: { name: true } },
      },
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "sales.quote_created",
      entity: "sales_quote",
      entityId: quote.id,
      afterValue: { quoteNumber, total, itemsCount: normalizedItems.length },
    });

    return ok({ ...quote, items: normalizedItems }, 201);
  } catch (e) {
    console.error("create sales quote error", e);
    return fail("فشل إنشاء عرض السعر", 500);
  }
}
