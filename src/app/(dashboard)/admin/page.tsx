"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CheckCircle2, Clock, Crown, Save, ShieldCheck, Sliders, Store, Wallet, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { PageHeader, Skeleton, StatCard } from "@/components/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTranslation } from "@/hooks/use-translation";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils";

interface TenantAdminRow {
  id: string;
  slug: string;
  name: string;
  city?: string | null;
  phone?: string | null;
  planCode: string;
  subscriptionStatus: string;
  currentPeriodEnd?: string | null;
  trialEndsAt?: string | null;
  active: boolean;
  createdAt: string;
  counts: { users: number; branches: number; repairs: number };
}

interface PendingInvoiceRow {
  id: string;
  invoiceNumber: string;
  planCode: string;
  billingCycle: string;
  amount: number;
  paymentMethod: string;
  status: string;
  proofReference?: string | null;
  proofNote?: string | null;
  createdAt: string;
  tenant?: { id: string; name: string; slug: string } | null;
}

interface AdminPlanRow {
  code: string;
  tierAlias: string;
  monthlyPriceDzd: number;
  yearlyPriceDzd: number;
  trialDays: number;
  maxBranches: number | null;
  maxUsers: number | null;
  maxMonthlyRepairs: number | null;
}

export default function SuperAdminPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [planDrafts, setPlanDrafts] = useState<Record<string, Partial<AdminPlanRow>>>({});
  const [savingPlan, setSavingPlan] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-tenants"],
    queryFn: async () => {
      const res = await fetch("/api/admin/tenants");
      if (!res.ok) throw new Error("forbidden");
      return res.json();
    },
  });

  const { data: plansData } = useQuery({
    queryKey: ["admin-plans"],
    queryFn: async () => {
      const res = await fetch("/api/admin/plans");
      if (!res.ok) return { plans: [] };
      return res.json() as Promise<{ plans: AdminPlanRow[] }>;
    },
  });

  async function savePlanConfig(plan: AdminPlanRow) {
    const draft = { ...plan, ...(planDrafts[plan.code] ?? {}) };
    setSavingPlan(plan.code);
    try {
      const res = await fetch("/api/admin/plans", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: plan.code,
          monthlyPriceDzd: Number(draft.monthlyPriceDzd),
          yearlyPriceDzd: Number(draft.yearlyPriceDzd),
          trialDays: Number(draft.trialDays),
          maxBranches: draft.maxBranches === null || String(draft.maxBranches) === "" ? null : Number(draft.maxBranches),
          maxUsers: draft.maxUsers === null || String(draft.maxUsers) === "" ? null : Number(draft.maxUsers),
          maxMonthlyRepairs:
            draft.maxMonthlyRepairs === null || String(draft.maxMonthlyRepairs) === ""
              ? null
              : Number(draft.maxMonthlyRepairs),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || t("common.error"));
        return;
      }
      toast.success(t("common.saved"));
      setPlanDrafts((prev) => {
        const next = { ...prev };
        delete next[plan.code];
        return next;
      });
      queryClient.invalidateQueries({ queryKey: ["admin-plans"] });
    } finally {
      setSavingPlan(null);
    }
  }

  async function updateTenant(tenantId: string, body: Record<string, unknown>) {
    const res = await fetch("/api/admin/tenants", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenantId, ...body }),
    });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.saved"));
    queryClient.invalidateQueries({ queryKey: ["admin-tenants"] });
  }

  async function reviewInvoice(id: string, action: "approve" | "reject") {
    const res = await fetch(`/api/admin/invoices/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.saved"));
    queryClient.invalidateQueries({ queryKey: ["admin-tenants"] });
  }

  if (isLoading) return <Skeleton className="h-72" />;
  if (error) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-destructive">{t("errors.403")}</CardContent>
      </Card>
    );
  }

  const kpis = data?.kpis;
  const tenants: TenantAdminRow[] = (data?.tenants ?? []).filter((tn: TenantAdminRow) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return tn.name.toLowerCase().includes(q) || tn.slug.toLowerCase().includes(q) || (tn.city ?? "").toLowerCase().includes(q);
  });
  const pendingInvoices: PendingInvoiceRow[] = (data?.invoices ?? []).filter(
    (inv: PendingInvoiceRow) => inv.status === "PENDING",
  );
  const plans: AdminPlanRow[] = plansData?.plans ?? [];

  async function runMaintenance() {
    const res = await fetch("/api/cron/maintenance", { method: "POST" });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    const s = d.summary;
    toast.success(t("common.success"), {
      description: `Quotes expired: ${s?.expiredQuotes ?? 0} · Alerts: ${s?.alertsCreated ?? 0} · Past-due: ${s?.pastDueTenants ?? 0}`,
    });
    queryClient.invalidateQueries({ queryKey: ["admin-tenants"] });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("saas.adminTitle")}
        description={t("saas.adminSubtitle")}
        action={
          <Button size="sm" variant="outline" onClick={runMaintenance}>
            <Clock className="size-4" />
            Cron Maintenance
          </Button>
        }
      />

      {/* SaaS Executive KPIs */}
      {kpis && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard title={t("saas.totalShops")} value={kpis.totalTenants} icon={<Store className="size-4" />} />
          <StatCard
            title={t("saas.activeSubs")}
            value={kpis.activeTenants}
            icon={<ShieldCheck className="size-4" />}
            hint={`Trial: ${kpis.trialTenants} | Suspended: ${kpis.suspendedTenants}`}
          />
          <StatCard title="MRR" value={formatCurrency(kpis.mrrDzd)} icon={<Wallet className="size-4" />} trend="up" />
          <StatCard
            title={t("saas.pendingProofs")}
            value={kpis.pendingInvoicesCount}
            icon={<Clock className="size-4" />}
            trend={kpis.pendingInvoicesCount > 0 ? "down" : "neutral"}
          />
        </div>
      )}

      {/* Pending BaridiMob / CCP Invoices Review Queue */}
      {pendingInvoices.length > 0 && (
        <Card className="border-amber-500/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base text-amber-600">
              <Clock className="size-4" />
              {t("saas.pendingProofs")} ({pendingInvoices.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("sales.invoice")}</TableHead>
                  <TableHead>{t("settings.shopName")}</TableHead>
                  <TableHead>{t("saas.plan")}</TableHead>
                  <TableHead>{t("expense.amount")}</TableHead>
                  <TableHead>{t("saas.transferRef")}</TableHead>
                  <TableHead>{t("common.date")}</TableHead>
                  <TableHead>{t("common.actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pendingInvoices.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell className="font-mono text-xs" dir="ltr">{inv.invoiceNumber}</TableCell>
                    <TableCell className="text-xs font-medium">{inv.tenant?.name ?? "—"}</TableCell>
                    <TableCell className="text-xs font-semibold">{inv.planCode} ({inv.billingCycle})</TableCell>
                    <TableCell className="text-xs font-bold tabular-nums">{formatCurrency(inv.amount)}</TableCell>
                    <TableCell className="font-mono text-xs" dir="ltr">
                      {inv.paymentMethod.toUpperCase()} · {inv.proofReference ?? "—"}
                    </TableCell>
                    <TableCell className="text-xs">{formatDateTime(inv.createdAt)}</TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        <Button size="sm" onClick={() => reviewInvoice(inv.id, "approve")}>
                          <CheckCircle2 className="size-3.5" />
                          {t("saas.approve")}
                        </Button>
                        <Button size="sm" variant="destructive" onClick={() => reviewInvoice(inv.id, "reject")}>
                          <XCircle className="size-3.5" />
                          {t("saas.reject")}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Dynamic SaaS Plans Pricing, Trial & Quotas Editor */}
      {plans.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sliders className="size-4 text-primary" />
              إدارة الخطط والأسعار والحدود
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("saas.plan")}</TableHead>
                  <TableHead>شهري (DZD)</TableHead>
                  <TableHead>سنوي (DZD)</TableHead>
                  <TableHead>أيام التجربة</TableHead>
                  <TableHead>حد الفروع</TableHead>
                  <TableHead>حد المستخدمين</TableHead>
                  <TableHead>{t("common.actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {plans.map((p) => {
                  const merged = { ...p, ...(planDrafts[p.code] ?? {}) };
                  const setField = (k: keyof AdminPlanRow, v: number | null) =>
                    setPlanDrafts((prev) => ({
                      ...prev,
                      [p.code]: { ...(prev[p.code] ?? {}), [k]: v },
                    }));
                  return (
                    <TableRow key={p.code}>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="outline">{p.tierAlias}</Badge>
                          <span className="font-mono text-xs text-muted-foreground">{p.code}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          dir="ltr"
                          className="h-8 w-28 tabular-nums text-xs"
                          value={merged.monthlyPriceDzd}
                          onChange={(e) => setField("monthlyPriceDzd", Math.max(0, Number(e.target.value) || 0))}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          dir="ltr"
                          className="h-8 w-28 tabular-nums text-xs"
                          value={merged.yearlyPriceDzd}
                          onChange={(e) => setField("yearlyPriceDzd", Math.max(0, Number(e.target.value) || 0))}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          max="90"
                          dir="ltr"
                          className="h-8 w-20 tabular-nums text-xs"
                          value={merged.trialDays}
                          onChange={(e) => setField("trialDays", Math.max(0, Math.min(90, Number(e.target.value) || 0)))}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="1"
                          dir="ltr"
                          placeholder="∞"
                          className="h-8 w-20 tabular-nums text-xs"
                          value={merged.maxBranches ?? ""}
                          onChange={(e) => setField("maxBranches", e.target.value === "" ? null : Number(e.target.value))}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="1"
                          dir="ltr"
                          placeholder="∞"
                          className="h-8 w-20 tabular-nums text-xs"
                          value={merged.maxUsers ?? ""}
                          onChange={(e) => setField("maxUsers", e.target.value === "" ? null : Number(e.target.value))}
                        />
                      </TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={savingPlan === p.code}
                          onClick={() => savePlanConfig(p)}
                        >
                          <Save className="size-3.5" />
                          {t("common.save")}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Tenants Directory */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Crown className="size-4 text-primary" />
            {t("saas.tenantsDirectory")} ({tenants.length})
          </CardTitle>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("common.search")}
            className="w-60"
          />
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("settings.shopName")}</TableHead>
                <TableHead>{t("saas.plan")}</TableHead>
                <TableHead>{t("common.status")}</TableHead>
                <TableHead>{t("saas.usage")}</TableHead>
                <TableHead>{t("saas.expires")}</TableHead>
                <TableHead>{t("common.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tenants.map((tn) => (
                <TableRow key={tn.id}>
                  <TableCell>
                    <p className="font-semibold text-xs">{tn.name}</p>
                    <p className="font-mono text-[11px] text-muted-foreground" dir="ltr">
                      /{tn.slug} {tn.city ? `· ${tn.city}` : ""}
                    </p>
                  </TableCell>
                  <TableCell>
                    <Select
                      value={tn.planCode}
                      onChange={(e) => updateTenant(tn.id, { planCode: e.target.value })}
                      className="h-8 w-28 text-xs"
                    >
                      <option value="STARTER">STARTER</option>
                      <option value="PRO">PRO</option>
                      <option value="BUSINESS">BUSINESS</option>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <Badge variant={tn.subscriptionStatus === "ACTIVE" ? "success" : tn.subscriptionStatus === "TRIAL" ? "warning" : "destructive"}>
                      {tn.subscriptionStatus}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Building2 className="size-3" /> {tn.counts.branches} · {tn.counts.users}u · {tn.counts.repairs}r
                    </span>
                  </TableCell>
                  <TableCell className="text-xs">
                    {tn.currentPeriodEnd ? formatDate(tn.currentPeriodEnd) : tn.trialEndsAt ? formatDate(tn.trialEndsAt) : "—"}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <Button size="sm" variant="outline" onClick={() => updateTenant(tn.id, { extendDays: 30 })}>
                        +30d
                      </Button>
                      <Button
                        size="sm"
                        variant={tn.active ? "destructive" : "default"}
                        onClick={() => updateTenant(tn.id, { active: !tn.active, subscriptionStatus: tn.active ? "SUSPENDED" : "ACTIVE" })}
                      >
                        {tn.active ? t("users.deactivate") : t("users.activate")}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
