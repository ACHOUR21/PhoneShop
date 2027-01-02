import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { BUSINESS_TYPE_CODES, getBusinessVertical, type BusinessTypeCode } from "@/lib/business-verticals";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { slugifyTenantName, toInternalPlanCode } from "@/lib/saas-plans";
import { getEffectivePlanConfig } from "@/lib/saas-plans-server";

// Public self-serve SaaS onboarding: creates isolated Tenant + Branch + Warehouse + CashRegister + Owner atomically
export async function POST(req: NextRequest) {
  const ip = clientIpFromHeaders(req.headers);
  const rl = checkRateLimit(`onboarding:${ip}`, 5, 15 * 60 * 1000);
  if (!rl.allowed) {
    return fail("تم تجاوز عدد محاولات إنشاء المؤسسة. حاول مرة أخرى لاحقًا.", 429);
  }

  try {
    const body = await req.json();
    const shopName = String(body?.shopName ?? "").trim();
    const ownerName = String(body?.ownerName ?? "").trim();
    const email = String(body?.email ?? "").toLowerCase().trim();
    const password = String(body?.password ?? "");
    const phone = String(body?.phone ?? "").trim();
    const city = String(body?.city ?? "").trim();
    const address = String(body?.address ?? "").trim();
    const taxId = String(body?.taxId ?? "").trim();
    const rawBusinessType = String(body?.businessTypeCode ?? "phone_repair").trim();
    const businessTypeCode: BusinessTypeCode = (BUSINESS_TYPE_CODES as readonly string[]).includes(rawBusinessType)
      ? (rawBusinessType as BusinessTypeCode)
      : "phone_repair";
    const vertical = getBusinessVertical(businessTypeCode);
    const primaryColor = typeof body?.primaryColor === "string" && /^#[0-9a-fA-F]{6}$/.test(body.primaryColor)
      ? body.primaryColor
      : vertical.accentColor;
    const planCode = body?.planCode ? toInternalPlanCode(String(body.planCode)) : "PRO";

    if (shopName.length < 2) return fail("اسم المتجر أو المؤسسة مطلوب", 422);
    if (ownerName.length < 2) return fail("اسم صاحب المؤسسة مطلوب", 422);
    if (!email.includes("@")) return fail("البريد الإلكتروني غير صالح", 422);
    if (password.length < 6) return fail("كلمة المرور يجب أن تكون 6 أحرف على الأقل", 422);

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) return fail("البريد الإلكتروني مسجل مسبقًا", 409);

    let slug = slugifyTenantName(body?.slug ? String(body.slug) : shopName);
    const existingSlug = await prisma.tenant.findUnique({ where: { slug } });
    if (existingSlug) {
      slug = `${slug}-${Math.floor(100 + Math.random() * 900)}`;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const planCfg = await getEffectivePlanConfig(planCode);
    const trialEndsAt = new Date(Date.now() + planCfg.trialDays * 24 * 3600 * 1000);
    const branchName = city ? `${shopName} — ${city}` : "الفرع الرئيسي";

    const result = await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          slug,
          name: shopName,
          businessTypeCode,
          primaryColor,
          accentColor: "#10b981",
          invoicePrefix: "INV",
          taxRate: 0,
          allowNegativeStock: false,
          phone: phone || null,
          email,
          address: address || null,
          city: city || null,
          taxId: taxId || null,
          currency: "DZD",
          defaultLanguage: "ar",
          planCode,
          subscriptionStatus: planCode === "STARTER" ? "ACTIVE" : "TRIAL",
          trialEndsAt: planCode === "STARTER" ? null : trialEndsAt,
          active: true,
        },
      });

      const branch = await tx.branch.create({
        data: {
          tenantId: tenant.id,
          name: branchName,
          code: "MAIN",
          phone: phone || null,
          address: address || null,
          city: city || null,
          isDefault: true,
          active: true,
        },
      });

      await tx.warehouse.create({
        data: {
          tenantId: tenant.id,
          branchName,
          name: "المخزن الرئيسي",
          code: "WH-MAIN",
          isDefault: true,
          active: true,
        },
      });

      await tx.cashRegister.create({
        data: {
          tenantId: tenant.id,
          branchName,
          name: "الصندوق الرئيسي",
          type: "POS",
          currentBalance: 0,
          active: true,
        },
      });

      const user = await tx.user.create({
        data: {
          tenantId: tenant.id,
          isSuperAdmin: false,
          name: ownerName,
          email,
          password: passwordHash,
          phone: phone || null,
          role: "ADMIN",
          branch: null,
          active: true,
          language: "ar",
        },
        select: { id: true, name: true, email: true, role: true, tenantId: true },
      });

      return { tenant, branch, user };
    });

    await logAudit({
      userId: result.user.id,
      tenantId: result.tenant.id,
      action: "saas.tenant_onboarded",
      entity: "tenant",
      entityId: result.tenant.id,
      details: { slug: result.tenant.slug, businessTypeCode, planCode: result.tenant.planCode },
      ip,
    });

    return ok(
      {
        tenant: result.tenant,
        vertical,
        branch: result.branch,
        user: result.user,
        trackingPath: `/tracking?shop=${result.tenant.slug}`,
      },
      201,
    );
  } catch (e) {
    console.error("onboarding error", e);
    return fail("تعذر إنشاء حساب المتجر", 500);
  }
}
