import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

const interactionSchema = z.object({
  channel: z.enum(["PHONE", "WHATSAPP", "VISIT", "EMAIL", "NOTE"]).default("PHONE"),
  direction: z.enum(["OUTBOUND", "INBOUND"]).default("OUTBOUND"),
  summary: z.string().min(2, "يرجى إدخال ملخص التواصل").max(1000),
  nextFollowUpAt: z.string().optional().nullable(),
});

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("customers.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const customer = await prisma.customer.findUnique({ where: { id } });
  if (!customer || !assertTenantOwnership(customer.tenantId, auth.tenantId)) {
    return fail("Customer not found", 404);
  }

  const interactions = await prisma.customerInteraction.findMany({
    where: { customerId: id, tenantId: auth.tenantId },
    include: { createdBy: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return ok({ data: interactions });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("customers.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer || !assertTenantOwnership(customer.tenantId, auth.tenantId)) {
      return fail("Customer not found", 404);
    }

    const body = await req.json();
    const parsed = interactionSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات التواصل غير صالحة", 422);
    }

    const { channel, direction, summary, nextFollowUpAt } = parsed.data;
    const interaction = await prisma.customerInteraction.create({
      data: {
        tenantId: auth.tenantId,
        customerId: id,
        channel,
        direction,
        summary: summary.trim(),
        nextFollowUpAt: nextFollowUpAt ? new Date(nextFollowUpAt) : null,
        createdById: auth.userId,
      },
      include: { createdBy: { select: { name: true } } },
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "customer.interaction_logged",
      entity: "customer",
      entityId: id,
      afterValue: { channel, direction, summary: summary.trim().slice(0, 120) },
    });

    return ok({ interaction }, 201);
  } catch (e) {
    console.error("customer interaction error", e);
    return fail("فشل تسجيل سجل التواصل", 500);
  }
}
