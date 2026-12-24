import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { getShopSettings } from "@/lib/settings";

// Public endpoint — rate-limited, returns only non-sensitive repair info
export async function GET(req: NextRequest, { params }: { params: Promise<{ ticket: string }> }) {
  const ip = clientIpFromHeaders(req.headers);
  const rl = checkRateLimit(`tracking:${ip}`, 60, 60 * 1000);
  if (!rl.allowed) {
    return fail("Too many requests. Please slow down.", 429);
  }

  const { ticket } = await params;
  const repair = await prisma.repair.findUnique({
    where: { ticketNumber: decodeURIComponent(ticket).trim() },
    select: {
      ticketNumber: true,
      tenantId: true,
      deviceType: true,
      brand: true,
      model: true,
      diagnosis: true,
      status: true,
      priority: true,
      createdAt: true,
      dueDate: true,
      estimatedCost: true,
      finalCost: true,
      deposit: true,
      paidAmount: true,
      paymentStatus: true,
      warrantyDays: true,
      returnedAt: true,
      updatedAt: true,
      quoteStatus: true,
      quoteRespondedAt: true,
      history: { select: { id: true, toStatus: true, createdAt: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!repair) return fail("Not found", 404);
  const [settings, tenant] = await Promise.all([
    getShopSettings(),
    repair.tenantId ? prisma.tenant.findUnique({ where: { id: repair.tenantId } }) : null,
  ]);
  const isCustomTenant = tenant && tenant.id !== "default-tenant";
  return ok({
    repair,
    shop: {
      name: (isCustomTenant ? tenant.name : settings.shop_name) || "PhoneShop Pro",
      phone: (isCustomTenant ? tenant.phone : settings.shop_phone) || "",
      address: (isCustomTenant ? tenant.address : settings.shop_address) || "",
      slug: tenant?.slug ?? "main-shop",
    },
  });
}
