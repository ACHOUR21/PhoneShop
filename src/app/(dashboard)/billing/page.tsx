"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CheckCircle2,
  Copy,
  CreditCard,
  Crown,
  ExternalLink,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { PageHeader, Skeleton } from "@/components/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import type { BillingCycle, PlanCode, SaasPlanDefinition } from "@/lib/saas-plans";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils";

interface BranchRow {
  id: string;
  name: string;
  code: string;
  phone?: string | null;
  city?: string | null;
  address?: string | null;
  isDefault: boolean;
  active: boolean;
}

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  planCode: string;
  billingCycle: string;
  amount: number;
  paymentMethod: string;
  status: string;
  proofReference?: string | null;
  createdAt: string;
  paidAt?: string | null;
}

function QuotaBar({ label, used, max }: { label: string; used: number; max: number | null }) {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 20;
  const nearLimit = max !== null && used >= max;
  return (
    <div className="space-y-1.5 rounded-lg border bg-card p-3">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-muted-foreground">{label}</span>
        <span className={`font-mono font-bold ${nearLimit ? "text-destructive" : ""}`}>
          {used} / {max === null ? "∞" : max}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full rounded-full transition-all ${nearLimit ? "bg-destructive" : "bg-primary"}`}
          style={{ width: `${max === null ? 15 : pct}%` }}
        />
      </div>
    </div>
  );
}

export default function BillingPage() {
  const { t } = useTranslation();
  const canManage = usePermission("settings.manage");
  const queryClient = useQueryClient();

  const [cycle, setCycle] = useState<BillingCycle>("MONTHLY");
  const [upgradePlan, setUpgradePlan] = useState<PlanCode | null>(null);
  const [payMethod, setPayMethod] = useState<"baridimob" | "ccp" | "chargily">("baridimob");
  const [proofRef, setProofRef] = useState("");
  const [proofNote, setProofNote] = useState("");
  const [submittingUpgrade, setSubmittingUpgrade] = useState(false);

  const [branchDialogOpen, setBranchDialogOpen] = useState(false);
  const [branchForm, setBranchForm] = useState({ name: "", code: "", phone: "", city: "", address: "" });
  const [savingBranch, setSavingBranch] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["billing-overview"],
    queryFn: async () => {
      const res = await fetch("/api/billing");
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  const tenant = data?.tenant;
  const plan: SaasPlanDefinition | undefined = data?.plan;
  const usage = data?.usage;
  const plans: SaasPlanDefinition[] = data?.plans ?? [];
  const invoices: InvoiceRow[] = data?.invoices ?? [];
  const branches: BranchRow[] = data?.branches ?? [];
  const gateways = data?.paymentGateways;
  const isReadOnly: boolean = Boolean(data?.isReadOnly);
  const daysRemaining: number | null = data?.daysRemaining ?? null;

  const whiteLabelUrl =
    typeof window !== "undefined" && tenant?.slug
      ? `${window.location.origin}/tracking?shop=${tenant.slug}`
      : `/tracking?shop=${tenant?.slug ?? "main-shop"}`;

  function copyTrackingLink() {
    navigator.clipboard?.writeText(whiteLabelUrl);
    toast.success(t("common.saved"), { description: whiteLabelUrl });
  }

  async function handleSubmitUpgrade(e: React.FormEvent) {
    e.preventDefault();
    if (!upgradePlan) return;
    setSubmittingUpgrade(true);
    try {
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planCode: upgradePlan,
          billingCycle: cycle,
          paymentMethod: payMethod,
          proofReference: proofRef.trim() || undefined,
          proofNote: proofNote.trim() || undefined,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      if (d.checkoutUrl) {
        window.location.href = d.checkoutUrl;
        return;
      }
      toast.success(t("saas.invoiceSubmitted"));
      setUpgradePlan(null);
      setProofRef("");
      setProofNote("");
      queryClient.invalidateQueries({ queryKey: ["billing-overview"] });
    } finally {
      setSubmittingUpgrade(false);
    }
  }

  async function handleAddBranch(e: React.FormEvent) {
    e.preventDefault();
    setSavingBranch(true);
    try {
      const res = await fetch("/api/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(branchForm),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("common.saved"));
      setBranchDialogOpen(false);
      setBranchForm({ name: "", code: "", phone: "", city: "", address: "" });
      queryClient.invalidateQueries({ queryKey: ["billing-overview"] });
    } finally {
      setSavingBranch(false);
    }
  }

  async function handleBranchAction(id: string, body?: Record<string, unknown>, method: "PATCH" | "DELETE" = "PATCH") {
    const res = await fetch(`/api/branches/${id}`, {
      method,
      headers: method === "PATCH" ? { "Content-Type": "application/json" } : undefined,
      body: method === "PATCH" ? JSON.stringify(body) : undefined,
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    queryClient.invalidateQueries({ queryKey: ["billing-overview"] });
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t("saas.billingTitle")} description={t("saas.billingSubtitle")} />

      {isReadOnly && (
        <div className="flex items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          <ShieldAlert className="size-5 shrink-0" />
          <span>{t("saas.readOnlyWarning")}</span>
        </div>
      )}

      {/* Current Subscription & White-Label Tracking Banner */}
      {tenant && plan && (
        <Card className="border-primary/30 bg-gradient-to-br from-primary/5 via-background to-background">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Crown className="size-5 text-primary" />
                <h2 className="text-lg font-bold">{tenant.name}</h2>
                <Badge variant="default">{plan.tier} · {plan.code}</Badge>
                <Badge variant={tenant.subscriptionStatus === "ACTIVE" ? "success" : tenant.subscriptionStatus === "TRIAL" ? "warning" : "destructive"}>
                  {tenant.subscriptionStatus}
                </Badge>
                {daysRemaining !== null && (
                  <span className="text-xs text-muted-foreground">
                    ({daysRemaining} {t("common.days")})
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {t("saas.whiteLabelTracking")}:{" "}
                <span className="font-mono text-primary" dir="ltr">
                  {whiteLabelUrl}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={copyTrackingLink}>
                <Copy className="size-4" />
                {t("saas.copyTrackingLink")}
              </Button>
              <a href={whiteLabelUrl} target="_blank" rel="noreferrer">
                <Button size="sm" variant="outline">
                  <ExternalLink className="size-4" />
                  {t("nav.tracking")}
                </Button>
              </a>
              <a href={`/shop/${tenant.slug}`} target="_blank" rel="noreferrer">
                <Button size="sm" variant="outline">
                  <ExternalLink className="size-4" />
                  /shop/{tenant.slug}
                </Button>
              </a>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Usage Quotas */}
      {usage && plan && (
        <div className="grid gap-3 sm:grid-cols-3">
          <QuotaBar label={t("saas.branches")} used={usage.branchesCount} max={plan.maxBranches} />
          <QuotaBar label={t("nav.users")} used={usage.usersCount} max={plan.maxUsers} />
          <QuotaBar label={t("saas.monthlyRepairs")} used={usage.monthlyRepairsCount} max={plan.maxMonthlyRepairs} />
        </div>
      )}

      {/* Multi-Branch Management */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Building2 className="size-4 text-primary" />
              {t("saas.branches")} ({branches.length})
            </CardTitle>
            <CardDescription>{t("saas.branchesDesc")}</CardDescription>
          </div>
          {canManage && (
            <Button size="sm" onClick={() => setBranchDialogOpen(true)}>
              <Plus className="size-4" />
              {t("saas.addBranch")}
            </Button>
          )}
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("common.name")}</TableHead>
                <TableHead>Code</TableHead>
                <TableHead>{t("common.city")}</TableHead>
                <TableHead>{t("common.phone")}</TableHead>
                <TableHead>{t("common.status")}</TableHead>
                {canManage && <TableHead>{t("common.actions")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {branches.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="font-medium">
                    {b.name} {b.isDefault && <Badge variant="info" className="ms-1 text-[10px]">Default</Badge>}
                  </TableCell>
                  <TableCell className="font-mono text-xs" dir="ltr">{b.code}</TableCell>
                  <TableCell className="text-xs">{b.city || "—"}</TableCell>
                  <TableCell className="font-mono text-xs" dir="ltr">{b.phone || "—"}</TableCell>
                  <TableCell>
                    <Badge variant={b.active ? "success" : "secondary"}>
                      {b.active ? t("users.active") : t("users.inactive")}
                    </Badge>
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <div className="flex gap-1">
                        {!b.isDefault && (
                          <Button size="sm" variant="outline" onClick={() => handleBranchAction(b.id, { isDefault: true })}>
                            {t("saas.setDefault")}
                          </Button>
                        )}
                        {!b.isDefault && (
                          <Button size="icon-sm" variant="ghost" onClick={() => handleBranchAction(b.id, undefined, "DELETE")}>
                            <Trash2 className="size-4 text-destructive" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* SaaS Plans Grid */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <Sparkles className="size-5 text-primary" />
            {t("saas.plansTitle")}
          </h2>
          <div className="inline-flex rounded-lg border bg-muted/50 p-1">
            <Button size="sm" variant={cycle === "MONTHLY" ? "default" : "ghost"} onClick={() => setCycle("MONTHLY")}>
              {t("saas.monthly")}
            </Button>
            <Button size="sm" variant={cycle === "YEARLY" ? "default" : "ghost"} onClick={() => setCycle("YEARLY")}>
              {t("saas.yearly")} (-17%)
            </Button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {plans.map((p) => {
            const isCurrent = tenant?.planCode === p.code;
            const price = cycle === "YEARLY" ? p.yearlyPriceDzd : p.monthlyPriceDzd;
            return (
              <Card key={p.code} className={isCurrent ? "border-primary ring-1 ring-primary/30" : ""}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle>{p.tier} <span className="text-xs font-normal text-muted-foreground">({p.code})</span></CardTitle>
                    {isCurrent && <Badge variant="success">{t("saas.currentPlan")}</Badge>}
                  </div>
                  <p className="text-2xl font-extrabold text-primary">
                    {price === 0 ? t("saas.free") : formatCurrency(price)}
                    {price > 0 && (
                      <span className="text-xs font-normal text-muted-foreground">
                        {" "}
                        / {cycle === "YEARLY" ? t("saas.year") : t("saas.month")}
                      </span>
                    )}
                  </p>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <ul className="space-y-2">
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="size-4 text-emerald-600" />
                      {t("saas.branches")}: {p.maxBranches === null ? t("saas.unlimited") : p.maxBranches}
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="size-4 text-emerald-600" />
                      {t("nav.users")}: {p.maxUsers === null ? t("saas.unlimited") : p.maxUsers}
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="size-4 text-emerald-600" />
                      {t("saas.monthlyRepairs")}: {p.maxMonthlyRepairs === null ? t("saas.unlimited") : p.maxMonthlyRepairs}
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className={`size-4 ${p.whiteLabelTracking ? "text-emerald-600" : "text-muted-foreground/40"}`} />
                      {t("saas.whiteLabelTracking")}
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className={`size-4 ${p.advancedAnalytics ? "text-emerald-600" : "text-muted-foreground/40"}`} />
                      {t("reports.repairLifecycleTitle")}
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className={`size-4 ${p.customRoles ? "text-emerald-600" : "text-muted-foreground/40"}`} />
                      {t("erp.rolesTab")} &amp; {t("erp.customFields")}
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className={`size-4 ${p.aiAssistant ? "text-emerald-600" : "text-muted-foreground/40"}`} />
                      {t("nav.aiAssistant")}
                    </li>
                  </ul>
                  {canManage && (
                    <Button
                      className="w-full"
                      variant={isCurrent ? "outline" : "default"}
                      onClick={() => setUpgradePlan(p.code)}
                    >
                      <CreditCard className="size-4" />
                      {isCurrent ? t("saas.renewPlan") : t("saas.selectPlan")}
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Invoices History */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("saas.invoicesHistory")}</CardTitle>
        </CardHeader>
        <CardContent>
          {invoices.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("common.noData")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("sales.invoice")}</TableHead>
                  <TableHead>{t("saas.plan")}</TableHead>
                  <TableHead>{t("expense.amount")}</TableHead>
                  <TableHead>{t("sales.paymentMethod")}</TableHead>
                  <TableHead>{t("common.status")}</TableHead>
                  <TableHead>{t("common.date")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell className="font-mono text-xs" dir="ltr">{inv.invoiceNumber}</TableCell>
                    <TableCell className="text-xs font-semibold">{inv.planCode} ({inv.billingCycle})</TableCell>
                    <TableCell className="text-xs font-bold">{formatCurrency(inv.amount)}</TableCell>
                    <TableCell className="text-xs uppercase">{inv.paymentMethod}</TableCell>
                    <TableCell>
                      <Badge variant={inv.status === "PAID" ? "success" : inv.status === "REJECTED" ? "destructive" : "warning"}>
                        {inv.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">{inv.paidAt ? formatDate(inv.paidAt) : formatDateTime(inv.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Upgrade / Payment Dialog */}
      <Dialog open={!!upgradePlan} onOpenChange={(o) => !o && setUpgradePlan(null)}>
        <DialogHeader>
          <DialogTitle>{t("saas.selectPlan")} — {upgradePlan}</DialogTitle>
          <DialogDescription>{t("saas.paymentInstructions")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmitUpgrade} className="space-y-3">
          <div className="space-y-1">
            <Label>{t("sales.paymentMethod")}</Label>
            <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as "baridimob" | "ccp" | "chargily")}>
              <option value="baridimob">BaridiMob (RIP)</option>
              <option value="ccp">CCP (Algérie Poste)</option>
              <option value="chargily">Chargily Pay (CIB / Edahabia)</option>
            </Select>
          </div>
          {(payMethod === "baridimob" || payMethod === "ccp") && (
            <>
              <div className="rounded-lg border bg-muted/30 p-2.5 text-xs space-y-1">
                <p><strong>RIP BaridiMob:</strong> <span dir="ltr" className="font-mono">{gateways?.baridimobRip}</span></p>
                <p><strong>CCP:</strong> <span dir="ltr" className="font-mono">{gateways?.ccpAccount}</span></p>
              </div>
              <div className="space-y-1">
                <Label>{t("saas.transferRef")} *</Label>
                <Input value={proofRef} onChange={(e) => setProofRef(e.target.value)} dir="ltr" required placeholder="TRX-..." />
              </div>
              <div className="space-y-1">
                <Label>{t("common.notes")} ({t("common.optional")})</Label>
                <Textarea value={proofNote} onChange={(e) => setProofNote(e.target.value)} rows={2} />
              </div>
            </>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setUpgradePlan(null)}>{t("common.cancel")}</Button>
            <Button type="submit" disabled={submittingUpgrade}>
              {submittingUpgrade ? t("common.loading") : t("common.confirm")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Add Branch Dialog */}
      <Dialog open={branchDialogOpen} onOpenChange={setBranchDialogOpen}>
        <DialogHeader>
          <DialogTitle>{t("saas.addBranch")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleAddBranch} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("common.name")} *</Label>
              <Input value={branchForm.name} onChange={(e) => setBranchForm((f) => ({ ...f, name: e.target.value }))} required />
            </div>
            <div className="space-y-1">
              <Label>Code</Label>
              <Input value={branchForm.code} onChange={(e) => setBranchForm((f) => ({ ...f, code: e.target.value }))} dir="ltr" placeholder="ORAN" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("common.city")}</Label>
              <Input value={branchForm.city} onChange={(e) => setBranchForm((f) => ({ ...f, city: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label>{t("common.phone")}</Label>
              <Input value={branchForm.phone} onChange={(e) => setBranchForm((f) => ({ ...f, phone: e.target.value }))} dir="ltr" />
            </div>
          </div>
          <div className="space-y-1">
            <Label>{t("common.address")}</Label>
            <Input value={branchForm.address} onChange={(e) => setBranchForm((f) => ({ ...f, address: e.target.value }))} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setBranchDialogOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit" disabled={savingBranch}>{savingBranch ? t("common.loading") : t("common.create")}</Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
}
