"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import {
  getBusinessVertical,
  type BusinessVerticalDefinition,
  type ErpModuleKey,
} from "@/lib/business-verticals";

export interface TenantContextPayload {
  tenant: {
    id: string;
    slug: string;
    name: string;
    businessTypeCode?: string;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    city?: string | null;
    taxId?: string | null;
    logoUrl?: string | null;
    primaryColor?: string;
    accentColor?: string;
    invoicePrefix?: string;
    taxRate?: number;
    allowNegativeStock?: boolean;
    currency: string;
    defaultLanguage: string;
    planCode: string;
    subscriptionStatus: string;
  };
  plan: {
    code: string;
    tier: string;
    aiAssistant?: boolean;
    interBranchTransfer?: boolean;
    customRoles?: boolean;
  };
  vertical: BusinessVerticalDefinition;
  effectiveModules: ErpModuleKey[];
  branches: { id: string; name: string; code: string; isDefault: boolean; active: boolean }[];
  warehouses: { id: string; branchName: string; name: string; code: string; isDefault: boolean; active: boolean }[];
  customFields: { id: string; entityType: string; fieldKey: string; label: string; fieldType: string; optionsJson?: string | null; required: boolean }[];
  customRoles: { id: string; name: string; description?: string | null; permissionsJson: string }[];
  isReadOnly: boolean;
  daysRemaining: number | null;
}

const DEFAULT_MODULES: ErpModuleKey[] = [
  "dashboard",
  "repairs",
  "pos",
  "inventory",
  "transfers",
  "trade_ins",
  "purchasing",
  "suppliers",
  "customers",
  "expenses",
  "treasury",
  "reports",
  "ai_assistant",
  "storefront",
];

export function useTenantContext() {
  const { status } = useSession();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["tenant-context"],
    queryFn: async () => {
      const res = await fetch("/api/tenant");
      if (!res.ok) return null;
      return (await res.json()) as TenantContextPayload;
    },
    enabled: status === "authenticated",
    staleTime: 2 * 60 * 1000,
  });

  const data = query.data ?? null;
  const effectiveModules = data?.effectiveModules ?? DEFAULT_MODULES;
  const vertical = data?.vertical ?? getBusinessVertical(data?.tenant?.businessTypeCode);

  return {
    ...query,
    data,
    tenant: data?.tenant ?? null,
    vertical,
    effectiveModules,
    branches: data?.branches ?? [],
    warehouses: data?.warehouses ?? [],
    customFields: data?.customFields ?? [],
    customRoles: data?.customRoles ?? [],
    primaryColor: data?.tenant?.primaryColor || vertical.accentColor || "#2563eb",
    hasModule: (key: ErpModuleKey) => effectiveModules.includes(key),
    refresh: () => qc.invalidateQueries({ queryKey: ["tenant-context"] }),
  };
}
