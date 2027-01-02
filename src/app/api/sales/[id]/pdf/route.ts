import { NextRequest, NextResponse } from "next/server";
import { fail, isAuthResponse, requirePermissionApi } from "@/lib/api-helpers";
import { buildSaleInvoiceHtml } from "@/lib/invoice-html";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

// GET /api/sales/[id]/pdf — Branded print/PDF-ready HTML invoice document
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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

  const [tenant, settings] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: auth.tenantId } }),
    prisma.setting.findMany(),
  ]);
  const settingsMap = Object.fromEntries(settings.map((s) => [s.key, s.value]));

  const langParam = req.nextUrl.searchParams.get("lang");
  const lang: "ar" | "fr" | "en" =
    langParam === "fr" || langParam === "en" ? langParam : (tenant?.defaultLanguage === "fr" ? "fr" : "ar");
  const autoPrint = req.nextUrl.searchParams.get("print") === "1";

  const html = buildSaleInvoiceHtml({
    sale,
    shop: {
      name: tenant?.name || settingsMap.shop_name || "PhoneShop Pro",
      phone: tenant?.phone || settingsMap.shop_phone,
      address: tenant?.address || settingsMap.shop_address,
      city: tenant?.city,
      taxId: tenant?.taxId || settingsMap.tax_id,
      primaryColor: tenant?.primaryColor,
      currency: tenant?.currency || "DZD",
      footer: settingsMap.receipt_footer,
    },
    lang,
    autoPrint,
  });

  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Disposition": `inline; filename="${sale.invoiceNumber}.html"`,
    },
  });
}
