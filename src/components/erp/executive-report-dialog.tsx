"use client";

import { useQuery } from "@tanstack/react-query";
import { FileText, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter } from "@/components/ui/dialog";
import { usePermission } from "@/hooks/use-permission";
import { useShopSettings } from "@/hooks/use-shop-settings";
import { useTranslation } from "@/hooks/use-translation";
import { amountToWordsAr, amountToWordsFr } from "@/lib/algerian-invoice";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils";

interface ExecutiveReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  from: string;
  to: string;
  reportData: {
    summary?: {
      canViewProfits?: boolean;
      totalRevenue: number;
      salesRevenue: number;
      repairRevenue: number;
      totalExpenses: number;
      cogs: number | null;
      grossProfit: number | null;
      netProfit: number | null;
      grossMarginPct: number | null;
      netMarginPct: number | null;
    };
    comparison?: {
      revenueDeltaPct?: number;
      expensesDeltaPct?: number;
    };
    paymentBreakdown?: { method: string; amount: number }[];
    expensesByCategory?: { category: string; amount: number }[];
    branchPerformance?: { branch: string; salesCount: number; repairsCount: number; revenue: number }[];
    deadStockCount?: number;
    deadStockCapital?: number;
  } | null;
}

interface DebtorRow {
  customerId: string;
  name: string;
  phone?: string;
  salesDue?: number;
  repairDue?: number;
  totalDue: number;
}

