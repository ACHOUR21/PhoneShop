"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Blocks, Palette, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { useTenantContext } from "@/hooks/use-tenant-context";
import { useTranslation } from "@/hooks/use-translation";
import {
  BUSINESS_VERTICAL_LIST,
  type BusinessTypeCode,
  type ErpModuleKey,
} from "@/lib/business-verticals";

interface ModuleItem {
  key: ErpModuleKey;
  minPlan: string;
  alwaysEnabled?: boolean;
  enabled: boolean;
  planAllowed: boolean;
  label: { ar: string; fr: string; en: string };
  description: { ar: string; fr: string; en: string };
}

export function BusinessConfigPanel() {
  const { t, language } = useTranslation();
  const lang = (language as "ar" | "fr" | "en") || "ar";
  const qc = useQueryClient();
  const { tenant, customFields, refresh } = useTenantContext();

  const [selectedVertical, setSelectedVertical] = useState<string | null>(null);
  const [primaryColor, setPrimaryColor] = useState<string | null>(null);
  const [invoicePrefix, setInvoicePrefix] = useState<string | null>(null);
  const [allowNegativeStock, setAllowNegativeStock] = useState<boolean | null>(null);

  const [newField, setNewField] = useState({
    entityType: "product" as "product" | "customer" | "sale" | "repair",
    fieldKey: "",
    label: "",
    fieldType: "text" as "text" | "number" | "date" | "select" | "boolean",
  });

  const modulesQ = useQuery({
    queryKey: ["tenant-modules"],
    queryFn: async () => {
      const res = await fetch("/api/tenant/modules");
      if (!res.ok) return null;
      return (await res.json()) as { modules: ModuleItem[]; planCode: string };
    },
  });

  const saveTenant = useMutation({
    mutationFn: async (resetModules: boolean) => {
      const res = await fetch("/api/tenant", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessTypeCode: selectedVertical ?? tenant?.businessTypeCode ?? "phone_repair",
          primaryColor: primaryColor ?? tenant?.primaryColor ?? "#2563eb",
          invoicePrefix: invoicePrefix ?? tenant?.invoicePrefix ?? "INV",
          allowNegativeStock: allowNegativeStock ?? Boolean(tenant?.allowNegativeStock),
          resetModulesToVertical: resetModules,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Failed");
      return d;
    },
    onSuccess: () => {
      toast.success(t("common.saved"));
      refresh();
      qc.invalidateQueries({ queryKey: ["tenant-modules"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const toggleModule = useMutation({
    mutationFn: async ({ moduleKey, enabled }: { moduleKey: ErpModuleKey; enabled: boolean }) => {
      const res = await fetch("/api/tenant/modules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ moduleKey, enabled }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Failed");
      return d;
    },
    onSuccess: () => {
      toast.success(t("common.saved"));
      refresh();
      qc.invalidateQueries({ queryKey: ["tenant-modules"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const createField = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/tenant/custom-fields", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newField),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Failed");
      return d;
    },
    onSuccess: () => {
      toast.success(t("common.saved"));
      setNewField({ entityType: "product", fieldKey: "", label: "", fieldType: "text" });
      refresh();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteField = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/tenant/custom-fields?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed");
    },
    onSuccess: () => {
      toast.success(t("common.deleted"));
      refresh();
    },
  });

  const activeVertical = (selectedVertical ?? tenant?.businessTypeCode ?? "phone_repair") as BusinessTypeCode;
  const activeColor = primaryColor ?? tenant?.primaryColor ?? "#2563eb";
  const activePrefix = invoicePrefix ?? tenant?.invoicePrefix ?? "INV";
  const activeNegStock = allowNegativeStock ?? Boolean(tenant?.allowNegativeStock);

  return (
    <div className="space-y-6">
      {/* 1. Business Activity & Branding */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Palette className="size-5 text-primary" />
            {t("erp.businessProfileTitle")}
          </CardTitle>
          <CardDescription>{t("erp.businessProfileDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-3">
            {BUSINESS_VERTICAL_LIST.map((v) => {
              const isSelected = activeVertical === v.code;
              return (
                <button
                  key={v.code}
                  type="button"
                  onClick={() => {
                    setSelectedVertical(v.code);
                    if (!primaryColor) setPrimaryColor(v.accentColor);
                  }}
                  className={`rounded-xl border p-3 text-start transition-[border-color,background-color] duration-150 ${
                    isSelected ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/40"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="size-3 rounded-full shrink-0" style={{ backgroundColor: v.accentColor }} />
                    <span className="text-xs font-bold">{v.label[lang] ?? v.label.ar}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground line-clamp-2">
                    {v.description[lang] ?? v.description.ar}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="grid gap-4 sm:grid-cols-3 pt-2">
            <div className="space-y-1">
              <Label>{t("erp.brandColor")}</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={activeColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-9 w-12 rounded border cursor-pointer"
                />
                <Input value={activeColor} onChange={(e) => setPrimaryColor(e.target.value)} dir="ltr" />
              </div>
            </div>
            <div className="space-y-1">
              <Label>{t("erp.invoicePrefix")}</Label>
              <Input value={activePrefix} onChange={(e) => setInvoicePrefix(e.target.value)} dir="ltr" maxLength={12} />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeNegStock}
                  onChange={(e) => setAllowNegativeStock(e.target.checked)}
                />
                <span>{t("erp.allowNegativeStock")}</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => saveTenant.mutate(false)} disabled={saveTenant.isPending}>
              {t("common.save")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => saveTenant.mutate(true)}
              disabled={saveTenant.isPending}
            >
              {t("erp.applyVerticalDefaults")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 2. Dynamic Module Toggles */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Blocks className="size-5 text-primary" />
            {t("erp.modulesTitle")}
          </CardTitle>
          <CardDescription>{t("erp.modulesDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(modulesQ.data?.modules ?? []).map((m) => (
              <div
                key={m.key}
                className="flex items-start justify-between gap-2 rounded-xl border p-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-semibold">{m.label[lang] ?? m.label.ar}</span>
                    <Badge variant={m.minPlan === "GOLD" ? "warning" : m.minPlan === "SILVER" ? "info" : "secondary"}>
                      {m.minPlan}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {m.description[lang] ?? m.description.ar}
                  </p>
                </div>
                <input
                  type="checkbox"
                  className="mt-1 size-4 accent-primary cursor-pointer"
                  checked={m.enabled}
                  disabled={m.alwaysEnabled || !m.planAllowed || toggleModule.isPending}
                  onChange={(e) => toggleModule.mutate({ moduleKey: m.key, enabled: e.target.checked })}
                />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* 3. Custom Fields Builder */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <SlidersHorizontal className="size-5 text-primary" />
            {t("erp.customFieldsTitle")}
          </CardTitle>
          <CardDescription>{t("erp.customFieldsDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-4">
            <Select
              value={newField.entityType}
              onChange={(e) => setNewField((f) => ({ ...f, entityType: e.target.value as typeof f.entityType }))}
            >
              <option value="product">{t("nav.inventory")}</option>
              <option value="customer">{t("nav.customers")}</option>
              <option value="sale">{t("nav.sales")}</option>
              <option value="repair">{t("nav.repairs")}</option>
            </Select>
            <Input
              placeholder="field_key (ex: oem_ref)"
              dir="ltr"
              value={newField.fieldKey}
              onChange={(e) => setNewField((f) => ({ ...f, fieldKey: e.target.value }))}
            />
            <Input
              placeholder={t("common.name")}
              value={newField.label}
              onChange={(e) => setNewField((f) => ({ ...f, label: e.target.value }))}
            />
            <Button
              type="button"
              onClick={() => createField.mutate()}
              disabled={!newField.fieldKey || !newField.label || createField.isPending}
            >
              <Plus className="size-4 me-1" />
              {t("common.add")}
            </Button>
          </div>

          {customFields.length > 0 && (
            <div className="divide-y rounded-lg border">
              {customFields.map((cf) => (
                <div key={cf.id} className="flex items-center justify-between px-3 py-2 text-sm">
                  <div>
                    <span className="font-medium">{cf.label}</span>{" "}
                    <span className="font-mono text-xs text-muted-foreground">({cf.fieldKey})</span>{" "}
                    <Badge variant="outline">{cf.entityType}</Badge>
                  </div>
                  <Button size="icon" variant="ghost" onClick={() => deleteField.mutate(cf.id)}>
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
