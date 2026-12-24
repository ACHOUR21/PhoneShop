"use client";

import { CheckCircle2, CreditCard, Printer, ShieldAlert, ShieldCheck, Truck, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { useTranslation } from "@/hooks/use-translation";
import { PAYMENT_METHODS } from "@/lib/constants";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils";
import type { RepairPaymentItem, RepairTabBaseProps } from "./repair-types";

export function PaymentsTab({ repair, pricing, shop, canPay, onRefresh }: RepairTabBaseProps) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [payForm, setPayForm] = useState({
    amount: String(pricing.remainingBalance || ""),
    paymentMethod: "cash",
    note: "",
  });
  const [printPayment, setPrintPayment] = useState<RepairPaymentItem | null>(null);

  async function handlePayment(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/repairs/${repair.id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: Number(payForm.amount) || 0,
          paymentMethod: payForm.paymentMethod,
          note: payForm.note,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("common.saved"), { description: d.payment?.referenceNumber });
      setPayForm({ amount: "", paymentMethod: "cash", note: "" });
      if (d.payment) setPrintPayment(d.payment);
      onRefresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Transparent Financial Separation */}
      <div className="grid gap-3 sm:grid-cols-3 text-xs">
        <div className="rounded-lg border bg-card p-3 space-y-1">
          <p className="text-muted-foreground">{t("pricing.shopPartsCost")}</p>
          <p className="text-base font-bold">{formatCurrency(pricing.partsCost)}</p>
          <p className="text-[11px] text-muted-foreground">
            {t("pricing.laborCost")}: {formatCurrency(pricing.laborCost)}
          </p>
        </div>
        <div className="rounded-lg border bg-card p-3 space-y-1">
          <p className="text-muted-foreground">{t("pricing.customerTotal")}</p>
          <p className="text-base font-bold text-primary">{formatCurrency(pricing.customerTotal)}</p>
          <p className="text-[11px] text-emerald-600">
            {t("repairs.paidAmount")}: {formatCurrency(pricing.paidAmount)}
          </p>
        </div>
        <div className="rounded-lg border bg-card p-3 space-y-1">
          <p className="text-muted-foreground">{t("repairs.balance")}</p>
          <p className={`text-base font-bold ${pricing.remainingBalance > 0 ? "text-amber-600" : "text-emerald-600"}`}>
            {formatCurrency(pricing.remainingBalance)}
          </p>
          <p className="text-[11px] text-emerald-600">
            {t("pricing.estimatedProfit")}: {formatCurrency(pricing.estimatedProfit)}
          </p>
        </div>
      </div>

      {/* Formula breakdown */}
      <Card>
        <CardContent className="pt-4 text-xs space-y-1.5">
          <div className="flex justify-between"><span>{t("repairs.parts")}</span><span>{formatCurrency(pricing.partsBillable)}</span></div>
          <div className="flex justify-between"><span>{t("pricing.laborCost")}</span><span>{formatCurrency(pricing.laborCost)}</span></div>
          {pricing.extraServicesCost > 0 && (
            <div className="flex justify-between"><span>{t("pricing.extraServices")}</span><span>{formatCurrency(pricing.extraServicesCost)}</span></div>
          )}
          {pricing.discount > 0 && (
            <div className="flex justify-between text-destructive"><span>{t("common.discount")}</span><span>-{formatCurrency(pricing.discount)}</span></div>
          )}
          {pricing.tax > 0 && (
            <div className="flex justify-between"><span>{t("common.tax")}</span><span>+{formatCurrency(pricing.tax)}</span></div>
          )}
          <div className="flex justify-between border-t pt-2 text-sm font-bold">
            <span>{t("common.total")}</span>
            <span className="text-primary">{formatCurrency(pricing.customerTotal)}</span>
          </div>
        </CardContent>
      </Card>

      {canPay && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CreditCard className="size-4 text-primary" />
              {t("repairs.recordPayment")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePayment} className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>{t("expense.amount")} *</Label>
                <Input
                  type="number"
                  min="1"
                  step="any"
                  value={payForm.amount}
                  onChange={(e) => setPayForm((f) => ({ ...f, amount: e.target.value }))}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>{t("sales.paymentMethod")}</Label>
                <Select
                  value={payForm.paymentMethod}
                  onChange={(e) => setPayForm((f) => ({ ...f, paymentMethod: e.target.value }))}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>{t(`payment.${m}`)}</option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("common.notes")}</Label>
                <Input value={payForm.note} onChange={(e) => setPayForm((f) => ({ ...f, note: e.target.value }))} />
              </div>
              <div className="sm:col-span-3 flex justify-end">
                <Button type="submit" disabled={saving}>
                  <CreditCard className="size-4" />
                  {saving ? t("common.loading") : t("repairs.recordPayment")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Payment Ledger */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("repairTab.payments")} ({repair.payments.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {repair.payments.length === 0 ? (
            <p className="text-muted-foreground">{t("common.noResults")}</p>
          ) : (
            repair.payments.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-primary" dir="ltr">{p.referenceNumber}</span>
                    <span className="font-bold text-emerald-600 text-sm">{formatCurrency(p.amount)}</span>
                    <Badge variant="secondary">{t(`payment.${p.paymentMethod}`)}</Badge>
                  </div>
                  <p className="mt-0.5 text-muted-foreground">
                    {formatDateTime(p.paidAt)}
                    {p.receivedBy?.name ? ` — ${p.receivedBy.name}` : ""}
                    {p.notes ? ` · ${p.notes}` : ""}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setPrintPayment(p)}>
                  <Printer className="size-3.5" />
                  {t("pricing.printReceipt")}
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Printable Payment Receipt */}
      <Dialog open={!!printPayment} onOpenChange={(o) => !o && setPrintPayment(null)}>
        <DialogHeader className="no-print">
          <DialogTitle>{t("pricing.paymentReceipt")}</DialogTitle>
        </DialogHeader>
        {printPayment && (
          <div className="space-y-3 text-sm">
            <div className="border-b pb-2 text-center">
              <p className="text-lg font-bold">{shop?.shop_name || "PhoneShop Pro"}</p>
              {shop?.shop_address && <p className="text-xs text-muted-foreground">{shop.shop_address}</p>}
              {shop?.shop_phone && <p className="text-xs text-muted-foreground" dir="ltr">{shop.shop_phone}</p>}
              <p className="mt-1 font-bold">{t("pricing.paymentReceipt")}</p>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between"><span>{t("suppliers.reference")}</span><strong className="font-mono" dir="ltr">{printPayment.referenceNumber}</strong></div>
              <div className="flex justify-between"><span>{t("repairs.ticket")}</span><strong className="font-mono" dir="ltr">{repair.ticketNumber}</strong></div>
              <div className="flex justify-between"><span>{t("repairs.customer")}</span><strong>{repair.customer.name}</strong></div>
              <div className="flex justify-between"><span>{t("common.date")}</span><span>{formatDateTime(printPayment.paidAt)}</span></div>
              <div className="flex justify-between"><span>{t("sales.paymentMethod")}</span><span>{t(`payment.${printPayment.paymentMethod}`)}</span></div>
              <div className="flex justify-between border-t pt-2 text-base font-bold text-emerald-600">
                <span>{t("expense.amount")}</span>
                <span>{formatCurrency(printPayment.amount)}</span>
              </div>
              <div className="flex justify-between"><span>{t("repairs.balance")}</span><strong>{formatCurrency(pricing.remainingBalance)}</strong></div>
            </div>
            <DialogFooter className="no-print">
              <Button variant="outline" onClick={() => setPrintPayment(null)}>{t("common.close")}</Button>
              <Button onClick={() => window.print()}>
                <Printer className="size-4" />
                {t("common.print")}
              </Button>
            </DialogFooter>
          </div>
        )}
      </Dialog>
    </div>
  );
}

export function DeliveryWarrantyTab({
  repair,
  pricing,
  shop,
  canEdit,
  canCreate,
  canPay,
  isManagerOrAdmin,
  onRefresh,
}: RepairTabBaseProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const [delivering, setDelivering] = useState(false);
  const [deliverForm, setDeliverForm] = useState({
    receivedByName: repair.customer.name,
    warrantyDays: String(repair.warrantyDays || 30),
    warrantyTerms: shop?.warranty_terms ?? "",
    notifyMethod: "phone",
    notes: "",
    allowUnpaidOverride: false,
  });

  const [inspectReason, setInspectReason] = useState("");
  const [claimForm, setClaimForm] = useState({ issue: "", notes: "", inspectionResult: "PENDING", inspectionReason: "" });
  const [submittingClaim, setSubmittingClaim] = useState(false);
  const [printDeliveryOpen, setPrintDeliveryOpen] = useState(false);

  const activeWarranty = repair.warranties[0] ?? null;

  async function handleDeliver(e: React.FormEvent) {
    e.preventDefault();
    setDelivering(true);
    try {
      const res = await fetch(`/api/repairs/${repair.id}/deliver`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...deliverForm,
          warrantyDays: Number(deliverForm.warrantyDays) || 0,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("delivery.success"));
      onRefresh();
      setPrintDeliveryOpen(true);
    } finally {
      setDelivering(false);
    }
  }

  async function handleWarrantyInspection(warrantyId: string, claimCheckResult: "APPROVED" | "REJECTED") {
    if (inspectReason.trim().length < 3) {
      toast.error(t("warranty.reasonRequired"));
      return;
    }
    const res = await fetch(`/api/repairs/${repair.id}/warranty-claim`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ warrantyId, claimCheckResult, claimDecisionReason: inspectReason }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setInspectReason("");
    onRefresh();
  }

  async function handleCreateReRepair(e: React.FormEvent) {
    e.preventDefault();
    if (claimForm.issue.trim().length < 3) return;
    setSubmittingClaim(true);
    try {
      const res = await fetch(`/api/repairs/${repair.id}/warranty-claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(claimForm),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("repairs.warrantyClaimCreated"), { description: d.repair?.ticketNumber });
      if (d.repair?.id) router.push(`/repairs/${d.repair.id}`);
    } finally {
      setSubmittingClaim(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Delivery Section */}
      {repair.status !== "DELIVERED" ? (
        (canEdit || canPay) && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Truck className="size-4 text-primary" />
                {t("delivery.title")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleDeliver} className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>{t("delivery.receivedByName")} *</Label>
                  <Input
                    value={deliverForm.receivedByName}
                    onChange={(e) => setDeliverForm((f) => ({ ...f, receivedByName: e.target.value }))}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("repairs.warrantyDays")}</Label>
                  <Input
                    type="number"
                    min="0"
                    value={deliverForm.warrantyDays}
                    onChange={(e) => setDeliverForm((f) => ({ ...f, warrantyDays: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("delivery.notifyMethod")}</Label>
                  <Select
                    value={deliverForm.notifyMethod}
                    onChange={(e) => setDeliverForm((f) => ({ ...f, notifyMethod: e.target.value }))}
                  >
                    <option value="phone">{t("delivery.methodPhone")}</option>
                    <option value="in_person">{t("delivery.methodInPerson")}</option>
                    <option value="whatsapp">WhatsApp (Manual)</option>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>{t("common.notes")}</Label>
                  <Input value={deliverForm.notes} onChange={(e) => setDeliverForm((f) => ({ ...f, notes: e.target.value }))} />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>{t("warranty.terms")}</Label>
                  <Textarea
                    value={deliverForm.warrantyTerms}
                    onChange={(e) => setDeliverForm((f) => ({ ...f, warrantyTerms: e.target.value }))}
                    rows={2}
                  />
                </div>
                {pricing.remainingBalance > 0 && (
                  <div className="sm:col-span-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-xs space-y-2">
                    <p className="font-semibold text-amber-700 dark:text-amber-400">
                      {t("repairs.balance")}: {formatCurrency(pricing.remainingBalance)}
                    </p>
                    {isManagerOrAdmin && (
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={deliverForm.allowUnpaidOverride}
                          onChange={(e) => setDeliverForm((f) => ({ ...f, allowUnpaidOverride: e.target.checked }))}
                        />
                        {t("delivery.allowUnpaidOverride")}
                      </label>
                    )}
                  </div>
                )}
                <div className="sm:col-span-2 flex justify-end">
                  <Button type="submit" disabled={delivering}>
                    <CheckCircle2 className="size-4" />
                    {delivering ? t("common.loading") : t("delivery.confirmDeliver")}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )
      ) : (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base text-emerald-600">
              <CheckCircle2 className="size-4" />
              {t("status.DELIVERED")}
            </CardTitle>
            <Button size="sm" variant="outline" onClick={() => setPrintDeliveryOpen(true)}>
              <Printer className="size-4" />
              {t("delivery.printDeliveryNote")}
            </Button>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 text-xs">
            <div><span className="text-muted-foreground">{t("delivery.receivedByName")}: </span><strong>{repair.receivedByName ?? repair.customer.name}</strong></div>
            <div><span className="text-muted-foreground">{t("delivery.deliveredAt")}: </span><strong>{repair.returnedAt ? formatDateTime(repair.returnedAt) : "—"}</strong></div>
            <div><span className="text-muted-foreground">{t("delivery.deliveredBy")}: </span><strong>{repair.deliveredBy?.name ?? "—"}</strong></div>
            <div><span className="text-muted-foreground">{t("repairs.balance")}: </span><strong>{formatCurrency(pricing.remainingBalance)}</strong></div>
          </CardContent>
        </Card>
      )}

      {/* Warranty Record & Inspection */}
      {activeWarranty && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4 text-emerald-600" />
              {t("tracking.warrantyCertificate")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid gap-2 sm:grid-cols-3">
              <div><span className="text-muted-foreground">{t("repairs.warrantyDays")}: </span><strong>{activeWarranty.warrantyDays} {t("common.days")}</strong></div>
              <div><span className="text-muted-foreground">{t("warranty.startsAt")}: </span><strong>{formatDate(activeWarranty.startsAt)}</strong></div>
              <div><span className="text-muted-foreground">{t("tracking.validUntil")}: </span><strong>{formatDate(activeWarranty.endsAt)}</strong></div>
            </div>
            {activeWarranty.terms && <p className="rounded bg-muted/40 p-2">{activeWarranty.terms}</p>}
            {activeWarranty.claimCheckResult && (
              <div className="rounded-lg border p-2.5 space-y-1">
                <Badge variant={activeWarranty.claimCheckResult === "APPROVED" ? "success" : "destructive"}>
                  {t("warranty.inspectionResult")}: {activeWarranty.claimCheckResult}
                </Badge>
                {activeWarranty.claimDecisionReason && <p>{activeWarranty.claimDecisionReason}</p>}
                {activeWarranty.inspectedBy?.name && (
                  <p className="text-muted-foreground">{activeWarranty.inspectedBy.name}</p>
                )}
              </div>
            )}
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 border-t pt-2">
                <Input
                  placeholder={t("warranty.inspectionReasonPlaceholder")}
                  value={inspectReason}
                  onChange={(e) => setInspectReason(e.target.value)}
                  className="h-8 flex-1 min-w-[180px] text-xs"
                />
                <Button size="sm" onClick={() => handleWarrantyInspection(activeWarranty.id, "APPROVED")}>
                  <CheckCircle2 className="size-3.5" />
                  {t("warranty.acceptClaim")}
                </Button>
                <Button size="sm" variant="destructive" onClick={() => handleWarrantyInspection(activeWarranty.id, "REJECTED")}>
                  <XCircle className="size-3.5" />
                  {t("warranty.rejectClaim")}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Linked Re-Repair / Warranty Return Ticket */}
      {canCreate && repair.status === "DELIVERED" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="size-4 text-amber-600" />
              {t("repairs.warrantyClaim")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateReRepair} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label>{t("repairs.issue")} *</Label>
                <Textarea
                  value={claimForm.issue}
                  onChange={(e) => setClaimForm((f) => ({ ...f, issue: e.target.value }))}
                  rows={2}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>{t("warranty.inspectionResult")}</Label>
                <Select
                  value={claimForm.inspectionResult}
                  onChange={(e) => setClaimForm((f) => ({ ...f, inspectionResult: e.target.value }))}
                >
                  <option value="PENDING">{t("quoteStatus.PENDING_APPROVAL")}</option>
                  <option value="APPROVED">{t("warranty.acceptClaim")}</option>
                  <option value="REJECTED">{t("warranty.rejectClaim")}</option>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("warranty.inspectionReasonPlaceholder")}</Label>
                <Input
                  value={claimForm.inspectionReason}
                  onChange={(e) => setClaimForm((f) => ({ ...f, inspectionReason: e.target.value }))}
                />
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <Button type="submit" disabled={submittingClaim}>
                  {submittingClaim ? t("common.loading") : t("repairs.openWarrantyTicket")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Linked Child Re-Repairs */}
      {(repair.childRepairs?.length ?? 0) > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("warranty.linkedReRepairs")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs">
            {(repair.childRepairs ?? []).map((ch) => (
              <Link
                key={ch.id}
                href={`/repairs/${ch.id}`}
                className="flex items-center justify-between rounded-lg border p-2 hover:bg-accent/50"
              >
                <span className="font-mono font-bold text-primary" dir="ltr">{ch.ticketNumber}</span>
                <Badge variant={ch.isWarrantyRepair ? "success" : "secondary"}>
                  {ch.isWarrantyRepair ? t("repairs.warrantyBadge") : t("status.RE_REPAIR")}
                </Badge>
                <span>{formatDate(ch.createdAt)}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Printable Delivery Note & Final Repair Invoice */}
      <Dialog open={printDeliveryOpen} onOpenChange={setPrintDeliveryOpen} className="max-w-xl">
        <DialogHeader className="no-print">
          <DialogTitle>{t("delivery.printDeliveryNote")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="flex items-start justify-between border-b pb-3">
            <div>
              <p className="text-lg font-bold">{shop?.shop_name || "PhoneShop Pro"}</p>
              {shop?.shop_address && <p className="text-xs text-muted-foreground">{shop.shop_address}</p>}
              {shop?.shop_phone && <p className="text-xs text-muted-foreground" dir="ltr">{shop.shop_phone}</p>}
            </div>
            <div className="text-end text-xs">
              <p className="font-bold">{t("delivery.printDeliveryNote")}</p>
              <p className="font-mono font-bold text-primary" dir="ltr">{repair.ticketNumber}</p>
              <p>{formatDate(repair.returnedAt ?? new Date().toISOString())}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 rounded-lg border p-3 text-xs">
            <div><span className="text-muted-foreground">{t("repairs.customer")}: </span><strong>{repair.customer.name}</strong></div>
            <div><span className="text-muted-foreground">{t("delivery.receivedByName")}: </span><strong>{repair.receivedByName ?? repair.customer.name}</strong></div>
            <div><span className="text-muted-foreground">{t("repairs.device")}: </span><strong>{repair.brand} {repair.model}</strong></div>
            {repair.serial && <div><span className="text-muted-foreground">IMEI: </span><strong className="font-mono" dir="ltr">{repair.serial}</strong></div>}
            <div className="col-span-2"><span className="text-muted-foreground">{t("repairs.issue")}: </span>{repair.issue}</div>
          </div>
          <div className="space-y-1 rounded-lg border p-3 text-xs">
            <div className="flex justify-between"><span>{t("repairs.parts")}</span><span>{formatCurrency(pricing.partsBillable)}</span></div>
            <div className="flex justify-between"><span>{t("pricing.laborCost")}</span><span>{formatCurrency(pricing.laborCost)}</span></div>
            {pricing.discount > 0 && <div className="flex justify-between"><span>{t("common.discount")}</span><span>-{formatCurrency(pricing.discount)}</span></div>}
            {pricing.tax > 0 && <div className="flex justify-between"><span>{t("common.tax")}</span><span>+{formatCurrency(pricing.tax)}</span></div>}
            <div className="flex justify-between border-t pt-1 font-bold text-sm"><span>{t("common.total")}</span><span>{formatCurrency(pricing.customerTotal)}</span></div>
            <div className="flex justify-between"><span>{t("repairs.paidAmount")}</span><span>{formatCurrency(pricing.paidAmount)}</span></div>
            <div className="flex justify-between"><span>{t("repairs.balance")}</span><span>{formatCurrency(pricing.remainingBalance)}</span></div>
          </div>
          {activeWarranty && (
            <div className="rounded-lg bg-muted/40 p-2.5 text-xs">
              <p className="font-bold">
                {t("tracking.warrantyCertificate")}: {activeWarranty.warrantyDays} {t("common.days")} ({formatDate(activeWarranty.startsAt)} → {formatDate(activeWarranty.endsAt)})
              </p>
              {activeWarranty.terms && <p className="mt-1 text-muted-foreground">{activeWarranty.terms}</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-6 pt-5 text-center text-xs">
            <div className="border-t pt-2">{t("wizard.customerSignature")}</div>
            <div className="border-t pt-2">{t("tradeIn.shopSignature")}</div>
          </div>
          <DialogFooter className="no-print">
            <Button variant="outline" onClick={() => setPrintDeliveryOpen(false)}>{t("common.close")}</Button>
            <Button onClick={() => window.print()}>
              <Printer className="size-4" />
              {t("common.print")}
            </Button>
          </DialogFooter>
        </div>
      </Dialog>
    </div>
  );
}
