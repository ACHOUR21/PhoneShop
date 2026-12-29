"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, Printer } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select } from "@/components/ui/input";
import { useShopSettings } from "@/hooks/use-shop-settings";
import { useTranslation } from "@/hooks/use-translation";
import { formatCurrency, formatDate } from "@/lib/utils";

interface BatchExpiryRow {
  id: string;
  batchNumber: string;
  expiryDate?: string | null;
  quantity: number;
  unitCost: number;
  stockValue: number;
  daysRemaining: number | null;
  expiryStatus: "EXPIRED" | "EXPIRING_SOON" | "OK";
  product?: { id: string; name: string; sku: string; unit?: string } | null;
  warehouse?: { id: string; name: string; code: string } | null;
}

interface BatchExpiryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function BatchExpiryDialog({ open, onOpenChange }: BatchExpiryDialogProps) {
  const { t, language } = useTranslation();
  const shop = useShopSettings();
  const [days, setDays] = useState("30");
  const [statusFilter, setStatusFilter] = useState("all");

  const { data, isLoading } = useQuery({
    queryKey: ["batches-expiring", days, statusFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ days, status: statusFilter });
      const res = await fetch(`/api/products/batches/expiring?${params}`);
      if (!res.ok) throw new Error("failed");
      return (await res.json()) as {
        data: BatchExpiryRow[];
        summary: {
          totalBatches: number;
          expiredCount: number;
          expiringSoonCount: number;
          okCount: number;
          expiredValue: number;
          expiringSoonValue: number;
          atRiskValue: number;
          windowDays: number;
        };
      };
    },
    enabled: open,
  });

  const rows = data?.data ?? [];
  const summary = data?.summary;

  function statusBadge(b: BatchExpiryRow) {
    if (b.expiryStatus === "EXPIRED") {
      return (
        <Badge variant="destructive" className="tabular-nums">
          {language === "ar"
            ? `منتهية (${Math.abs(b.daysRemaining ?? 0)} يوم)`
            : language === "fr"
              ? `Expiré (${Math.abs(b.daysRemaining ?? 0)}j)`
              : `Expired (${Math.abs(b.daysRemaining ?? 0)}d)`}
        </Badge>
      );
    }
    if (b.expiryStatus === "EXPIRING_SOON") {
      return (
        <Badge variant="warning" className="tabular-nums">
          {language === "ar"
            ? `متبقي ${b.daysRemaining ?? 0} يوم`
            : language === "fr"
              ? `Dans ${b.daysRemaining ?? 0}j`
              : `${b.daysRemaining ?? 0}d left`}
        </Badge>
      );
    }
    return (
      <Badge variant="success" className="tabular-nums">
        {b.daysRemaining !== null
          ? language === "ar"
            ? `سليمة (${b.daysRemaining} يوم)`
            : `${b.daysRemaining}d`
          : language === "ar"
            ? "بدون صلاحية"
            : "No expiry"}
      </Badge>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} className="max-w-4xl">
      <DialogHeader className="no-print">
        <DialogTitle className="flex items-center gap-2">
          <CalendarClock className="size-4 text-primary" />
          {language === "ar"
            ? "لوحة صلاحية الدفعات وتنبيهات انتهاء الصلاحية"
            : language === "fr"
              ? "Tableau des lots & dates d'expiration"
              : "Batch Expiry & Lot Alerts Dashboard"}
        </DialogTitle>
        <DialogDescription>
          {language === "ar"
            ? "راقب الدفعات المنتهية أو القريبة من انتهاء الصلاحية وقيمتها المالية المعرضة للخطر في جميع المخازن."
            : language === "fr"
              ? "Surveillez les lots expirés ou proches de l'expiration et la valeur à risque."
              : "Monitor expired and soon-to-expire inventory lots and at-risk stock capital across warehouses."}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        {/* Print-only shop header */}
        <div className="hidden print:flex items-start justify-between border-b pb-3 text-xs">
          <div>
            <p className="text-base font-bold">{shop.shopName || "PhoneShop Pro"}</p>
            {shop.settings?.shop_address && <p>{shop.settings.shop_address}</p>}
            {shop.settings?.shop_phone && <p dir="ltr">{shop.settings.shop_phone}</p>}
          </div>
          <div className="text-end">
            <p className="text-sm font-bold">
              {language === "ar" ? "تقرير صلاحية الدفعات والمخزون" : "Batch Expiry Audit Report"}
            </p>
            <p className="tabular-nums">{formatDate(new Date().toISOString())}</p>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-3">
            <p className="text-xs text-muted-foreground">
              {language === "ar" ? "دفعات منتهية الصلاحية" : language === "fr" ? "Lots expirés" : "Expired Lots"}
            </p>
            <p className="mt-1 text-xl font-extrabold text-destructive tabular-nums">
              {summary?.expiredCount ?? 0}
            </p>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {formatCurrency(summary?.expiredValue ?? 0)}
            </p>
          </div>
          <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
            <p className="text-xs text-muted-foreground">
              {language === "ar"
                ? `تنتهي خلال ${days} يوماً`
                : language === "fr"
                  ? `Expire sous ${days}j`
                  : `Expiring in ${days}d`}
            </p>
            <p className="mt-1 text-xl font-extrabold text-amber-600 tabular-nums">
              {summary?.expiringSoonCount ?? 0}
            </p>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {formatCurrency(summary?.expiringSoonValue ?? 0)}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">
              {language === "ar" ? "إجمالي القيمة المعرضة للخطر" : language === "fr" ? "Valeur à risque" : "At-Risk Value"}
            </p>
            <p className="mt-1 text-xl font-extrabold text-foreground tabular-nums">
              {formatCurrency(summary?.atRiskValue ?? 0)}
            </p>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {language === "ar" ? "إجمالي الدفعات:" : "Total lots:"} {summary?.totalBatches ?? 0}
            </p>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 no-print">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "all", ar: "الكل", fr: "Tous", en: "All" },
              { id: "at_risk", ar: "معرضة للخطر", fr: "À risque", en: "At Risk" },
              { id: "expired", ar: "منتهية", fr: "Expirés", en: "Expired" },
              { id: "expiring_soon", ar: "قريبة الانتهاء", fr: "Bientôt", en: "Expiring Soon" },
              { id: "ok", ar: "سليمة", fr: "Valides", en: "OK" },
            ].map((tab) => (
              <Button
                key={tab.id}
                size="sm"
                variant={statusFilter === tab.id ? "default" : "outline"}
                onClick={() => setStatusFilter(tab.id)}
              >
                {language === "ar" ? tab.ar : language === "fr" ? tab.fr : tab.en}
              </Button>
            ))}
          </div>
          <Select value={days} onChange={(e) => setDays(e.target.value)} className="w-36">
            <option value="15">{language === "ar" ? "أفق 15 يوماً" : "15 days"}</option>
            <option value="30">{language === "ar" ? "أفق 30 يوماً" : "30 days"}</option>
            <option value="60">{language === "ar" ? "أفق 60 يوماً" : "60 days"}</option>
            <option value="90">{language === "ar" ? "أفق 90 يوماً" : "90 days"}</option>
          </Select>
        </div>

        {/* Batches Table */}
        <div className="max-h-80 overflow-y-auto rounded-lg border print:max-h-none">
          {isLoading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t("common.loading")}</p>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
              <AlertTriangle className="mb-2 size-7 opacity-40" />
              <p className="text-sm">{t("common.noResults")}</p>
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                <tr>
                  <th className="p-2.5 text-start">{t("inventory.product")}</th>
                  <th className="p-2.5 text-start">{language === "ar" ? "رقم الدفعة" : "Lot #"}</th>
                  <th className="p-2.5 text-start">{t("erp.warehouses")}</th>
                  <th className="p-2.5 text-center">{language === "ar" ? "تاريخ الصلاحية" : "Expiry"}</th>
                  <th className="p-2.5 text-center">{t("common.quantity")}</th>
                  <th className="p-2.5 text-end">{language === "ar" ? "القيمة" : "Value"}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((b) => (
                  <tr
                    key={b.id}
                    className={
                      b.expiryStatus === "EXPIRED"
                        ? "bg-destructive/5"
                        : b.expiryStatus === "EXPIRING_SOON"
                          ? "bg-amber-500/5"
                          : ""
                    }
                  >
                    <td className="p-2.5">
                      <p className="font-semibold">{b.product?.name ?? "—"}</p>
                      <p className="font-mono text-[10px] text-muted-foreground" dir="ltr">
                        {b.product?.sku ?? ""}
                      </p>
                    </td>
                    <td className="p-2.5 font-mono font-medium" dir="ltr">
                      {b.batchNumber}
                    </td>
                    <td className="p-2.5 text-muted-foreground">{b.warehouse?.name ?? "Main"}</td>
                    <td className="p-2.5 text-center">
                      <div className="flex flex-col items-center gap-1">
                        <span className="tabular-nums">{b.expiryDate ? formatDate(b.expiryDate) : "—"}</span>
                        {statusBadge(b)}
                      </div>
                    </td>
                    <td className="p-2.5 text-center font-bold tabular-nums">{b.quantity}</td>
                    <td className="p-2.5 text-end font-bold tabular-nums">{formatCurrency(b.stockValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <DialogFooter className="no-print">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
          <Button onClick={() => window.print()}>
            <Printer className="size-4" />
            {t("common.print")}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}
