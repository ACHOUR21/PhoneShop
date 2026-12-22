"use client";

import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";

export interface ClientShopSettings {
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
}

export function useShopSettings() {
  const { status } = useSession();
  const query = useQuery({
    queryKey: ["shop-settings"],
    queryFn: async () => {
      const res = await fetch("/api/settings");
      if (!res.ok) return null;
      return (await res.json()).settings as ClientShopSettings;
    },
    enabled: status === "authenticated",
    staleTime: 5 * 60 * 1000,
  });
  return {
    settings: query.data ?? null,
    shopName: query.data?.shop_name || "PhoneShop Pro",
    currency: query.data?.currency || "DZD",
    defaultTaxRate: Number(query.data?.default_tax_rate ?? 0) || 0,
  };
}
