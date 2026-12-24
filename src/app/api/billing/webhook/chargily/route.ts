import { createHmac, timingSafeEqual } from "crypto";
import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

// Verified Chargily Pay v2 webhook handler (CIB / Edahabia)
export async function POST(req: NextRequest) {
  const secret = process.env.CHARGILY_SECRET_KEY || process.env.CHARGILY_API_KEY;
  if (!secret) {
    return fail("Chargily webhook secret is not configured", 503);
  }

  const rawBody = await req.text();
  const signature = req.headers.get("signature") ?? "";
  if (!signature) return fail("Missing signature", 401);

  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return fail("Invalid signature", 401);
  }

  try {
    const event = JSON.parse(rawBody) as {
      type?: string;
      data?: { id?: string; metadata?: { invoiceId?: string; invoiceNumber?: string } };
    };

    if (event.type !== "checkout.paid") {
      return ok({ ignored: true, type: event.type });
    }

    const invoiceId = event.data?.metadata?.invoiceId;
    const invoiceNumber = event.data?.metadata?.invoiceNumber;
    const invoice = invoiceId
      ? await prisma.subscriptionInvoice.findUnique({ where: { id: invoiceId } })
      : invoiceNumber
        ? await prisma.subscriptionInvoice.findUnique({ where: { invoiceNumber } })
        : null;

    if (!invoice) return fail("Invoice not found", 404);
    if (invoice.status === "PAID") return ok({ alreadyPaid: true });

    const now = new Date();
    const days = invoice.billingCycle === "YEARLY" ? 365 : 30;
    const periodEnd = new Date(now.getTime() + days * 24 * 3600 * 1000);

    await prisma.$transaction(async (tx) => {
      await tx.subscriptionInvoice.update({
        where: { id: invoice.id },
        data: { status: "PAID", paidAt: now, periodStart: now, periodEnd },
      });
      await tx.tenant.update({
        where: { id: invoice.tenantId },
        data: {
          planCode: invoice.planCode,
          subscriptionStatus: "ACTIVE",
          currentPeriodEnd: periodEnd,
          active: true,
        },
      });
    });

    await logAudit({
      action: "billing.chargily_paid",
      entity: "subscriptionInvoice",
      entityId: invoice.id,
      details: { tenantId: invoice.tenantId, planCode: invoice.planCode, amount: invoice.amount },
    });

    return ok({ activated: true });
  } catch (e) {
    console.error("chargily webhook error", e);
    return fail("Webhook processing failed", 500);
  }
}
