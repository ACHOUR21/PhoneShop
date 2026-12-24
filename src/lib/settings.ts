// ============================================================
// PhoneShop Pro - Shop settings helper (DB-backed defaults)
// ============================================================

import { prisma } from "./prisma";

export interface ShopSettings {
  shop_name: string;
  shop_phone: string;
  shop_address: string;
  shop_email: string;
  shop_tax_id: string;
  currency: string;
  default_tax_rate: string;
  ticket_prefix: string;
  invoice_prefix: string;
  warranty_terms: string;
  receipt_footer: string;
  allow_public_registration: string;
  default_branch: string;
  allow_credit_delivery: string;
}

export const DEFAULT_SHOP_SETTINGS: ShopSettings = {
  shop_name: process.env.NEXT_PUBLIC_APP_NAME || "PhoneShop Pro",
  shop_phone: "",
  shop_address: "",
  shop_email: "",
  shop_tax_id: "",
  currency: process.env.NEXT_PUBLIC_CURRENCY || "DZD",
  default_tax_rate: "0",
  ticket_prefix: "REP",
  invoice_prefix: "INV",
  warranty_terms: "الضمان يغطي العطل المصلّح فقط لمدة الضمان المحددة ولا يشمل الكسر أو السوائل.",
  receipt_footer: "شكراً لتعاملكم معنا — Merci pour votre confiance",
  allow_public_registration: "false",
  default_branch: "Main",
  allow_credit_delivery: "false",
};

export const SETTING_KEYS = Object.keys(DEFAULT_SHOP_SETTINGS) as (keyof ShopSettings)[];

export async function getShopSettings(): Promise<ShopSettings> {
  const rows = (await prisma.setting.findMany()) as { key: string; value: string }[];
  const out: ShopSettings = { ...DEFAULT_SHOP_SETTINGS };
  for (const r of rows) {
    if (r.key in out) {
      out[r.key as keyof ShopSettings] = r.value;
    }
  }
  return out;
}

export async function getSetting(key: keyof ShopSettings): Promise<string> {
  const row = (await prisma.setting.findUnique({ where: { key } })) as { value: string } | null;
  return row?.value ?? DEFAULT_SHOP_SETTINGS[key];
}

export async function saveShopSettings(partial: Partial<ShopSettings>): Promise<ShopSettings> {
  for (const key of SETTING_KEYS) {
    if (partial[key] !== undefined) {
      const value = String(partial[key]);
      await prisma.setting.upsert({
        where: { key },
        update: { value },
        create: { key, value },
      });
    }
  }
  return getShopSettings();
}
