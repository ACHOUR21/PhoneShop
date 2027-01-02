import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireAuth, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { toInternalPlanCode, type BillingCycle, type PlanCode } from "@/lib/saas-plans";
import { getEffectivePlanPrice, listEffectivePlans } from "@/lib/saas-plans-server";
import { getTenantOverview } from "@/lib/tenant";
import { generateTicketNumber } from "@/lib/utils";

export async function GET() {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  const overview = await getTenantOverview(auth.tenantId);
  if (!overview) return fail("Tenant not found", 404);

  const [invoices, branches, plans] = await Promise.all([
    prisma.subscriptionInvoice.findMany({
      where: { tenantId: auth.tenantId },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    prisma.branch.findMany({
      where: { tenantId: auth.tenantId },
      orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    }),
    listEffectivePlans(),
  ]);

  return ok({
    ...overview,
    plans,
    invoices,
    branches,
    paymentGateways: {
      chargilyEnabled: Boolean(process.env.CHARGILY_API_KEY),
      stripeEnabled: Boolean(process.env.STRIPE_SECRET_KEY),
      ccpAccount: process.env.SAAS_CCP_ACCOUNT ?? "Configure SAAS_CCP_ACCOUNT in .env",
      baridimobRip: process.env.SAAS_BARIDIMOB_RIP ?? "Configure SAAS_BARIDIMOB_RIP in .env",
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("settings.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const rawPlan = String(body?.planCode ?? "").toUpperCase();
    if (!["STARTER", "PRO", "BUSINESS", "FREE", "SILVER", "GOLD"].includes(rawPlan)) {
      return fail("خطة الاشتراك غير صالحة", 422);
    }
    const planCode: PlanCode = toInternalPlanCode(rawPlan);

    const billingCycle: BillingCycle = String(body?.billingCycle ?? "MONTHLY").toUpperCase() === "YEARLY" ? "YEARLY" : "MONTHLY";
    const paymentMethod = ["chargily", "baridimob", "ccp", "stripe", "manual"].includes(String(body?.paymentMethod))
      ? String(body.paymentMethod)
      : "baridimob";
    const proofReference = body?.proofReference ? String(body.proofReference).trim().slice(0, 120) : null;
    const proofNote = body?.proofNote ? String(body.proofNote).trim().slice(0, 300) : null;

    if ((paymentMethod === "baridimob" || paymentMethod === "ccp") && !proofReference) {
      return fail("يرجى إدخال رقم وصل التحويل (BaridiMob / CCP)", 422);
    }

    const amount = await getEffectivePlanPrice(planCode, billingCycle);
    const invoiceNumber = generateTicketNumber("SUB");
    const now = new Date();
    const periodDays = billingCycle === "YEARLY" ? 365 : 30;
    const periodEnd = new Date(now.getTime() + periodDays * 24 * 3600 * 1000);

    // Downgrade to free STARTER takes effect immediately if requested
    if (planCode === "STARTER" && amount === 0) {
      const updated = await prisma.tenant.update({
        where: { id: auth.tenantId },
        data: { planCode: "STARTER", subscriptionStatus: "ACTIVE" },
      });
      await logAudit({
        userId: auth.userId,
        action: "billing.plan_changed",
        entity: "tenant",
        entityId: auth.tenantId,
        details: { planCode: "STARTER" },
      });
      return ok({ tenant: updated, immediate: true });
    }

    const invoice = await prisma.subscriptionInvoice.create({
      data: {
        tenantId: auth.tenantId,
        invoiceNumber,
        planCode,
        billingCycle,
        amount,
        currency: "DZD",
        paymentMethod,
        status: "PENDING",
        proofReference,
        proofNote,
        periodStart: now,
        periodEnd,
      },
    });

    // Optional live Chargily Pay v2 Checkout when API key is configured
    let checkoutUrl: string | null = null;
    if (paymentMethod === "chargily" && process.env.CHARGILY_API_KEY) {
      const baseUrl =
        process.env.CHARGILY_MODE === "live"
          ? "https://pay.chargily.net/api/v2/checkouts"
          : "https://pay.chargily.net/test/api/v2/checkouts";
      const appUrl = process.env.NEXTAUTH_URL || req.nextUrl.origin || "http://localhost:3000";
      try {
        const resp = await fetch(baseUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.CHARGILY_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            amount,
            currency: "dzd",
            success_url: `${appUrl}/billing?payment=success&invoice=${invoiceNumber}`,
            failure_url: `${appUrl}/billing?payment=failed&invoice=${invoiceNumber}`,
            webhook_endpoint: `${appUrl}/api/billing/webhook/chargily`,
            metadata: { invoiceId: invoice.id, invoiceNumber, tenantId: auth.tenantId, planCode, billingCycle },
          }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { id?: string; checkout_url?: string };
          checkoutUrl = data.checkout_url ?? null;
          if (data.id) {
            await prisma.subscriptionInvoice.update({
              where: { id: invoice.id },
              data: { proofReference: data.id },
            });
          }
        }
      } catch (err) {
        console.error("Chargily checkout init error", err);
      }
    }

    await logAudit({
      userId: auth.userId,
      action: "billing.invoice_created",
      entity: "subscriptionInvoice",
      entityId: invoice.id,
      details: { invoiceNumber, planCode, billingCycle, amount, paymentMethod, proofReference },
    });

    return ok({ invoice, checkoutUrl }, 201);
  } catch (e) {
    console.error("billing create error", e);
    return fail("Failed to create subscription invoice", 500);
  }
}
