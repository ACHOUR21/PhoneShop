import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";

// Public Mini-Storefront catalog for a subscribed shop (/shop/[slug])
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const ip = clientIpFromHeaders(req.headers);
  const rl = checkRateLimit(`storefront:${ip}`, 60, 60 * 1000);
  if (!rl.allowed) return fail("Too many requests", 429);

  const { slug } = await params;
  const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
  const tenant = await prisma.tenant.findUnique({
    where: { slug: cleanSlug },
    select: {
      id: true,
      slug: true,
      name: true,
      phone: true,
      address: true,
      city: true,
      currency: true,
      logoUrl: true,
      active: true,
    },
  });
  if (!tenant || !tenant.active) return fail("Shop not found", 404);

  const [products, usedPhones] = await Promise.all([
    prisma.product.findMany({
      where: { tenantId: tenant.id, quantity: { gt: 0 } },
      select: {
        id: true,
        sku: true,
        name: true,
        category: true,
        brand: true,
        description: true,
        sellPrice: true,
        quantity: true,
        image: true,
      },
      orderBy: { updatedAt: "desc" },
      take: 60,
    }),
    prisma.tradeIn.findMany({
      where: { tenantId: tenant.id, status: "IN_STOCK" },
      select: {
        id: true,
        referenceNumber: true,
        brand: true,
        model: true,
        storage: true,
        color: true,
        batteryHealth: true,
        conditionNotes: true,
        resalePrice: true,
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  return ok({ shop: tenant, products, usedPhones });
}
