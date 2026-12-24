"use client";

import { CheckCircle2, FileCheck2, Plus, Stethoscope, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { useTranslation } from "@/hooks/use-translation";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils";
import type { RepairTabBaseProps } from "./repair-types";

export function DiagnosisTab({ repair, canEdit, onRefresh }: RepairTabBaseProps) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    reportedIssue: repair.issue,
    observedSymptoms: "",
    discoveredFault: "",
    testMeasurements: "",
    probableCause: "",
    proposedRepair: "",
    requiredParts: "",
    partsCostEstimate: "0",
    laborCostEstimate: "0",
    estimatedMinutes: "60",
    notes: "",
  });

  async function handleAddDiagnosis(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/repairs/${repair.id}/diagnoses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          partsCostEstimate: Number(form.partsCostEstimate) || 0,
          laborCostEstimate: Number(form.laborCostEstimate) || 0,
          estimatedMinutes: Number(form.estimatedMinutes) || 60,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("common.saved"));
      setForm((f) => ({
        ...f,
        observedSymptoms: "",
        discoveredFault: "",
        testMeasurements: "",
        probableCause: "",
        proposedRepair: "",
        requiredParts: "",
        notes: "",
      }));
      onRefresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Stethoscope className="size-4 text-primary" />
              {t("diag.addNew")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAddDiagnosis} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label>{t("diag.reportedIssue")} *</Label>
                <Input
                  value={form.reportedIssue}
                  onChange={(e) => setForm((f) => ({ ...f, reportedIssue: e.target.value }))}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>{t("diag.observedSymptoms")}</Label>
                <Textarea
                  value={form.observedSymptoms}
                  onChange={(e) => setForm((f) => ({ ...f, observedSymptoms: e.target.value }))}
                  rows={2}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("diag.discoveredFault")} *</Label>
                <Textarea
                  value={form.discoveredFault}
                  onChange={(e) => setForm((f) => ({ ...f, discoveredFault: e.target.value }))}
                  rows={2}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>{t("diag.testMeasurements")}</Label>
                <Input
                  value={form.testMeasurements}
                  onChange={(e) => setForm((f) => ({ ...f, testMeasurements: e.target.value }))}
                  placeholder="Ampères / Voltage / Impedance..."
                />
              </div>
              <div className="space-y-1">
                <Label>{t("diag.probableCause")}</Label>
                <Input
                  value={form.probableCause}
                  onChange={(e) => setForm((f) => ({ ...f, probableCause: e.target.value }))}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>{t("diag.proposedRepair")} *</Label>
                <Textarea
                  value={form.proposedRepair}
                  onChange={(e) => setForm((f) => ({ ...f, proposedRepair: e.target.value }))}
                  rows={2}
                  required
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>{t("diag.requiredParts")}</Label>
                <Input
                  value={form.requiredParts}
                  onChange={(e) => setForm((f) => ({ ...f, requiredParts: e.target.value }))}
                />
              </div>
              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div className="space-y-1">
                  <Label>{t("diag.partsEstimate")}</Label>
                  <Input
                    type="number"
                    min="0"
                    value={form.partsCostEstimate}
                    onChange={(e) => setForm((f) => ({ ...f, partsCostEstimate: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("diag.laborEstimate")}</Label>
                  <Input
                    type="number"
                    min="0"
                    value={form.laborCostEstimate}
                    onChange={(e) => setForm((f) => ({ ...f, laborCostEstimate: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("diag.estimatedMinutes")}</Label>
                  <Input
                    type="number"
                    min="0"
                    value={form.estimatedMinutes}
                    onChange={(e) => setForm((f) => ({ ...f, estimatedMinutes: e.target.value }))}
                  />
                </div>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>{t("common.notes")}</Label>
                <Input value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
              </div>
              <div className="sm:col-span-2 flex items-center justify-between pt-1">
                <p className="text-xs text-muted-foreground">
                  {t("diag.totalEstimate")}:{" "}
                  <strong className="text-foreground">
                    {formatCurrency((Number(form.partsCostEstimate) || 0) + (Number(form.laborCostEstimate) || 0))}
                  </strong>
                </p>
                <Button type="submit" disabled={saving}>
                  <Plus className="size-4" />
                  {saving ? t("common.loading") : t("diag.saveDiagnosis")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Immutable Diagnosis History */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t("diag.history")} ({repair.diagnoses.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {repair.diagnoses.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("common.noResults")}</p>
          ) : (
            repair.diagnoses.map((d, idx) => (
              <div key={d.id} className="rounded-lg border p-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="purple">#{repair.diagnoses.length - idx}</Badge>
                    <span className="font-semibold">{d.technician?.name ?? "—"}</span>
                  </div>
                  <span className="text-muted-foreground">{formatDateTime(d.createdAt)}</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <span className="text-muted-foreground">{t("diag.discoveredFault")}: </span>
                    <strong className="text-foreground">{d.discoveredFault}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">{t("diag.proposedRepair")}: </span>
                    <span>{d.proposedRepair}</span>
                  </div>
                  {d.observedSymptoms && (
                    <div>
                      <span className="text-muted-foreground">{t("diag.observedSymptoms")}: </span>
                      <span>{d.observedSymptoms}</span>
                    </div>
                  )}
                  {d.testMeasurements && (
                    <div>
                      <span className="text-muted-foreground">{t("diag.testMeasurements")}: </span>
                      <span className="font-mono">{d.testMeasurements}</span>
                    </div>
                  )}
                  {d.probableCause && (
                    <div>
                      <span className="text-muted-foreground">{t("diag.probableCause")}: </span>
                      <span>{d.probableCause}</span>
                    </div>
                  )}
                  {d.requiredParts && (
                    <div>
                      <span className="text-muted-foreground">{t("diag.requiredParts")}: </span>
                      <span>{d.requiredParts}</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-3 border-t pt-2 text-[11px]">
                  <span>{t("diag.partsEstimate")}: <strong>{formatCurrency(d.partsCostEstimate)}</strong></span>
                  <span>{t("diag.laborEstimate")}: <strong>{formatCurrency(d.laborCostEstimate)}</strong></span>
                  <span>{t("common.total")}: <strong className="text-primary">{formatCurrency(d.totalEstimate)}</strong></span>
                  <span>{t("diag.estimatedMinutes")}: <strong>{d.estimatedMinutes} min</strong></span>
                </div>
                {d.notes && <p className="rounded bg-muted/40 p-2 text-muted-foreground">{d.notes}</p>}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function QuoteTab({ repair, shop, canEdit, onRefresh }: RepairTabBaseProps) {
  const { t } = useTranslation();
  const latestDiag = repair.diagnoses[0];
  const [saving, setSaving] = useState(false);
  const [decisionNote, setDecisionNote] = useState("");
  const [form, setForm] = useState({
    faultSummary: latestDiag?.discoveredFault || repair.diagnosis || repair.issue,
    proposedWork: latestDiag?.proposedRepair || "",
    partsTotal: String(latestDiag?.partsCostEstimate ?? 0),
    laborCost: String(latestDiag?.laborCostEstimate ?? repair.laborCost ?? 0),
    extraServices: String(repair.extraServicesCost ?? 0),
    discount: String(repair.discount ?? 0),
    taxRate: shop?.default_tax_rate ?? "0",
    validDays: "7",
    sendForApproval: true,
  });

  const partsN = Number(form.partsTotal) || 0;
  const laborN = Number(form.laborCost) || 0;
  const extraN = Number(form.extraServices) || 0;
  const discN = Number(form.discount) || 0;
  const taxRateN = Number(form.taxRate) || 0;
  const base = Math.max(0, partsN + laborN + extraN - discN);
  const taxAmt = Math.round(base * (taxRateN / 100));
  const previewTotal = base + taxAmt;

  async function handleCreateQuote(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/repairs/${repair.id}/quotes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          faultSummary: form.faultSummary,
          proposedWork: form.proposedWork,
          partsTotal: partsN,
          laborCost: laborN,
          extraServices: extraN,
          discount: discN,
          taxRate: taxRateN,
          validDays: Number(form.validDays) || 7,
          sendForApproval: form.sendForApproval,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("common.saved"), { description: `v${d.quote.version}` });
      onRefresh();
    } finally {
      setSaving(false);
    }
  }

  async function recordDecision(quoteId: string, status: "APPROVED" | "REJECTED" | "CANCELLED" | "PENDING_APPROVAL") {
    const res = await fetch(`/api/repairs/${repair.id}/quotes`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quoteId, status, decisionNotes: decisionNote }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setDecisionNote("");
    onRefresh();
  }

  return (
    <div className="space-y-4">
      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileCheck2 className="size-4 text-primary" />
              {repair.quotes.length > 0 ? t("quote.createNewVersion") : t("quote.create")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateQuote} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label>{t("quote.faultSummary")} *</Label>
                <Input
                  value={form.faultSummary}
                  onChange={(e) => setForm((f) => ({ ...f, faultSummary: e.target.value }))}
                  required
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>{t("quote.proposedWork")} *</Label>
                <Textarea
                  value={form.proposedWork}
                  onChange={(e) => setForm((f) => ({ ...f, proposedWork: e.target.value }))}
                  rows={2}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>{t("repairs.parts")}</Label>
                <Input type="number" min="0" value={form.partsTotal} onChange={(e) => setForm((f) => ({ ...f, partsTotal: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label>{t("pricing.laborCost")}</Label>
                <Input type="number" min="0" value={form.laborCost} onChange={(e) => setForm((f) => ({ ...f, laborCost: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label>{t("pricing.extraServices")}</Label>
                <Input type="number" min="0" value={form.extraServices} onChange={(e) => setForm((f) => ({ ...f, extraServices: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label>{t("common.discount")}</Label>
                <Input type="number" min="0" value={form.discount} onChange={(e) => setForm((f) => ({ ...f, discount: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label>{t("common.tax")} (%)</Label>
                <Input type="number" min="0" max="100" value={form.taxRate} onChange={(e) => setForm((f) => ({ ...f, taxRate: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label>{t("quote.validDays")}</Label>
                <Input type="number" min="1" value={form.validDays} onChange={(e) => setForm((f) => ({ ...f, validDays: e.target.value }))} />
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 p-3 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.sendForApproval}
                    onChange={(e) => setForm((f) => ({ ...f, sendForApproval: e.target.checked }))}
                  />
                  {t("quote.sendForApproval")}
                </label>
                <div className="text-sm font-bold text-primary">
                  {t("common.total")}: {formatCurrency(previewTotal)}
                </div>
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <Button type="submit" disabled={saving}>
                  <Plus className="size-4" />
                  {saving ? t("common.loading") : t("quote.saveQuote")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Quote Versions List */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t("quote.versions")} ({repair.quotes.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {repair.quotes.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("common.noResults")}</p>
          ) : (
            repair.quotes.map((q) => {
              const isActionable = q.status === "DRAFT" || q.status === "PENDING_APPROVAL";
              return (
                <div key={q.id} className="rounded-lg border p-3.5 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="font-mono">v{q.version}</Badge>
                      <Badge
                        variant={
                          q.status === "APPROVED"
                            ? "success"
                            : q.status === "REJECTED" || q.status === "CANCELLED"
                              ? "destructive"
                              : q.status === "PENDING_APPROVAL"
                                ? "warning"
                                : "secondary"
                        }
                      >
                        {t(`quoteStatus.${q.status}`)}
                      </Badge>
                    </div>
                    <span className="text-base font-bold text-primary">{formatCurrency(q.total)}</span>
                  </div>

                  <div className="space-y-1">
                    <p><strong>{t("quote.faultSummary")}:</strong> {q.faultSummary}</p>
                    <p><strong>{t("quote.proposedWork")}:</strong> {q.proposedWork}</p>
                  </div>

                  <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
                    <span>{t("repairs.parts")}: {formatCurrency(q.partsTotal)}</span>
                    <span>{t("pricing.laborCost")}: {formatCurrency(q.laborCost)}</span>
                    {q.extraServices > 0 && <span>{t("pricing.extraServices")}: {formatCurrency(q.extraServices)}</span>}
                    {q.discount > 0 && <span>{t("common.discount")}: -{formatCurrency(q.discount)}</span>}
                    {q.tax > 0 && <span>{t("common.tax")}: +{formatCurrency(q.tax)}</span>}
                    {q.validUntil && <span>{t("tracking.validUntil")}: {formatDate(q.validUntil)}</span>}
                  </div>

                  {q.decidedAt && (
                    <p className="rounded bg-muted/40 p-2 text-[11px]">
                      {t("quote.decidedBy")}: <strong>{q.decidedBy?.name ?? "Customer"}</strong> — {formatDateTime(q.decidedAt)}
                      {q.decisionNotes ? ` (${q.decisionNotes})` : ""}
                    </p>
                  )}

                  {canEdit && isActionable && (
                    <div className="flex flex-wrap items-center gap-2 border-t pt-2">
                      <Input
                        placeholder={t("quote.decisionNotesPlaceholder")}
                        value={decisionNote}
                        onChange={(e) => setDecisionNote(e.target.value)}
                        className="h-8 flex-1 min-w-[160px] text-xs"
                      />
                      {q.status === "DRAFT" && (
                        <Button size="sm" variant="outline" onClick={() => recordDecision(q.id, "PENDING_APPROVAL")}>
                          {t("quote.sendForApproval")}
                        </Button>
                      )}
                      <Button size="sm" onClick={() => recordDecision(q.id, "APPROVED")}>
                        <CheckCircle2 className="size-3.5" />
                        {t("quote.approveBtn")}
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => recordDecision(q.id, "REJECTED")}>
                        <XCircle className="size-3.5" />
                        {t("quote.rejectBtn")}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
