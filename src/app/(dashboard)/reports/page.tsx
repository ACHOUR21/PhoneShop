"use client";

import { useQuery } from "@tanstack/react-query";
import { BarChart3, Download, FileSpreadsheet, FileText, Printer, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { ExecutiveReportDialog } from "@/components/erp/executive-report-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader, Skeleton, StatCard } from "@/components/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ZReportDialog } from "@/components/shift/z-report-dialog";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { formatCurrency, formatDateTime } from "@/lib/utils";

const MODULES = [
  { key: "repairs", titleKey: "reports.repairs" },
  { key: "customers", titleKey: "reports.customers" },
  { key: "sales", titleKey: "reports.sales" },
  { key: "products", titleKey: "reports.products" },
  { key: "expenses", titleKey: "reports.expenses" },
  { key: "purchase-orders", titleKey: "reports.purchaseOrders" },
  { key: "trade-ins", titleKey: "nav.tradeIns" },
  { key: "suppliers", titleKey: "nav.suppliers" },
];

function defaultFrom(days: number) {
  return new Date(Date.now() - days * 24 * 3600 * 1000).toISOString().slice(0, 10);
}

export default function ReportsPage() {
  const { t, language } = useTranslation();
  const canExport = usePermission("reports.export");
  const [from, setFrom] = useState(() => defaultFrom(29));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [loadingModule, setLoadingModule] = useState<string | null>(null);
  const [zReportShiftId, setZReportShiftId] = useState<string | null>(null);
  const [execReportOpen, setExecReportOpen] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["reports-summary", from, to],
    queryFn: async () => {
      const params = new URLSearchParams({ from, to });
      const res = await fetch(`/api/reports/summary?${params}`);
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
  });

  const { data: repairAnalytics } = useQuery({
    queryKey: ["reports-repairs", from, to],
    queryFn: async () => {
      const params = new URLSearchParams({ from, to });
      const res = await fetch(`/api/reports/repairs?${params}`);
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
  });

  function applyPreset(days: number) {
    setFrom(defaultFrom(days));
    setTo(new Date().toISOString().slice(0, 10));
  }

  async function downloadRepairAnalyticsCsv() {
    setLoadingModule("repairs-analytics");
    try {
      const params = new URLSearchParams({ from, to, format: "csv" });
      const res = await fetch(`/api/reports/repairs?${params}`);
      if (!res.ok) {
        toast.error(t("common.error"));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `phoneshop-repair-analytics-${from}_${to}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(t("common.success"));
    } finally {
      setLoadingModule(null);
    }
  }

  async function download(module: string, format: "csv" | "xlsx" = "csv") {
    const key = `${module}:${format}`;
    setLoadingModule(key);
    try {
      const params = new URLSearchParams({ from, to, format });
      const res = await fetch(`/api/export/${module}?${params}`);
      if (!res.ok) {
        toast.error(t("common.error"));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `phoneshop-${module}-${from}_${to}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(t("common.success"));
    } finally {
      setLoadingModule(null);
    }
  }

  const summary = data?.summary;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("reports.title")}
        description={t("reports.subtitle")}
        action={
          <div className="flex flex-wrap gap-2 no-print">
            <Button size="sm" onClick={() => setExecReportOpen(true)} disabled={!data}>
              <FileText className="size-4" />
              {language === "ar" ? "تقرير PDF (الأرباح والديون)" : language === "fr" ? "Rapport PDF (P&L & Créances)" : "PDF Report (P&L & Debts)"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="size-4" />
              {t("common.print")}
            </Button>
          </div>
        }
      />

      {/* Date range toolbar */}
      <div className="flex flex-wrap items-center gap-2 no-print">
        <Button size="sm" variant="outline" onClick={() => applyPreset(6)}>7d</Button>
        <Button size="sm" variant="outline" onClick={() => applyPreset(29)}>30d</Button>
        <Button size="sm" variant="outline" onClick={() => applyPreset(89)}>90d</Button>
        <div className="ms-auto flex items-center gap-2">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
          <span className="text-muted-foreground">→</span>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-72" />
      ) : summary ? (
        <>
          {/* P&L KPIs with Period Comparison */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              title={t("reports.totalRevenue")}
              value={formatCurrency(summary.totalRevenue)}
              icon={<TrendingUp className="size-4" />}
              trend={typeof data?.comparison?.revenueDeltaPct === "number" ? (data.comparison.revenueDeltaPct >= 0 ? "up" : "down") : "neutral"}
              hint={
                typeof data?.comparison?.revenueDeltaPct === "number"
                  ? `${data.comparison.revenueDeltaPct >= 0 ? "+" : ""}${data.comparison.revenueDeltaPct}% · ${t("nav.sales")}: ${formatCurrency(summary.salesRevenue)}`
                  : `${t("nav.sales")}: ${formatCurrency(summary.salesRevenue)} | ${t("nav.repairs")}: ${formatCurrency(summary.repairRevenue)}`
              }
            />
            {summary.canViewProfits !== false && (
              <StatCard
                title={t("reports.cogs")}
                value={formatCurrency(summary.cogs ?? 0)}
                icon={<BarChart3 className="size-4" />}
                hint={`${t("reports.grossProfit")}: ${formatCurrency(summary.grossProfit ?? 0)} (${summary.grossMarginPct ?? 0}%)`}
              />
            )}
            <StatCard
              title={t("dashboard.expenses")}
              value={formatCurrency(summary.totalExpenses)}
              icon={<TrendingDown className="size-4" />}
              trend={typeof data?.comparison?.expensesDeltaPct === "number" ? (data.comparison.expensesDeltaPct <= 0 ? "up" : "down") : "neutral"}
              hint={
                typeof data?.comparison?.expensesDeltaPct === "number"
                  ? `${data.comparison.expensesDeltaPct >= 0 ? "+" : ""}${data.comparison.expensesDeltaPct}%`
                  : undefined
              }
            />
            {summary.canViewProfits !== false && (
              <StatCard
                title={t("dashboard.profit")}
                value={formatCurrency(summary.netProfit ?? 0)}
                icon={<Wallet className="size-4" />}
                hint={`${t("reports.netMargin")}: ${summary.netMarginPct ?? 0}%`}
                trend={(summary.netProfit ?? 0) >= 0 ? "up" : "down"}
              />
            )}
          </div>

          {/* Trend chart + Payment methods */}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>{t("reports.revenueVsExpenses")}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-72" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.dailySeries ?? []}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="day" fontSize={12} />
                      <YAxis fontSize={12} width={60} />
                      <Tooltip formatter={(v) => formatCurrency(Number(v))} />
                      <Legend />
                      <Bar dataKey="sales" name={t("nav.sales")} fill="#6d28d9" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="repairs" name={t("nav.repairs")} fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="expenses" name={t("nav.expenses")} fill="#ef4444" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t("sales.paymentMethod")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {(data.paymentBreakdown ?? []).map((p: { method: string; amount: number }) => (
                  <div key={p.method} className="flex items-center justify-between rounded-lg border p-3">
                    <span>{t(`payment.${p.method}`)}</span>
                    <span className="font-bold">{formatCurrency(p.amount)}</span>
                  </div>
                ))}
                {(data.expensesByCategory ?? []).length > 0 && (
                  <div className="border-t pt-3">
                    <p className="mb-2 text-xs font-semibold text-muted-foreground">{t("nav.expenses")}</p>
                    <div className="space-y-1.5">
                      {(data.expensesByCategory ?? []).map((e: { category: string; amount: number }) => (
                        <div key={e.category} className="flex justify-between text-xs">
                          <span>{t(`expenseCat.${e.category}`)}</span>
                          <span className="font-semibold text-destructive">{formatCurrency(e.amount)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Top Products + Technician KPIs */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>{t("reports.topProducts")}</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("inventory.product")}</TableHead>
                      <TableHead>{t("sales.quantity")}</TableHead>
                      <TableHead>{t("reports.totalRevenue")}</TableHead>
                      <TableHead>{t("dashboard.profit")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(data.topProducts ?? []).map((p: { name: string; qty: number; revenue: number; profit: number }) => (
                      <TableRow key={p.name}>
                        <TableCell className="font-medium text-xs">{p.name}</TableCell>
                        <TableCell className="text-xs">{p.qty}</TableCell>
                        <TableCell className="text-xs font-semibold">{formatCurrency(p.revenue)}</TableCell>
                        <TableCell className="text-xs font-semibold text-emerald-600">{formatCurrency(p.profit)}</TableCell>
                      </TableRow>
                    ))}
                    {(!data.topProducts || data.topProducts.length === 0) && (
                      <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">{t("common.noResults")}</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t("reports.techPerformance")}</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("repairs.assigned")}</TableHead>
                      <TableHead>{t("nav.repairs")}</TableHead>
                      <TableHead>{t("status.READY")}</TableHead>
                      <TableHead>{t("reports.totalRevenue")}</TableHead>
                      <TableHead>{t("reports.laborProfit")}</TableHead>
                      <TableHead>{t("reports.commission")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(data.technicianPerformance ?? []).map(
                      (tech: {
                        name: string;
                        total: number;
                        completed: number;
                        revenue: number;
                        laborProfit?: number;
                        commissionRate?: number;
                        commissionEarned?: number;
                      }) => (
                        <TableRow key={tech.name}>
                          <TableCell className="font-medium text-xs">{tech.name}</TableCell>
                          <TableCell className="text-xs">{tech.total}</TableCell>
                          <TableCell className="text-xs">{tech.completed}</TableCell>
                          <TableCell className="text-xs font-semibold">{formatCurrency(tech.revenue)}</TableCell>
                          <TableCell className="text-xs">{formatCurrency(tech.laborProfit ?? 0)}</TableCell>
                          <TableCell className="text-xs font-semibold text-emerald-600">
                            {formatCurrency(tech.commissionEarned ?? 0)}
                            {Number(tech.commissionRate ?? 0) > 0 && (
                              <span className="ms-1 text-[10px] text-muted-foreground">({tech.commissionRate}%)</span>
                            )}
                          </TableCell>
                        </TableRow>
                      )
                    )}
                    {(!data.technicianPerformance || data.technicianPerformance.length === 0) && (
                      <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">{t("common.noResults")}</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>

          {/* Brand Breakdown + Trade-In Analytics */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle>{t("reports.topBrands")}</CardTitle>
                {summary.avgTurnaroundHours != null && (
                  <span className="text-xs text-muted-foreground">
                    {t("reports.avgTurnaround")}: <strong>{summary.avgTurnaroundHours}h</strong>
                  </span>
                )}
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("repairs.brand")}</TableHead>
                      <TableHead>{t("nav.repairs")}</TableHead>
                      <TableHead>{t("reports.totalRevenue")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(data.brandBreakdown ?? []).map((b: { brand: string; count: number; revenue: number }) => (
                      <TableRow key={b.brand}>
                        <TableCell className="text-xs font-medium">{b.brand}</TableCell>
                        <TableCell className="text-xs">{b.count}</TableCell>
                        <TableCell className="text-xs font-semibold">{formatCurrency(b.revenue)}</TableCell>
                      </TableRow>
                    ))}
                    {(!data.brandBreakdown || data.brandBreakdown.length === 0) && (
                      <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">{t("common.noResults")}</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t("reports.tradeInAnalytics")}</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">{t("nav.tradeIns")}</p>
                  <p className="mt-1 text-lg font-bold">{data.tradeInSummary?.count ?? 0}</p>
                  <p className="text-[11px] text-muted-foreground">
                    IN_STOCK: {data.tradeInSummary?.inStock ?? 0} · SOLD: {data.tradeInSummary?.sold ?? 0}
                  </p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">{t("tradeIn.buyPrice")}</p>
                  <p className="mt-1 text-lg font-bold">{formatCurrency(data.tradeInSummary?.buyTotal ?? 0)}</p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">{t("tradeIn.resalePrice")}</p>
                  <p className="mt-1 text-lg font-bold text-primary">{formatCurrency(data.tradeInSummary?.resaleTotal ?? 0)}</p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">{t("reports.expectedMargin")}</p>
                  <p className="mt-1 text-lg font-bold text-emerald-600">{formatCurrency(data.tradeInSummary?.expectedProfit ?? 0)}</p>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Cash Shifts Z-Report history */}
          {(data.shifts ?? []).length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t("shift.history")}</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("common.name")}</TableHead>
                      <TableHead>{t("common.status")}</TableHead>
                      <TableHead>{t("shift.opening")}</TableHead>
                      <TableHead>{t("shift.expected")}</TableHead>
                      <TableHead>{t("shift.closing")}</TableHead>
                      <TableHead>{t("shift.difference")}</TableHead>
                      <TableHead>{t("common.date")}</TableHead>
                      <TableHead className="no-print">{t("common.actions")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(data.shifts ?? []).map((sh: { id: string; user?: { name: string }; status: string; openingCash: number; expectedCash: number; closingCash?: number; difference?: number; openedAt: string }) => (
                      <TableRow key={sh.id}>
                        <TableCell className="text-xs font-medium">{sh.user?.name ?? "—"}</TableCell>
                        <TableCell className="text-xs">{sh.status}</TableCell>
                        <TableCell className="text-xs">{formatCurrency(sh.openingCash)}</TableCell>
                        <TableCell className="text-xs">{formatCurrency(sh.expectedCash)}</TableCell>
                        <TableCell className="text-xs">{sh.closingCash != null ? formatCurrency(sh.closingCash) : "—"}</TableCell>
                        <TableCell className={`text-xs font-semibold ${(sh.difference ?? 0) < 0 ? "text-destructive" : "text-emerald-600"}`}>
                          {sh.difference != null ? formatCurrency(sh.difference) : "—"}
                        </TableCell>
                        <TableCell className="text-xs">{formatDateTime(sh.openedAt)}</TableCell>
                        <TableCell className="no-print">
                          <Button size="icon-sm" variant="ghost" title={t("shift.zReport")} onClick={() => setZReportShiftId(sh.id)}>
                            <Printer className="size-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
          {/* Repair Lifecycle Analytics */}
          {repairAnalytics?.summary && (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <CardTitle>{t("reports.repairLifecycleTitle")}</CardTitle>
                {canExport && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="no-print"
                    onClick={downloadRepairAnalyticsCsv}
                    disabled={loadingModule === "repairs-analytics"}
                  >
                    <Download className="size-4" />
                    {loadingModule === "repairs-analytics" ? t("common.loading") : t("reports.exportRepairAnalytics")}
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                  <div className="rounded-lg border p-3">
                    <p className="text-muted-foreground">{t("reports.repairs")}</p>
                    <p className="mt-1 text-lg font-bold">{repairAnalytics.summary.totalCount}</p>
                    <p className="text-muted-foreground">
                      {t("repairs.overdue")}: {repairAnalytics.summary.overdueCount} ·{" "}
                      {repairAnalytics.summary.avgTurnaroundHours !== null ? `${repairAnalytics.summary.avgTurnaroundHours}h` : "—"}
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-muted-foreground">{t("pricing.shopPartsCost")} / {t("pricing.laborCost")}</p>
                    <p className="mt-1 text-sm font-bold">
                      {formatCurrency(repairAnalytics.summary.totalPartsCost)} / {formatCurrency(repairAnalytics.summary.totalLaborCost)}
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-muted-foreground">{t("pricing.estimatedProfit")}</p>
                    <p className="mt-1 text-lg font-bold text-emerald-600">
                      {formatCurrency(repairAnalytics.summary.totalEstimatedProfit)} ({repairAnalytics.summary.profitMarginPct}%)
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-muted-foreground">{t("reports.warrantyReRepairs")}</p>
                    <p className="mt-1 text-lg font-bold text-amber-600">
                      {repairAnalytics.summary.warrantyRepairsCount} / {repairAnalytics.summary.reRepairsCount} ({repairAnalytics.summary.reRepairRatePct}%)
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  {/* Top Recurring Faults */}
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold">{t("reports.topFaults")}</h3>
                    {(repairAnalytics.topFaults ?? []).length === 0 ? (
                      <p className="text-xs text-muted-foreground">{t("common.noData")}</p>
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{t("repairs.device")}</TableHead>
                            <TableHead>{t("repairs.issue")}</TableHead>
                            <TableHead className="text-end">{t("common.count")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {(repairAnalytics.topFaults as { brand: string; model: string; issue: string; count: number }[]).map((f, idx) => (
                            <TableRow key={idx}>
                              <TableCell className="text-xs font-medium">{f.brand} {f.model}</TableCell>
                              <TableCell className="text-xs">{f.issue}</TableCell>
                              <TableCell className="text-end text-xs font-bold">{f.count}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </div>

                  {/* Technician Performance */}
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold">{t("reports.technicianMetrics")}</h3>
                    {(repairAnalytics.technicians ?? []).length === 0 ? (
                      <p className="text-xs text-muted-foreground">{t("common.noData")}</p>
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{t("repairs.assigned")}</TableHead>
                            <TableHead>{t("common.count")}</TableHead>
                            <TableHead>{t("pricing.estimatedProfit")}</TableHead>
                            <TableHead>{t("reports.reRepairsShort")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {(repairAnalytics.technicians as { name: string; total: number; delivered: number; reRepairs: number; profit: number; avgHours: number | null }[]).map((tech) => (
                            <TableRow key={tech.name}>
                              <TableCell className="text-xs font-medium">{tech.name}</TableCell>
                              <TableCell className="text-xs">{tech.delivered}/{tech.total}</TableCell>
                              <TableCell className="text-xs font-semibold text-emerald-600">{formatCurrency(tech.profit)}</TableCell>
                              <TableCell className="text-xs">{tech.reRepairs}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
          {/* Dead Stock & Branch Performance */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-base">
                  {t("ai.deadStock")} ({data?.deadStockCount ?? 0})
                </CardTitle>
                <span className="text-xs font-semibold text-amber-600 tabular-nums" dir="ltr">
                  {formatCurrency(data?.deadStockCapital ?? 0)}
                </span>
              </CardHeader>
              <CardContent>
                {(data?.deadStock?.length ?? 0) === 0 ? (
                  <p className="text-xs text-muted-foreground">{t("common.noResults")}</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("inventory.product")}</TableHead>
                        <TableHead>{t("common.quantity")}</TableHead>
                        <TableHead className="text-end">{t("inventory.value")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(data.deadStock as { id: string; sku: string; name: string; quantity: number; stockValue: number }[]).slice(0, 8).map((p) => (
                        <TableRow key={p.id}>
                          <TableCell className="text-xs font-medium">
                            {p.name}
                            <span className="block text-[10px] text-muted-foreground tabular-nums" dir="ltr">{p.sku}</span>
                          </TableCell>
                          <TableCell className="text-xs tabular-nums">{p.quantity}</TableCell>
                          <TableCell className="text-end text-xs font-semibold tabular-nums" dir="ltr">
                            {formatCurrency(p.stockValue)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{t("saas.branches")}</CardTitle>
              </CardHeader>
              <CardContent>
                {(data?.branchPerformance?.length ?? 0) === 0 ? (
                  <p className="text-xs text-muted-foreground">{t("common.noResults")}</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("repairs.branch")}</TableHead>
                        <TableHead>{t("nav.sales")}</TableHead>
                        <TableHead>{t("nav.repairs")}</TableHead>
                        <TableHead className="text-end">{t("reports.totalRevenue")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(data.branchPerformance as { branch: string; salesCount: number; repairsCount: number; revenue: number }[]).map((b) => (
                        <TableRow key={b.branch}>
                          <TableCell className="text-xs font-medium">{b.branch}</TableCell>
                          <TableCell className="text-xs tabular-nums">{b.salesCount}</TableCell>
                          <TableCell className="text-xs tabular-nums">{b.repairsCount}</TableCell>
                          <TableCell className="text-end text-xs font-semibold tabular-nums" dir="ltr">
                            {formatCurrency(b.revenue)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}

      {/* Date-filtered CSV Exports */}
      {canExport && (
        <div className="no-print">
          <h2 className="mb-3 text-lg font-semibold">{t("reports.exportSection")}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {MODULES.map((m) => (
              <Card key={m.key}>
                <CardHeader className="flex flex-row items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
                    <FileSpreadsheet className="size-5" />
                  </span>
                  <CardTitle className="text-base">{t(m.titleKey)}</CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => download(m.key, "csv")}
                    disabled={loadingModule === `${m.key}:csv`}
                  >
                    <Download className="size-3.5" />
                    {loadingModule === `${m.key}:csv` ? t("common.loading") : "CSV"}
                  </Button>
                  <Button
                    size="sm"
                    className="w-full"
                    onClick={() => download(m.key, "xlsx")}
                    disabled={loadingModule === `${m.key}:xlsx`}
                  >
                    <FileSpreadsheet className="size-3.5" />
                    {loadingModule === `${m.key}:xlsx` ? t("common.loading") : "Excel (.xlsx)"}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      <ZReportDialog shiftId={zReportShiftId} onClose={() => setZReportShiftId(null)} />
      <ExecutiveReportDialog
        open={execReportOpen}
        onOpenChange={setExecReportOpen}
        from={from}
        to={to}
        reportData={data ?? null}
      />
    </div>
  );
}
