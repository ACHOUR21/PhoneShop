import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { extractRequestIp, logAudit } from "@/lib/audit";
import { buildSaleInvoiceHtml } from "@/lib/invoice-html";
import { isMailerConfigured, sendEmail } from "@/lib/mailer";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

// POST /api/sales/[id]/send-email — Honest optional invoice email dispatch.
// Returns HTTP 422 { configured: false } when no email provider is configured; never fakes success.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("sales.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const sale = await prisma.sale.findUnique({
    where: { id },
    include: {
      customer: { select: { name: true, phone: true, email: true } },
      items: true,
      serializedItems: true,
    },
  });
  if (!sale || !assertTenantOwnership(sale.tenantId, auth.tenantId)) {
    return fail("الفاتورة غير موجودة", 404);
  }

  const body = await req.json().catch(() => ({}));
  const to = String(body?.to ?? sale.customer?.email ?? "").trim();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return fail("يرجى إدخال بريد إلكتروني صالح للعميل", 422);
  }

  if (!isMailerConfigured()) {
    return Response.json(
      {
        error: "لم يتم ضبط إعدادات البريد الإلكتروني (RESEND_API_KEY أو SMTP_WEBHOOK_URL) في إعدادات الخادم بعد.",
        configured: false,
      },
      { status: 422 },
    );
  }

  const [tenant, settings] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: auth.tenantId } }),
    prisma.setting.findMany(),
  ]);
  const settingsMap = Object.fromEntries(settings.map((s) => [s.key, s.value]));
  const shopName = tenant?.name || settingsMap.shop_name || "PhoneShop Pro";
  const lang: "ar" | "fr" | "en" = body?.lang === "fr" || body?.lang === "en" ? body.lang : "ar";

  const html = buildSaleInvoiceHtml({
    sale,
    shop: {
      name: shopName,
      phone: tenant?.phone || settingsMap.shop_phone,
      address: tenant?.address || settingsMap.shop_address,
      city: tenant?.city,
      taxId: tenant?.taxId || settingsMap.tax_id,
      primaryColor: tenant?.primaryColor,
      currency: tenant?.currency || "DZD",
      footer: settingsMap.receipt_footer,
    },
    lang,
    autoPrint: false,
  });

  const dispatch = await sendEmail({
    to,
    subject: `${shopName} — فاتورة ${sale.invoiceNumber}`,
    html,
    replyTo: tenant?.email || undefined,
  });

  if (!dispatch.ok) {
    return Response.json(
      {
        error: dispatch.error || "تعذر إرسال البريد الإلكتروني",
        configured: dispatch.configured,
      },
      { status: dispatch.configured ? 502 : 422 },
    );
  }

  await logAudit({
    userId: auth.userId,
    tenantId: auth.tenantId,
    branch: sale.branch ?? undefined,
    action: "sale.email_sent",
    entity: "sale",
    entityId: sale.id,
    details: { invoiceNumber: sale.invoiceNumber, to, provider: dispatch.provider, messageId: dispatch.messageId },
    ip: extractRequestIp(req),
  });

  return ok({ sent: true, to, provider: dispatch.provider, messageId: dispatch.messageId });
}
