import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { PAYMENT_METHODS } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { generateTicketNumber } from "@/lib/utils";

const tradeInSchema = z.object({
  sellerName: z.string().min(2).max(150),
  sellerPhone: z.string().min(6).max(30),
  sellerIdNumber: z.string().min(4, "National ID / CNI is required").max(60),
  brand: z.string().min(1).max(100),
  model: z.string().min(1).max(100),
  storage: z.string().max(50).optional(),
  color: z.string().max(50).optional(),
  imei: z.string().min(4).max(64),
  batteryHealth: z.coerce.number().int().min(0).max(100).optional().nullable(),
  conditionNotes: z.string().max(1000).optional(),
  buyPrice: z.coerce.number().min(0),
  resalePrice: z.coerce.number().min(0),
  paymentMethod: z.enum(PAYMENT_METHODS as unknown as [string, ...string[]]).default("cash"),
  notes: z.string().max(1000).optional(),
  addToInventory: z.boolean().default(true),
});

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("inventory.view");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const search = searchParams.get("search") ?? "";
  const status = searchParams.get("status") ?? "";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit")) || 20));

  const where: Record<string, unknown> = { tenantId: auth.tenantId };
  if (status) where.status = status;
  if (search) {
    where.OR = [
      { referenceNumber: { contains: search } },
      { sellerName: { contains: search } },
      { sellerPhone: { contains: search } },
      { sellerIdNumber: { contains: search } },
      { brand: { contains: search } },
      { model: { contains: search } },
      { imei: { contains: search } },
    ];
  }

  const [total, items] = await Promise.all([
    prisma.tradeIn.count({ where }),
    prisma.tradeIn.findMany({
      where,
      include: { createdBy: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return ok({ data: items, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = tradeInSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input", 422);

    const data = parsed.data;
    const cleanImei = data.imei.trim();

    const existingTrade = await prisma.tradeIn.findUnique({ where: { imei: cleanImei } });
    if (existingTrade) return fail("A trade-in with this IMEI already exists", 409);

    const referenceNumber = generateTicketNumber("TI");

    const tradeIn = await prisma.$transaction(async (tx) => {
      let productId: string | null = null;

      if (data.addToInventory) {
        const sku = `USED-${cleanImei.slice(-6).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;
        const productName = `${data.brand} ${data.model}${data.storage ? ` ${data.storage}` : ""} (Used)`;
        const product = await tx.product.create({
          data: {
            tenantId: auth.tenantId,
            sku,
            name: productName,
            category: "phones",
            brand: data.brand,
            description: `Trade-in ${referenceNumber} | IMEI: ${cleanImei}${data.batteryHealth ? ` | Battery: ${data.batteryHealth}%` : ""}`,
            costPrice: data.buyPrice,
            sellPrice: data.resalePrice,
            quantity: 1,
            minQuantity: 0,
          },
        });
        productId = product.id;

        await tx.stockMovement.create({
          data: {
            productId: product.id,
            type: "INITIAL",
            quantity: 1,
            beforeQty: 0,
            afterQty: 1,
            reference: referenceNumber,
            reason: `Used phone buyback (${data.sellerName})`,
            userId: auth.userId,
          },
        });

        const existingSerial = await tx.serializedItem.findUnique({ where: { imei: cleanImei } });
        if (!existingSerial) {
          await tx.serializedItem.create({
            data: {
              productId: product.id,
              imei: cleanImei,
              status: "IN_STOCK",
              notes: `Buyback ${referenceNumber} — CNI: ${data.sellerIdNumber}`,
            },
          });
        }
      }

      return tx.tradeIn.create({
        data: {
          tenantId: auth.tenantId,
          referenceNumber,
          sellerName: data.sellerName,
          sellerPhone: data.sellerPhone,
          sellerIdNumber: data.sellerIdNumber,
          brand: data.brand,
          model: data.model,
          storage: data.storage || null,
          color: data.color || null,
          imei: cleanImei,
          batteryHealth: data.batteryHealth ?? null,
          conditionNotes: data.conditionNotes || null,
          buyPrice: data.buyPrice,
          resalePrice: data.resalePrice,
          paymentMethod: data.paymentMethod,
          status: "IN_STOCK",
          productId,
          createdById: auth.userId,
          notes: data.notes || null,
        },
      });
    });

    await logAudit({
      userId: auth.userId,
      action: "trade_in.created",
      entity: "tradeIn",
      entityId: tradeIn.id,
      details: { referenceNumber, imei: cleanImei, buyPrice: data.buyPrice },
    });

    return ok({ tradeIn }, 201);
  } catch (e) {
    console.error("create trade-in error", e);
    return fail("Failed to record trade-in", 500);
  }
}
