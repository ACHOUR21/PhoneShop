import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";

// Public white-label endpoint returning a subscribed shop's public branding for /tracking?shop=<slug>
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const ip = clientIpFromHeaders(req.headers);
  const rl = checkRateLimit(`tracking-shop:${ip}`, 60, 60 * 1000);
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
      logoUrl: true,
      active: true,
    },
  });
  if (!tenant || !tenant.active) return fail("Shop not found", 404);

  return ok({ shop: tenant });
}