export function ExecutiveReportDialog({ open, onOpenChange, from, to, reportData }: ExecutiveReportDialogProps) {
  const { t, language } = useTranslation();
  const shop = useShopSettings();
  const canViewDebts = usePermission("debts.view");

  const { data: debtsData } = useQuery({
    queryKey: ["executive-report-debts"],
    queryFn: async () => {
      const res = await fetch("/api/debts");
      if (!res.ok) return null;
      return res.json();
    },
    enabled: open && canViewDebts,
  });

  const summary = reportData?.summary;
  const canViewProfits = summary?.canViewProfits !== false;
  const debtors: DebtorRow[] = (debtsData?.data ?? []).slice(0, 12);
  const totalReceivables = Number(
    debtsData?.totalReceivables ?? debtors.reduce((s, d) => s + Number(d.totalDue ?? 0), 0),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange} className="max-w-4xl">
      <div className="space-y-4">
        <div className="max-h-[75vh] space-y-5 overflow-y-auto rounded-xl border bg-background p-6 print:max-h-none print:overflow-visible print:border-0 print:p-0">
          {/* Formal Letterhead */}
          <div className="flex items-start justify-between gap-4 border-b pb-4">
            <div>
              <h2 className="text-lg font-extrabold tracking-tight">{shop.shopName || "PhoneShop Pro"}</h2>
              {shop.settings?.shop_address && (
                <p className="text-xs text-muted-foreground">{shop.settings.shop_address}</p>
              )}
              <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground">
                {shop.settings?.shop_phone && <span dir="ltr">{shop.settings.shop_phone}</span>}
                {shop.settings?.shop_tax_id && <span dir="ltr">NIF: {shop.settings.shop_tax_id}</span>}
              </div>
            </div>
            <div className="text-end">
              <p className="flex items-center justify-end gap-1.5 text-sm font-extrabold text-primary">
                <FileText className="size-4 no-print" />
                {language === "ar"
                  ? "التقرير المالي التنفيذي (الأرباح والخسائر والديون)"
                  : language === "fr"
                    ? "RAPPORT FINANCIER EXÉCUTIF (RÉSULTAT & CRÉANCES)"
                    : "EXECUTIVE P&L & RECEIVABLES REPORT"}
              </p>
              <p className="mt-1 text-xs font-semibold tabular-nums" dir="ltr">
                {from} → {to}
              </p>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {formatDateTime(new Date().toISOString())}
              </p>
            </div>
          </div>

          {/* 1. P&L Financial Statement */}
          {summary && (
            <section className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {language === "ar"
                  ? "1. بيان الأرباح والخسائر"
                  : language === "fr"
                    ? "1. Compte de Résultat"
                    : "1. Profit & Loss Statement"}
              </h3>
              <div className="overflow-hidden rounded-lg border">
                <table className="w-full text-xs">
                  <tbody className="divide-y">
                    <tr>
                      <td className="px-3 py-2 text-muted-foreground">{t("nav.sales")}</td>
                      <td className="px-3 py-2 text-end font-semibold tabular-nums">
                        {formatCurrency(summary.salesRevenue)}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-muted-foreground">{t("nav.repairs")}</td>
                      <td className="px-3 py-2 text-end font-semibold tabular-nums">
                        {formatCurrency(summary.repairRevenue)}
                      </td>
                    </tr>
                    <tr className="bg-muted/30 font-bold">
                      <td className="px-3 py-2">
                        {t("reports.totalRevenue")}
                        {typeof reportData?.comparison?.revenueDeltaPct === "number" && (
                          <span className="ms-2 text-[11px] font-medium text-muted-foreground tabular-nums">
                            ({reportData.comparison.revenueDeltaPct >= 0 ? "+" : ""}
                            {reportData.comparison.revenueDeltaPct}%)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-end text-primary tabular-nums">
                        {formatCurrency(summary.totalRevenue)}
                      </td>
                    </tr>
                    {canViewProfits && (
                      <>
                        <tr>
                          <td className="px-3 py-2 text-muted-foreground">{t("reports.cogs")}</td>
                          <td className="px-3 py-2 text-end font-semibold text-destructive tabular-nums">
                            -{formatCurrency(summary.cogs ?? 0)}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-medium">
                            {t("reports.grossProfit")} ({summary.grossMarginPct ?? 0}%)
                          </td>
                          <td className="px-3 py-2 text-end font-bold tabular-nums">
                            {formatCurrency(summary.grossProfit ?? 0)}
                          </td>
                        </tr>
                      </>
                    )}
                    <tr>
                      <td className="px-3 py-2 text-muted-foreground">
                        {t("dashboard.expenses")}
                        {typeof reportData?.comparison?.expensesDeltaPct === "number" && (
                          <span className="ms-2 text-[11px] tabular-nums">
                            ({reportData.comparison.expensesDeltaPct >= 0 ? "+" : ""}
                            {reportData.comparison.expensesDeltaPct}%)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-end font-semibold text-destructive tabular-nums">
                        -{formatCurrency(summary.totalExpenses)}
                      </td>
                    </tr>
                    {canViewProfits && (
                      <tr className="bg-primary/5 text-sm font-extrabold">
                        <td className="px-3 py-2.5">
                          {t("dashboard.profit")} ({t("reports.netMargin")}: {summary.netMarginPct ?? 0}%)
                        </td>
                        <td
                          className={`px-3 py-2.5 text-end tabular-nums ${
                            (summary.netProfit ?? 0) >= 0 ? "text-emerald-600" : "text-destructive"
                          }`}
                        >
                          {formatCurrency(summary.netProfit ?? 0)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {canViewProfits && (summary.netProfit ?? 0) > 0 && (
                <p className="text-[11px] text-muted-foreground">
                  {language === "ar"
                    ? `صافي الربح بالأحرف: ${amountToWordsAr(summary.netProfit ?? 0)}`
                    : `Bénéfice net en lettres : ${amountToWordsFr(summary.netProfit ?? 0)}`}
                </p>
              )}
            </section>
          )}

          {/* 2. Payment Methods & Expenses Breakdown */}
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {language === "ar" ? "2. التحصيلات حسب طريقة الدفع" : "2. Encaissements par mode"}
              </h3>
              <div className="rounded-lg border divide-y text-xs">
                {(reportData?.paymentBreakdown ?? []).length === 0 ? (
                  <p className="p-3 text-center text-muted-foreground">{t("common.noData")}</p>
                ) : (
                  (reportData?.paymentBreakdown ?? []).map((p) => (
                    <div key={p.method} className="flex justify-between px-3 py-2">
                      <span>{t(`payment.${p.method}`)}</span>
                      <span className="font-bold tabular-nums">{formatCurrency(p.amount)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {language === "ar" ? "3. توزيع المصاريف" : "3. Ventilation des dépenses"}
              </h3>
              <div className="rounded-lg border divide-y text-xs">
                {(reportData?.expensesByCategory ?? []).length === 0 ? (
                  <p className="p-3 text-center text-muted-foreground">{t("common.noData")}</p>
                ) : (
                  (reportData?.expensesByCategory ?? []).map((e) => (
                    <div key={e.category} className="flex justify-between px-3 py-2">
                      <span>{t(`expenseCat.${e.category}`)}</span>
                      <span className="font-bold text-destructive tabular-nums">{formatCurrency(e.amount)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>

          {/* 3. Branch Performance & Dead Stock Summary */}
          {((reportData?.branchPerformance?.length ?? 0) > 0 || (reportData?.deadStockCount ?? 0) > 0) && (
            <section className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {language === "ar"
                  ? "4. أداء الفروع والمخزون الراكد"
                  : language === "fr"
                    ? "4. Performance des agences & stock dormant"
                    : "4. Branch Performance & Dead Stock"}
              </h3>
              {(reportData?.branchPerformance?.length ?? 0) > 0 && (
                <div className="overflow-hidden rounded-lg border">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="px-3 py-2 text-start">{language === "ar" ? "الفرع" : "Branch"}</th>
                        <th className="px-3 py-2 text-center">{t("nav.sales")}</th>
                        <th className="px-3 py-2 text-center">{t("nav.repairs")}</th>
                        <th className="px-3 py-2 text-end">{t("reports.totalRevenue")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {(reportData?.branchPerformance ?? []).map((b) => (
                        <tr key={b.branch}>
                          <td className="px-3 py-2 font-medium">{b.branch}</td>
                          <td className="px-3 py-2 text-center tabular-nums">{b.salesCount}</td>
                          <td className="px-3 py-2 text-center tabular-nums">{b.repairsCount}</td>
                          <td className="px-3 py-2 text-end font-bold tabular-nums">{formatCurrency(b.revenue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {(reportData?.deadStockCount ?? 0) > 0 && (
                <div className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs">
                  <span>
                    {language === "ar"
                      ? `المخزون الراكد (${reportData?.deadStockCount} منتج بدون مبيعات خلال الفترة)`
                      : `Dead stock (${reportData?.deadStockCount} items with zero sales)`}
                  </span>
                  <strong className="text-amber-600 tabular-nums">
                    {formatCurrency(reportData?.deadStockCapital ?? 0)}
                  </strong>
                </div>
              )}
            </section>
          )}

          {/* 4. Customer Receivables / Debts (gated behind debts.view) */}
          {canViewDebts && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {language === "ar"
                    ? "5. الديون المستحقة عند العملاء"
                    : language === "fr"
                      ? "5. Créances clients en cours"
                      : "5. Outstanding Customer Receivables"}
                </h3>
                <span className="text-xs font-extrabold text-amber-600 tabular-nums">
                  {t("common.total")}: {formatCurrency(totalReceivables)}
                </span>
              </div>
              {debtors.length > 0 ? (
                <div className="overflow-hidden rounded-lg border">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="px-3 py-2 text-start">{t("common.name")}</th>
                        <th className="px-3 py-2 text-start">{t("common.phone")}</th>
                        <th className="px-3 py-2 text-end">{t("nav.sales")}</th>
                        <th className="px-3 py-2 text-end">{t("nav.repairs")}</th>
                        <th className="px-3 py-2 text-end">{language === "ar" ? "الرصيد المستحق" : "Balance Due"}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {debtors.map((d) => (
                        <tr key={d.customerId}>
                          <td className="px-3 py-2 font-medium">{d.name}</td>
                          <td className="px-3 py-2 font-mono text-muted-foreground" dir="ltr">
                            {d.phone || "—"}
                          </td>
                          <td className="px-3 py-2 text-end tabular-nums">{formatCurrency(d.salesDue ?? 0)}</td>
                          <td className="px-3 py-2 text-end tabular-nums">{formatCurrency(d.repairDue ?? 0)}</td>
                          <td className="px-3 py-2 text-end font-bold text-amber-600 tabular-nums">
                            {formatCurrency(d.totalDue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="rounded-lg border py-3 text-center text-xs text-muted-foreground">
                  {language === "ar" ? "لا توجد ديون مفتوحة حالياً" : "No open customer receivables"}
                </p>
              )}
            </section>
          )}

          {/* Signatures */}
          <div className="grid grid-cols-2 gap-8 pt-6 text-center text-xs text-muted-foreground">
            <div className="border-t border-dashed pt-2">
              {language === "ar" ? "إعداد المحاسب / الإدارة المالية" : language === "fr" ? "Comptabilité" : "Prepared by (Accounting)"}
            </div>
            <div className="border-t border-dashed pt-2">
              {language === "ar"
                ? `مصادقة المدير العام — ${formatDate(new Date().toISOString())}`
                : `Approved by Management — ${formatDate(new Date().toISOString())}`}
            </div>
          </div>
        </div>

        <DialogFooter className="no-print">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
          <Button onClick={() => window.print()}>
            <Printer className="size-4" />
            {language === "ar" ? "طباعة / حفظ كـ PDF" : language === "fr" ? "Imprimer / Enregistrer PDF" : "Print / Save PDF"}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}
