"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Barcode, Building2, CheckCircle2, Clock, Landmark, MessageCircle, Monitor, Package, Plus, ShieldCheck, ShoppingCart, Users, Wallet, Wrench } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PageHeader, Skeleton, StatCard } from "@/components/ui/misc";
import { RepairStatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePermission } from "@/hooks/use-permission";
import { useShopSettings } from "@/hooks/use-shop-settings";
import { useTenantContext } from "@/hooks/use-tenant-context";
import { useTranslation } from "@/hooks/use-translation";
import { buildWhatsAppUrl, formatCurrency, formatDate } from "@/lib/utils";

async function fetchStats() {
  const res = await fetch("/api/dashboard/stats");
  if (!res.ok) throw new Error("Failed to load stats");
  return res.json();
}

export default function DashboardPage() {
  const { t } = useTranslation();
  const { shopName } = useShopSettings();
  const { hasModule } = useTenantContext();
  const canCreateRepair = usePermission("repairs.create") && hasModule("repairs");
  const canCreateSale = usePermission("sales.create") && hasModule("pos");
  const canViewInventory = usePermission("inventory.view") && hasModule("inventory");
  const repairsEnabled = hasModule("repairs");
  const { data, isLoading, error } = useQuery({ queryKey: ["dashboard-stats"], queryFn: fetchStats });

  const [imeiOpen, setImeiOpen] = useState(false);
  const [imeiQuery, setImeiQuery] = useState("");
  const [imeiLoading, setImeiLoading] = useState(false);
  const [imeiResult, setImeiResult] = useState<{
    serial?: {
      imei: string;
      status: string;
      product?: { name: string; sku: string };
      sale?: { invoiceNumber: string; createdAt: string; customer?: { name: string; phone: string } };
      warrantyUntil?: string;
    } | null;
    repairs: { id: string; ticketNumber: string; brand: string; model: string; status: string; createdAt: string }[];
    tradeIns?: { id: string; referenceNumber: string; brand: string; model: string; sellerName: string; buyPrice: number; createdAt: string }[];
  } | null>(null);

  async function handleImeiLookup(e: React.FormEvent) {
    e.preventDefault();
    if (!imeiQuery.trim()) return;
    setImeiLoading(true);
    setImeiResult(null);
    try {
      const res = await fetch(`/api/serials/lookup?imei=${encodeURIComponent(imeiQuery.trim())}`);
      if (!res.ok) {
        toast.error(t("common.noResults"));
        return;
      }
      setImeiResult(await res.json());
    } finally {
      setImeiLoading(false);
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return <p className="text-destructive">{t("common.error")}</p>;
  }

  const maxStatus = Math.max(1, ...(data.repairsByStatus ?? []).map((s: { count: number }) => s.count));
  const revGrowth = typeof data.revenueGrowthPct === "number" ? data.revenueGrowthPct : null;

  return (
    <div>
      <PageHeader
        title={t("dashboard.title")}
        description={t("dashboard.subtitle")}
        action={
          <div className="flex flex-wrap gap-2">
            {canCreateRepair && (
              <Link href="/repairs">
                <Button size="sm">
                  <Plus className="size-4" />
                  {t("repairs.new")}
                </Button>
              </Link>
            )}
            {canCreateSale && (
              <Link href="/sales">
                <Button size="sm" variant={canCreateRepair ? "outline" : "default"}>
                  <ShoppingCart className="size-4" />
                  {t("nav.sales")}
                </Button>
              </Link>
            )}
            {canViewInventory && repairsEnabled && (
              <Button size="sm" variant="outline" onClick={() => setImeiOpen(true)}>
                <Barcode className="size-4" />
                {t("imei.lookup")}
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={t("dashboard.revenue")}
          value={formatCurrency(data.revenueMonth ?? 0)}
          icon={<Wallet className="size-4" />}
          trend={revGrowth !== null ? (revGrowth >= 0 ? "up" : "down") : "neutral"}
          hint={
            revGrowth !== null
              ? `${revGrowth >= 0 ? "+" : ""}${revGrowth}% · ${t("nav.sales")}: ${formatCurrency(data.posRevenueMonth ?? 0)}`
              : `${t("nav.sales")}: ${formatCurrency(data.posRevenueMonth ?? 0)}`
          }
        />
        {repairsEnabled ? (
          <StatCard
            title={t("dashboard.repairs")}
            value={data.activeRepairs ?? 0}
            icon={<Wrench className="size-4" />}
            hint={`${t("dashboard.pendingRepairs")}: ${data.pendingPickup ?? 0}`}
          />
        ) : (
          <StatCard
            title={t("treasury.totalBalance")}
            value={formatCurrency(data.treasuryLiquidity ?? 0)}
            icon={<Landmark className="size-4" />}
            hint={data.canViewDebts && data.customerReceivables ? `${t("repairs.balance")}: ${formatCurrency(data.customerReceivables)}` : undefined}
          />
        )}
        <StatCard
          title={t("dashboard.customers")}
          value={data.totalCustomers ?? 0}
          icon={<Users className="size-4" />}
        />
        <StatCard
          title={t("dashboard.lowStock")}
          value={data.lowStockCount ?? 0}
          icon={<AlertTriangle className="size-4" />}
          hint={data.expiringBatchesCount > 0 ? `${t("erp.batches")}: ${data.expiringBatchesCount}` : undefined}
          trend={(data.lowStockCount ?? 0) > 0 || (data.expiringBatchesCount ?? 0) > 0 ? "down" : "neutral"}
        />
      </div>

      {/* Actionable alerts: Overdue repairs & Low stock items */}
      {((data.overdueRepairs?.length ?? 0) > 0 || (data.lowStockItems?.length ?? 0) > 0) && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {(data.overdueRepairs?.length ?? 0) > 0 && (
            <Card className="border-amber-500/40">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="flex items-center gap-2 text-base text-amber-600">
                  <Clock className="size-4" />
                  {t("dashboard.overdueRepairs")} ({data.overdueRepairs.length})
                </CardTitle>
                <Link href="/repairs" className="text-xs text-primary hover:underline">
                  {t("dashboard.viewAll")}
                </Link>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {data.overdueRepairs.map(
                  (r: { id: string; ticketNumber: string; brand: string; model: string; dueDate: string; customer?: { name: string } }) => (
                    <Link
                      key={r.id}
                      href={`/repairs/${r.id}`}
                      className="flex items-center justify-between rounded-lg border p-2 hover:bg-accent/50"
                    >
                      <div>
                        <span className="font-mono text-xs font-semibold text-primary" dir="ltr">{r.ticketNumber}</span>
                        <span className="ms-2 text-xs">{r.brand} {r.model} — {r.customer?.name}</span>
                      </div>
                      <Badge variant="destructive">{formatDate(r.dueDate)}</Badge>
                    </Link>
                  )
                )}
              </CardContent>
            </Card>
          )}

          {(data.lowStockItems?.length ?? 0) > 0 && (
            <Card className="border-destructive/40">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="flex items-center gap-2 text-base text-destructive">
                  <Package className="size-4" />
                  {t("dashboard.lowStock")} ({data.lowStockCount})
                </CardTitle>
                <Link href="/purchase-orders" className="text-xs text-primary hover:underline">
                  {t("po.new")}
                </Link>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {data.lowStockItems.map((p: { id: string; sku: string; name: string; quantity: number; minQuantity: number }) => (
                  <Link
                    key={p.id}
                    href="/inventory"
                    className="flex items-center justify-between rounded-lg border p-2 hover:bg-accent/50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">{p.name}</p>
                      <p className="font-mono text-[10px] text-muted-foreground" dir="ltr">{p.sku}</p>
                    </div>
                    <Badge variant={p.quantity === 0 ? "destructive" : "warning"}>
                      {p.quantity} / {p.minQuantity}
                    </Badge>
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {data.canViewDebts && (data.overdueInstallments?.length ?? 0) > 0 && (
        <Card className="mt-4 border-amber-500/40">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-base text-amber-600">
              <Clock className="size-4" />
              {t("erp.installments")} ({data.overdueInstallmentsCount ?? data.overdueInstallments.length}) —{" "}
              <span className="tabular-nums">{formatCurrency(data.overdueInstallmentsAmount ?? 0)}</span>
            </CardTitle>
            <Link href="/sales" className="text-xs text-primary hover:underline">
              {t("dashboard.viewAll")}
            </Link>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-sm">
            {data.overdueInstallments.map(
              (inst: {
                id: string;
                installmentNo: number;
                amount: number;
                paidAmount: number;
                dueDate: string;
                sale?: { invoiceNumber: string; customer?: { name: string; phone?: string } | null } | null;
              }) => {
                const rem = Math.max(0, Number(inst.amount) - Number(inst.paidAmount));
                return (
                  <Link
                    key={inst.id}
                    href="/sales"
                    className="flex items-center justify-between rounded-lg border p-2.5 hover:bg-accent/50"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-primary" dir="ltr">
                        {inst.sale?.invoiceNumber ?? "—"} #{inst.installmentNo}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {inst.sale?.customer?.name ?? "—"} · {formatDate(inst.dueDate)}
                      </p>
                    </div>
                    <Badge variant="destructive" className="tabular-nums shrink-0">
                      {formatCurrency(rem)}
                    </Badge>
                  </Link>
                );
              },
            )}
          </CardContent>
        </Card>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t("dashboard.revenueChart")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.revenueByDay ?? []}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                  <XAxis dataKey="day" fontSize={12} />
                  <YAxis fontSize={12} width={60} />
                  <Tooltip formatter={(v) => formatCurrency(Number(v))} />
                  <Area type="monotone" dataKey="total" stroke="#6d28d9" fill="#6d28d9" fillOpacity={0.2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("dashboard.repairsByStatus")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {(data.repairsByStatus ?? []).map((s: { status: string; count: number }) => (
              <div key={s.status} className="space-y-1">
                <div className="flex items-center justify-between text-sm">
                  <RepairStatusBadge status={s.status} />
                  <span className="font-semibold">{s.count}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-200"
                    style={{ width: `${(s.count / maxStatus) * 100}%` }}
                  />
                </div>
              </div>
            ))}
            {(!data.repairsByStatus || data.repairsByStatus.length === 0) && (
              <p className="text-sm text-muted-foreground">{t("common.noResults")}</p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>{t("dashboard.recentRepairs")}</CardTitle>
            <Link href="/repairs" className="text-sm text-primary hover:underline">
              {t("dashboard.viewAll")}
            </Link>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("repairs.ticket")}</TableHead>
                  <TableHead>{t("repairs.device")}</TableHead>
                  <TableHead>{t("common.status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data.recentRepairs ?? []).map((r: { id: string; ticketNumber: string; brand: string; model: string; status: string }) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link href={`/repairs/${r.id}`} className="font-mono text-xs text-primary hover:underline">
                        {r.ticketNumber}
                      </Link>
                    </TableCell>
                    <TableCell className="text-xs">
                      {r.brand} {r.model}
                    </TableCell>
                    <TableCell>
                      <RepairStatusBadge status={r.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>{t("dashboard.recentSales")}</CardTitle>
            <Link href="/sales" className="text-sm text-primary hover:underline">
              {t("dashboard.viewAll")}
            </Link>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("sales.invoice")}</TableHead>
                  <TableHead>{t("common.date")}</TableHead>
                  <TableHead>{t("common.total")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data.recentSales ?? []).map((s: { id: string; invoiceNumber: string; createdAt: string; total: number }) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-mono text-xs">{s.invoiceNumber}</TableCell>
                    <TableCell className="text-xs">{formatDate(s.createdAt)}</TableCell>
                    <TableCell className="font-semibold">{formatCurrency(s.total)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {data.canViewProfits !== false && (
          <StatCard
            title={t("reports.cogs")}
            value={formatCurrency(data.cogsMonth ?? 0)}
            icon={<Package className="size-4" />}
            hint={`${t("reports.grossProfit")}: ${formatCurrency(data.grossProfit ?? 0)}`}
          />
        )}
        <StatCard
          title={t("dashboard.expenses")}
          value={formatCurrency(data.expensesMonth ?? 0)}
          icon={<Monitor className="size-4" />}
        />
        {data.canViewProfits !== false && (
          <StatCard
            title={t("dashboard.profit")}
            value={formatCurrency(data.profit ?? 0)}
            icon={<Wallet className="size-4" />}
            trend={(data.profit ?? 0) >= 0 ? "up" : "down"}
          />
        )}
        {data.canViewDebts !== false && (
          <StatCard
            title={t("suppliers.balance")}
            value={formatCurrency(data.supplierPayables ?? 0)}
            icon={<Clock className="size-4" />}
            trend={(data.supplierPayables ?? 0) > 0 ? "down" : "neutral"}
          />
        )}
      </div>

      {/* Branch & Employee Performance */}
      {((data.branchPerformance?.length ?? 0) > 0 || (data.employeePerformance?.length ?? 0) > 0) && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {(data.branchPerformance?.length ?? 0) > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Building2 className="size-4 text-primary" />
                  {t("saas.branches")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {(data.branchPerformance as { branch: string; salesCount: number; repairCount: number; revenue: number }[]).map((b) => (
                  <div key={b.branch} className="flex items-center justify-between border-b border-border/60 py-2 last:border-0">
                    <div>
                      <p className="font-medium">{b.branch}</p>
                      <p className="text-xs text-muted-foreground">
                        {t("nav.sales")}: {b.salesCount} · {t("nav.repairs")}: {b.repairCount}
                      </p>
                    </div>
                    <span className="font-semibold tabular-nums" dir="ltr">{formatCurrency(b.revenue)}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
          {(data.employeePerformance?.length ?? 0) > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Users className="size-4 text-primary" />
                  {t("nav.users")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {(data.employeePerformance as { name: string; orders: number; revenue: number }[]).map((emp) => (
                  <div key={emp.name} className="flex items-center justify-between border-b border-border/60 py-2 last:border-0">
                    <div>
                      <p className="font-medium">{emp.name}</p>
                      <p className="text-xs text-muted-foreground">{emp.orders} {t("nav.sales")}</p>
                    </div>
                    <span className="font-semibold tabular-nums" dir="ltr">{formatCurrency(emp.revenue)}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {(data.readyRepairs?.length ?? 0) > 0 && (
        <Card className="mt-4 border-emerald-500/40">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-base text-emerald-600">
              <CheckCircle2 className="size-4" />
              {t("dashboard.readyForPickup")} ({data.readyRepairs.length})
            </CardTitle>
            <Link href="/repairs" className="text-xs text-primary hover:underline">
              {t("dashboard.viewAll")}
            </Link>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 text-sm">
            {data.readyRepairs.map(
              (r: {
                id: string;
                ticketNumber: string;
                brand: string;
                model: string;
                finalCost: number;
                estimatedCost: number;
                paidAmount: number;
                deposit: number;
                customer?: { name: string; phone?: string };
              }) => {
                const bill = Number(r.finalCost) || Number(r.estimatedCost) || 0;
                const paid = Math.max(Number(r.paidAmount ?? 0), Number(r.deposit ?? 0));
                const balance = Math.max(0, bill - paid);
                const waUrl = buildWhatsAppUrl(
                  r.customer?.phone,
                  `${shopName}\n${t("dashboard.readyPickupMsg")} ${r.brand} ${r.model} (${r.ticketNumber})\n${t("repairs.balance")}: ${formatCurrency(balance)}`
                );
                return (
                  <div key={r.id} className="flex items-center justify-between gap-2 rounded-lg border p-2">
                    <Link href={`/repairs/${r.id}`} className="min-w-0 flex-1 hover:underline">
                      <span className="font-mono text-xs font-semibold text-primary" dir="ltr">
                        {r.ticketNumber}
                      </span>
                      <span className="ms-2 truncate text-xs">
                        {r.brand} {r.model} — {r.customer?.name}
                      </span>
                      {balance > 0 && (
                        <span className="block text-[11px] text-amber-600">
                          {t("repairs.balance")}: {formatCurrency(balance)}
                        </span>
                      )}
                    </Link>
                    {waUrl && (
                      <a href={waUrl} target="_blank" rel="noreferrer" title={t("dashboard.notifyCustomer")}>
                        <Button size="icon-sm" variant="outline" type="button">
                          <MessageCircle className="size-4 text-emerald-600" />
                        </Button>
                      </a>
                    )}
                  </div>
                );
              }
            )}
          </CardContent>
        </Card>
      )}

      {((data.waitingPartsRepairs?.length ?? 0) > 0 || (data.expiringWarranties?.length ?? 0) > 0) && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {(data.waitingPartsRepairs?.length ?? 0) > 0 && (
            <Card className="border-orange-500/40">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="flex items-center gap-2 text-base text-orange-600">
                  <Package className="size-4" />
                  {t("status.WAITING_PARTS")} ({data.waitingPartsRepairs.length})
                </CardTitle>
                <Link href="/repairs" className="text-xs text-primary hover:underline">
                  {t("dashboard.viewAll")}
                </Link>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {data.waitingPartsRepairs.map(
                  (r: { id: string; ticketNumber: string; brand: string; model: string; customer?: { name: string } }) => (
                    <Link
                      key={r.id}
                      href={`/repairs/${r.id}?tab=parts`}
                      className="flex items-center justify-between rounded-lg border p-2 hover:bg-accent/50"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-xs font-semibold text-primary" dir="ltr">{r.ticketNumber}</span>
                        <span className="ms-2 text-xs">{r.brand} {r.model} — {r.customer?.name}</span>
                      </div>
                      <Badge variant="warning">{t("status.WAITING_PARTS")}</Badge>
                    </Link>
                  )
                )}
              </CardContent>
            </Card>
          )}

          {(data.expiringWarranties?.length ?? 0) > 0 && (
            <Card className="border-sky-500/40">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="flex items-center gap-2 text-base text-sky-600">
                  <Clock className="size-4" />
                  {t("dashboard.expiringWarranties")} ({data.expiringWarranties.length})
                </CardTitle>
                <Link href="/repairs" className="text-xs text-primary hover:underline">
                  {t("dashboard.viewAll")}
                </Link>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {data.expiringWarranties.map(
                  (w: {
                    id: string;
                    repairId: string;
                    endsAt: string;
                    repair?: { ticketNumber?: string; brand?: string; model?: string; customer?: { name: string } | null } | null;
                  }) => (
                    <Link
                      key={w.id}
                      href={`/repairs/${w.repairId}?tab=warranty`}
                      className="flex items-center justify-between rounded-lg border p-2 hover:bg-accent/50"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-xs font-semibold text-primary" dir="ltr">
                          {w.repair?.ticketNumber ?? w.repairId}
                        </span>
                        <span className="ms-2 text-xs">
                          {w.repair?.brand} {w.repair?.model} — {w.repair?.customer?.name}
                        </span>
                      </div>
                      <Badge variant="info">{formatDate(w.endsAt)}</Badge>
                    </Link>
                  )
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {(data.pendingQuotes?.length ?? 0) > 0 && (
        <Card className="mt-4 border-primary/40">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-base text-primary">
              <Wrench className="size-4" />
              {t("quote.PENDING")} ({data.pendingQuotes.length})
            </CardTitle>
            <Link href="/repairs" className="text-xs text-primary hover:underline">
              {t("dashboard.viewAll")}
            </Link>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 text-sm">
            {data.pendingQuotes.map(
              (r: { id: string; ticketNumber: string; brand: string; model: string; estimatedCost: number; customer?: { name: string } }) => (
                <Link
                  key={r.id}
                  href={`/repairs/${r.id}`}
                  className="flex items-center justify-between rounded-lg border p-2 hover:bg-accent/50"
                >
                  <div>
                    <span className="font-mono text-xs font-semibold text-primary" dir="ltr">{r.ticketNumber}</span>
                    <span className="ms-2 text-xs">{r.brand} {r.model} — {r.customer?.name}</span>
                  </div>
                  <Badge variant="warning">{formatCurrency(r.estimatedCost)}</Badge>
                </Link>
              )
            )}
          </CardContent>
        </Card>
      )}

      {/* IMEI / Warranty Lookup dialog */}
      <Dialog open={imeiOpen} onOpenChange={setImeiOpen}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Barcode className="size-4" />
            {t("imei.lookup")}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleImeiLookup} className="flex gap-2">
          <Input
            value={imeiQuery}
            onChange={(e) => setImeiQuery(e.target.value)}
            placeholder="IMEI / Serial Number"
            dir="ltr"
            className="font-mono"
            required
          />
          <Button type="submit" disabled={imeiLoading}>
            {imeiLoading ? t("common.loading") : t("common.search")}
          </Button>
        </form>
        {imeiResult && (
          <div className="mt-3 space-y-3 text-sm">
            {imeiResult.serial && (
              <div className="rounded-lg border p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold" dir="ltr">{imeiResult.serial.imei}</span>
                  <Badge variant={imeiResult.serial.status === "IN_STOCK" ? "success" : "secondary"}>
                    {imeiResult.serial.status}
                  </Badge>
                </div>
                {imeiResult.serial.product && (
                  <p className="text-xs">{imeiResult.serial.product.name} ({imeiResult.serial.product.sku})</p>
                )}
                {imeiResult.serial.sale && (
                  <p className="text-xs text-muted-foreground">
                    {t("sales.invoice")}: <span className="font-mono">{imeiResult.serial.sale.invoiceNumber}</span> —{" "}
                    {formatDate(imeiResult.serial.sale.createdAt)}
                    {imeiResult.serial.sale.customer ? ` (${imeiResult.serial.sale.customer.name})` : ""}
                  </p>
                )}
                {imeiResult.serial.warrantyUntil && (() => {
                  const active = new Date(imeiResult.serial.warrantyUntil).getTime() >= Date.now();
                  return (
                    <div className="pt-1">
                      <Badge variant={active ? "success" : "destructive"}>
                        <ShieldCheck className="me-1 size-3" />
                        {active ? t("tracking.warrantyActive") : t("tracking.warrantyExpired")} —{" "}
                        {t("tracking.validUntil")} {formatDate(imeiResult.serial.warrantyUntil)}
                      </Badge>
                    </div>
                  );
                })()}
              </div>
            )}
            {(imeiResult.tradeIns?.length ?? 0) > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">{t("nav.tradeIns")}</p>
                {(imeiResult.tradeIns ?? []).map((ti) => (
                  <Link
                    key={ti.id}
                    href="/trade-ins"
                    onClick={() => setImeiOpen(false)}
                    className="flex items-center justify-between rounded-lg border p-2 hover:bg-accent"
                  >
                    <div>
                      <span className="font-mono text-xs text-primary" dir="ltr">{ti.referenceNumber}</span>
                      <span className="ms-2 text-xs">{ti.brand} {ti.model} — {ti.sellerName}</span>
                    </div>
                    <Badge variant="secondary">{formatCurrency(ti.buyPrice)}</Badge>
                  </Link>
                ))}
              </div>
            )}
            {imeiResult.repairs.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">{t("nav.repairs")}</p>
                {imeiResult.repairs.map((r) => (
                  <Link
                    key={r.id}
                    href={`/repairs/${r.id}`}
                    onClick={() => setImeiOpen(false)}
                    className="flex items-center justify-between rounded-lg border p-2 hover:bg-accent"
                  >
                    <span className="font-mono text-xs text-primary" dir="ltr">{r.ticketNumber}</span>
                    <span className="text-xs">{r.brand} {r.model}</span>
                    <RepairStatusBadge status={r.status} />
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}
