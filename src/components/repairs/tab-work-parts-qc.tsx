"use client";

import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Package,
  PackageCheck,
  PauseCircle,
  Plus,
  RotateCcw,
  Wrench,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { useTranslation } from "@/hooks/use-translation";
import { getQcChecklistForDevice } from "@/lib/repair-pricing";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import type { RepairTabBaseProps } from "./repair-types";

export function WorkTasksTab({
  repair,
  staff,
  canEdit,
  onRefresh,
}: RepairTabBaseProps & { staff: { id: string; name: string; role: string }[] }) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    title: "",
    type: "STEP" as "STEP" | "PAUSE" | "BLOCKER" | "EXTRA_FAULT",
    technicianId: repair.assignedToId ?? "",
    durationMinutes: "0",
    notes: "",
  });

  const totalMinutes = repair.tasks.reduce((s, tk) => s + (Number(tk.durationMinutes) || 0), 0);

  async function handleAddTask(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/repairs/${repair.id}/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          technicianId: form.technicianId || null,
          durationMinutes: Number(form.durationMinutes) || 0,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("common.saved"));
      setForm((f) => ({ ...f, title: "", durationMinutes: "0", notes: "" }));
      onRefresh();
    } finally {
      setSaving(false);
    }
  }

  async function updateTask(taskId: string, body: Record<string, unknown>) {
    const res = await fetch(`/api/repairs/${repair.id}/tasks`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskId, ...body }),
    });
    if (res.ok) {
      toast.success(t("common.saved"));
      onRefresh();
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3 text-xs">
        <div className="rounded-lg border bg-card p-3">
          <p className="text-muted-foreground">{t("repairs.assigned")}</p>
          <p className="mt-1 text-sm font-bold">{repair.assignedTo?.name ?? t("repairs.unassigned")}</p>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <p className="text-muted-foreground">{t("tasks.startedAt")}</p>
          <p className="mt-1 text-sm font-bold">{repair.startedAt ? formatDateTime(repair.startedAt) : "—"}</p>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <p className="text-muted-foreground">{t("tasks.totalWorkTime")}</p>
          <p className="mt-1 text-sm font-bold">{totalMinutes} min</p>
        </div>
      </div>

      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Wrench className="size-4 text-primary" />
              {t("tasks.addStep")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAddTask} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label>{t("tasks.stepTitle")} *</Label>
                <Input
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>{t("tasks.type")}</Label>
                <Select
                  value={form.type}
                  onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as typeof form.type }))}
                >
                  <option value="STEP">{t("taskType.STEP")}</option>
                  <option value="PAUSE">{t("taskType.PAUSE")}</option>
                  <option value="BLOCKER">{t("taskType.BLOCKER")}</option>
                  <option value="EXTRA_FAULT">{t("taskType.EXTRA_FAULT")}</option>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("repairs.assigned")}</Label>
                <Select
                  value={form.technicianId}
                  onChange={(e) => setForm((f) => ({ ...f, technicianId: e.target.value }))}
                >
                  <option value="">{t("tasks.currentUser")}</option>
                  {staff.map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("tasks.durationMinutes")}</Label>
                <Input
                  type="number"
                  min="0"
                  value={form.durationMinutes}
                  onChange={(e) => setForm((f) => ({ ...f, durationMinutes: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("common.notes")}</Label>
                <Input value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <Button type="submit" disabled={saving}>
                  <Plus className="size-4" />
                  {saving ? t("common.loading") : t("common.add")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("tasks.log")} ({repair.tasks.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 text-xs">
          {repair.tasks.length === 0 ? (
            <p className="text-muted-foreground">{t("common.noResults")}</p>
          ) : (
            repair.tasks.map((tk) => (
              <div key={tk.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant={
                        tk.type === "EXTRA_FAULT"
                          ? "destructive"
                          : tk.type === "PAUSE" || tk.type === "BLOCKER"
                            ? "warning"
                            : "secondary"
                      }
                    >
                      {t(`taskType.${tk.type}`)}
                    </Badge>
                    <span className="font-semibold text-sm">{tk.title}</span>
                    {tk.requiresApproval && (
                      <Badge variant={tk.approved ? "success" : "warning"}>
                        {tk.approved ? t("quoteStatus.APPROVED") : t("quoteStatus.PENDING_APPROVAL")}
                      </Badge>
                    )}
                  </div>
                  <p className="text-muted-foreground">
                    {tk.technician?.name ?? "—"} · {tk.durationMinutes} min · {formatDateTime(tk.createdAt)}
                  </p>
                  {tk.notes && <p>{tk.notes}</p>}
                </div>
                {canEdit && (
                  <div className="flex flex-wrap gap-1.5">
                    {tk.requiresApproval && !tk.approved && (
                      <Button size="sm" variant="outline" onClick={() => updateTask(tk.id, { approved: true })}>
                        <CheckCircle2 className="size-3.5 text-emerald-600" />
                        {t("quote.approveBtn")}
                      </Button>
                    )}
                    {tk.status !== "DONE" && (
                      <Button size="sm" onClick={() => updateTask(tk.id, { status: "DONE" })}>
                        <CheckCircle2 className="size-3.5" />
                        {t("tasks.markDone")}
                      </Button>
                    )}
                    {tk.status === "IN_PROGRESS" && (
                      <Button size="sm" variant="outline" onClick={() => updateTask(tk.id, { status: "PAUSED" })}>
                        <PauseCircle className="size-3.5" />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function PartsStockTab({ repair, canEdit, onRefresh }: RepairTabBaseProps) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    productId: "",
    sku: "",
    name: "",
    quantity: "1",
    unitCost: "0",
    unitPrice: "0",
    supplierSource: "",
    batchOrSerial: "",
    issueNow: true,
  });

  const { data: productsData } = useQuery({
    queryKey: ["products-repair-parts-tab"],
    queryFn: async () => (await fetch("/api/products?limit=200")).json(),
  });
  const products: { id: string; sku: string; name: string; costPrice: number; sellPrice: number; quantity: number }[] =
    productsData?.data ?? [];

  async function handleAddPart(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/repairs/${repair.id}/parts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: form.productId || null,
          sku: form.sku || null,
          name: form.name,
          quantity: Number(form.quantity) || 1,
          unitCost: Number(form.unitCost) || 0,
          unitPrice: Number(form.unitPrice) || 0,
          supplierSource: form.supplierSource || null,
          batchOrSerial: form.batchOrSerial || null,
          issueNow: form.issueNow,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("common.saved"));
      setForm({
        productId: "",
        sku: "",
        name: "",
        quantity: "1",
        unitCost: "0",
        unitPrice: "0",
        supplierSource: "",
        batchOrSerial: "",
        issueNow: true,
      });
      onRefresh();
    } finally {
      setSaving(false);
    }
  }

  async function handlePartAction(partId: string, action: "issue" | "return") {
    const res = await fetch(`/api/repairs/${repair.id}/parts`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partId, action }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    onRefresh();
  }

  return (
    <div className="space-y-4">
      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Package className="size-4 text-primary" />
              {t("repairs.addPart")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAddPart} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label>{t("sales.selectProduct")} ({t("common.optional")})</Label>
                <Select
                  value={form.productId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    const prod = products.find((p) => p.id === pid);
                    setForm((f) => ({
                      ...f,
                      productId: pid,
                      sku: prod ? prod.sku : f.sku,
                      name: prod ? prod.name : f.name,
                      unitCost: prod ? String(prod.costPrice) : f.unitCost,
                      unitPrice: prod ? String(prod.sellPrice) : f.unitPrice,
                    }));
                  }}
                >
                  <option value="">—</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name} ({t("inventory.quantity")}: {p.quantity})
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("common.name")} *</Label>
                <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required />
              </div>
              <div className="space-y-1">
                <Label>{t("inventory.sku")}</Label>
                <Input value={form.sku} onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))} dir="ltr" />
              </div>
              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div className="space-y-1">
                  <Label>{t("sales.quantity")}</Label>
                  <Input type="number" min="1" value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} required />
                </div>
                <div className="space-y-1">
                  <Label>{t("inventory.costPrice")}</Label>
                  <Input type="number" min="0" value={form.unitCost} onChange={(e) => setForm((f) => ({ ...f, unitCost: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>{t("inventory.sellPrice")}</Label>
                  <Input type="number" min="0" value={form.unitPrice} onChange={(e) => setForm((f) => ({ ...f, unitPrice: e.target.value }))} />
                </div>
              </div>
              <div className="space-y-1">
                <Label>{t("parts.supplierSource")}</Label>
                <Input value={form.supplierSource} onChange={(e) => setForm((f) => ({ ...f, supplierSource: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label>{t("parts.batchOrSerial")}</Label>
                <Input value={form.batchOrSerial} onChange={(e) => setForm((f) => ({ ...f, batchOrSerial: e.target.value }))} dir="ltr" />
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 p-2.5 text-xs">
                <label className="flex items-center gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={form.issueNow}
                    onChange={(e) => setForm((f) => ({ ...f, issueNow: e.target.checked }))}
                  />
                  {t("parts.issueNowHint")}
                </label>
                <Button type="submit" size="sm" disabled={saving}>
                  <Plus className="size-4" />
                  {saving ? t("common.loading") : t("common.add")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("repairs.parts")} ({repair.parts.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {repair.parts.length === 0 ? (
            <p className="text-muted-foreground">{t("common.noResults")}</p>
          ) : (
            repair.parts.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-sm">{p.name}</span>
                    {p.sku && <span className="font-mono text-[11px] text-muted-foreground" dir="ltr">{p.sku}</span>}
                    <Badge
                      variant={
                        p.status === "ISSUED" ? "success" : p.status === "RETURNED" ? "secondary" : "warning"
                      }
                    >
                      {t(`partStatus.${p.status ?? "ISSUED"}`)}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">
                    {p.quantity} × {formatCurrency(p.unitPrice)} ({t("inventory.costPrice")}: {formatCurrency(p.unitCost)})
                    {p.supplierSource ? ` · ${p.supplierSource}` : ""}
                    {p.batchOrSerial ? ` · #${p.batchOrSerial}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm">{formatCurrency(p.total)}</span>
                  {canEdit && p.status === "PLANNED" && (
                    <Button size="sm" onClick={() => handlePartAction(p.id, "issue")}>
                      <PackageCheck className="size-3.5" />
                      {t("parts.issueBtn")}
                    </Button>
                  )}
                  {canEdit && p.status === "ISSUED" && (
                    <Button size="sm" variant="outline" onClick={() => handlePartAction(p.id, "return")}>
                      <RotateCcw className="size-3.5 text-amber-600" />
                      {t("parts.returnBtn")}
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function QualityControlTab({ repair, canEdit, isManagerOrAdmin, onRefresh }: RepairTabBaseProps) {
  const { t } = useTranslation();
  const template = getQcChecklistForDevice(repair.deviceType);

  const [results, setResults] = useState<Record<string, { result: "PASS" | "FAIL" | "NA"; notes: string }>>(() => {
    const init: Record<string, { result: "PASS" | "FAIL" | "NA"; notes: string }> = {};
    for (const item of template) {
      const existing = repair.qualityChecks.find((q) => q.itemKey === item.itemKey);
      init[item.itemKey] = {
        result: (existing?.result as "PASS" | "FAIL" | "NA") ?? "NA",
        notes: existing?.notes ?? "",
      };
    }
    return init;
  });
  const [overrideReason, setOverrideReason] = useState("");
  const [saving, setSaving] = useState(false);

  const failedCoreCount = template.filter((item) => item.isCore && results[item.itemKey]?.result === "FAIL").length;

  async function handleSaveQc(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/repairs/${repair.id}/quality-checks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checks: template.map((item) => ({
            itemKey: item.itemKey,
            label: t(`qc.${item.itemKey}`),
            isCore: item.isCore,
            result: results[item.itemKey]?.result ?? "NA",
            notes: results[item.itemKey]?.notes ?? "",
          })),
          overrideReason: overrideReason.trim() || undefined,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      if (d.failedCoreCount > 0 && !overrideReason.trim()) {
        toast.warning(t("qc.returnedToRepair"));
      } else {
        toast.success(t("common.saved"));
      }
      setOverrideReason("");
      onRefresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <ClipboardCheck className="size-4 text-primary" />
          {t("qc.title")}
        </CardTitle>
        {canEdit && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              const allPass: typeof results = {};
              for (const item of template) {
                allPass[item.itemKey] = { result: "PASS", notes: results[item.itemKey]?.notes ?? "" };
              }
              setResults(allPass);
            }}
          >
            <CheckCircle2 className="size-3.5 text-emerald-600" />
            {t("qc.markAllPass")}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSaveQc} className="space-y-2.5">
          {template.map((item) => {
            const cur = results[item.itemKey] ?? { result: "NA", notes: "" };
            return (
              <div key={item.itemKey} className="grid items-center gap-2 rounded-lg border p-2.5 sm:grid-cols-12 text-xs">
                <div className="sm:col-span-4 flex items-center gap-2">
                  <span className="font-medium">{t(`qc.${item.itemKey}`)}</span>
                  {item.isCore && <Badge variant="outline">{t("qc.core")}</Badge>}
                </div>
                <div className="sm:col-span-4 flex gap-1">
                  {(["PASS", "FAIL", "NA"] as const).map((r) => (
                    <Button
                      key={r}
                      type="button"
                      size="sm"
                      disabled={!canEdit}
                      variant={
                        cur.result === r
                          ? r === "PASS"
                            ? "default"
                            : r === "FAIL"
                              ? "destructive"
                              : "secondary"
                          : "outline"
                      }
                      className="h-7 flex-1 text-[11px]"
                      onClick={() =>
                        setResults((prev) => ({
                          ...prev,
                          [item.itemKey]: { ...cur, result: r },
                        }))
                      }
                    >
                      {r === "PASS" && <CheckCircle2 className="size-3" />}
                      {r === "FAIL" && <XCircle className="size-3" />}
                      {t(`qcResult.${r}`)}
                    </Button>
                  ))}
                </div>
                <div className="sm:col-span-4">
                  <Input
                    disabled={!canEdit}
                    placeholder={t("common.notes")}
                    value={cur.notes}
                    onChange={(e) =>
                      setResults((prev) => ({
                        ...prev,
                        [item.itemKey]: { ...cur, notes: e.target.value },
                      }))
                    }
                    className="h-7 text-xs"
                  />
                </div>
              </div>
            );
          })}

          {failedCoreCount > 0 && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 space-y-2 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-destructive">
                <AlertTriangle className="size-4" />
                {t("qc.coreFailedWarning")}
              </p>
              {isManagerOrAdmin && (
                <div className="space-y-1">
                  <Label>{t("qc.managerOverride")}</Label>
                  <Input
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder={t("qc.managerOverrideHint")}
                  />
                </div>
              )}
            </div>
          )}

          {canEdit && (
            <div className="flex justify-end pt-2">
              <Button type="submit" disabled={saving}>
                {saving ? t("common.loading") : t("qc.saveResults")}
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
