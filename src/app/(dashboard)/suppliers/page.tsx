"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CreditCard, MessageCircle, Pencil, Plus, Printer, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { PAYMENT_METHODS } from "@/lib/constants";
import { buildWhatsAppUrl, formatCurrency, formatDate, formatDateTime } from "@/lib/utils";

interface SupplierRow {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  notes?: string;
  balance?: number;
  createdAt: string;
  _count: { purchaseOrders: number };
}

const EMPTY = { name: "", phone: "", email: "", address: "", city: "", notes: "" };

export default function SuppliersPage() {
  const { t } = useTranslation();
  const canManage = usePermission("purchasing.manage");
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [form, setFormState] = useState(EMPTY);

  const [paySupplier, setPaySupplier] = useState<SupplierRow | null>(null);
  const [payForm, setPayForm] = useState({ amount: "", paymentMethod: "cash", reference: "", notes: "" });

  const { data, isLoading } = useQuery({
    queryKey: ["suppliers", search, page],
    queryFn: async () => {
      const params = new URLSearchParams({ search, page: String(page), limit: "20" });
      const res = await fetch(`/api/suppliers?${params}`);
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
  });

  const { data: paymentsData, refetch: refetchPayments } = useQuery({
    queryKey: ["supplier-payments", paySupplier?.id],
    queryFn: async () => (await fetch(`/api/suppliers/${paySupplier?.id}/payments`)).json(),
    enabled: !!paySupplier,
  });

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setFormState((f) => ({ ...f, [k]: e.target.value }));

  function openCreate() {
    setEditingId(null);
    setFormState(EMPTY);
    setDialogOpen(true);
  }

  function openEdit(s: SupplierRow) {
    setEditingId(s.id);
    setFormState({
      name: s.name,
      phone: s.phone ?? "",
      email: s.email ?? "",
      address: s.address ?? "",
      city: s.city ?? "",
      notes: s.notes ?? "",
    });
    setDialogOpen(true);
  }

  function openPayments(s: SupplierRow) {
    setPaySupplier(s);
    setPayForm({
      amount: Number(s.balance ?? 0) > 0 ? String(s.balance) : "",
      paymentMethod: "cash",
      reference: "",
      notes: "",
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const url = editingId ? `/api/suppliers/${editingId}` : "/api/suppliers";
    const res = await fetch(url, {
      method: editingId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setDialogOpen(false);
    setEditingId(null);
    setFormState(EMPTY);
    queryClient.invalidateQueries({ queryKey: ["suppliers"] });
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!paySupplier) return;
    const res = await fetch(`/api/suppliers/${paySupplier.id}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: Number(payForm.amount) || 0,
        paymentMethod: payForm.paymentMethod,
        reference: payForm.reference,
        notes: payForm.notes,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setPayForm({ amount: "", paymentMethod: "cash", reference: "", notes: "" });
    if (d.supplier) {
      setPaySupplier((prev) => (prev ? { ...prev, balance: d.supplier.balance } : prev));
    }
    refetchPayments();
    queryClient.invalidateQueries({ queryKey: ["suppliers"] });
  }

  async function handleDelete() {
    if (!deleteId) return;
    const res = await fetch(`/api/suppliers/${deleteId}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.deleted"));
    setDeleteId(null);
    queryClient.invalidateQueries({ queryKey: ["suppliers"] });
  }

  const suppliers: SupplierRow[] = data?.data ?? [];
  const totalPayables = suppliers.reduce((sum, s) => sum + Number(s.balance ?? 0), 0);
  const activeBalance = Number(paymentsData?.supplier?.balance ?? paySupplier?.balance ?? 0);
  const ledgerShop = paymentsData?.shop;
  const ledgerPOs: { id: string; poNumber: string; status: string; subtotal: number; createdAt: string }[] =
    paymentsData?.purchaseOrders ?? [];

  return (
    <div>
      <PageHeader
        title={t("suppliers.title")}
        description={t("suppliers.subtitle")}
        action={
          canManage ? (
            <Button onClick={openCreate}>
              <Plus className="size-4" />
              {t("suppliers.new")}
            </Button>
          ) : undefined
        }
      />

      {totalPayables > 0 && (
        <div className="mb-4 flex items-center justify-between rounded-xl border bg-amber-500/5 px-4 py-3">
          <span className="text-sm font-medium">{t("suppliers.totalPayables")}</span>
          <span className="text-lg font-bold text-amber-600">{formatCurrency(totalPayables)}</span>
        </div>
      )}

      <div className="relative mb-4">
        <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder={t("common.search")}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="ps-9"
        />
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : suppliers.length === 0 ? (
        <EmptyState icon={<Building2 className="size-10" />} title={t("suppliers.noSuppliers")} />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("common.name")}</TableHead>
                <TableHead>{t("common.phone")}</TableHead>
                <TableHead>{t("common.city")}</TableHead>
                <TableHead>{t("nav.purchaseOrders")}</TableHead>
                <TableHead>{t("suppliers.balance")}</TableHead>
                <TableHead>{t("common.date")}</TableHead>
                <TableHead>{t("common.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {suppliers.map((s) => {
                const waUrl = buildWhatsAppUrl(
                  s.phone,
                  `${s.name} — ${t("suppliers.balance")}: ${formatCurrency(Number(s.balance ?? 0))}`
                );
                return (
                  <TableRow key={s.id}>
                    <TableCell>
                      <p className="font-medium">{s.name}</p>
                      {s.email && <p className="text-xs text-muted-foreground">{s.email}</p>}
                    </TableCell>
                    <TableCell dir="ltr" className="text-start">{s.phone ?? "—"}</TableCell>
                    <TableCell>{s.city ?? "—"}</TableCell>
                    <TableCell>{s._count?.purchaseOrders ?? 0}</TableCell>
                    <TableCell>
                      <Badge variant={Number(s.balance ?? 0) > 0 ? "warning" : "success"}>
                        {formatCurrency(Number(s.balance ?? 0))}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">{formatDate(s.createdAt)}</TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        {waUrl && (
                          <a href={waUrl} target="_blank" rel="noreferrer" title="WhatsApp">
                            <Button size="icon-sm" variant="ghost" type="button">
                              <MessageCircle className="size-4 text-emerald-600" />
                            </Button>
                          </a>
                        )}
                        <Button size="icon-sm" variant="ghost" title={t("suppliers.payments")} onClick={() => openPayments(s)}>
                          <CreditCard className="size-4 text-primary" />
                        </Button>
                        {canManage && (
                          <>
                            <Button size="icon-sm" variant="ghost" title={t("common.edit")} onClick={() => openEdit(s)}>
                              <Pencil className="size-4" />
                            </Button>
                            <Button size="icon-sm" variant="ghost" title={t("common.delete")} onClick={() => setDeleteId(s.id)}>
                              <Trash2 className="size-4 text-destructive" />
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <Pagination
            page={data?.page ?? 1}
            totalPages={data?.totalPages ?? 1}
            total={data?.total}
            onPageChange={setPage}
          />
        </>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogHeader>
          <DialogTitle>{editingId ? t("common.edit") : t("suppliers.new")}</DialogTitle>
          <DialogDescription>{t("suppliers.subtitle")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("common.name")} *</Label>
              <Input value={form.name} onChange={set("name")} required />
            </div>
            <div className="space-y-1">
              <Label>{t("common.phone")}</Label>
              <Input value={form.phone} onChange={set("phone")} dir="ltr" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("common.email")}</Label>
              <Input type="email" value={form.email} onChange={set("email")} dir="ltr" />
            </div>
            <div className="space-y-1">
              <Label>{t("common.city")}</Label>
              <Input value={form.city} onChange={set("city")} />
            </div>
          </div>
          <div className="space-y-1">
            <Label>{t("common.address")}</Label>
            <Input value={form.address} onChange={set("address")} />
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")}</Label>
            <Textarea value={form.notes} onChange={set("notes")} rows={2} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{editingId ? t("common.save") : t("common.create")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Supplier Payments & Account Statement Dialog */}
      <Dialog open={!!paySupplier} onOpenChange={(o) => !o && setPaySupplier(null)} className="max-w-2xl">
        <DialogHeader className="no-print">
          <DialogTitle>{t("suppliers.statement")} — {paySupplier?.name}</DialogTitle>
          <DialogDescription>
            {t("suppliers.balance")}: <span className="font-bold text-foreground">{formatCurrency(activeBalance)}</span>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {/* Print-only shop & supplier statement header */}
          <div className="hidden print:flex items-start justify-between border-b pb-3 text-xs">
            <div>
              <p className="text-base font-bold">{ledgerShop?.shop_name || "PhoneShop Pro"}</p>
              {ledgerShop?.shop_address && <p>{ledgerShop.shop_address}</p>}
              {ledgerShop?.shop_phone && <p dir="ltr">{ledgerShop.shop_phone}</p>}
            </div>
            <div className="text-end">
              <p className="text-sm font-bold">{t("suppliers.statement")}</p>
              <p className="font-semibold">{paySupplier?.name}</p>
              {paySupplier?.phone && <p dir="ltr">{paySupplier.phone}</p>}
              <p>{t("suppliers.balance")}: <strong>{formatCurrency(activeBalance)}</strong></p>
            </div>
          </div>

          {canManage && (
            <form onSubmit={handleRecordPayment} className="grid gap-2.5 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2 no-print">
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
                <Label>{t("suppliers.reference")}</Label>
                <Input
                  value={payForm.reference}
                  onChange={(e) => setPayForm((f) => ({ ...f, reference: e.target.value }))}
                  dir="ltr"
                  placeholder="CHQ / VIR / #..."
                />
              </div>
              <div className="space-y-1">
                <Label>{t("common.notes")}</Label>
                <Input
                  value={payForm.notes}
                  onChange={(e) => setPayForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <Button type="submit" size="sm">
                  <CreditCard className="size-4" />
                  {t("suppliers.recordPayment")}
                </Button>
              </div>
            </form>
          )}

          {ledgerPOs.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground">{t("nav.purchaseOrders")} ({ledgerPOs.length})</p>
              <div className="max-h-40 space-y-1.5 overflow-y-auto print:max-h-none text-xs">
                {ledgerPOs.map((po) => (
                  <div key={po.id} className="flex items-center justify-between rounded-lg border px-2.5 py-1.5">
                    <div>
                      <span className="font-mono font-semibold" dir="ltr">{po.poNumber}</span>
                      <span className="ms-2 text-muted-foreground">{formatDate(po.createdAt)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{t(`poStatus.${po.status}`)}</Badge>
                      <span className="font-bold">{formatCurrency(po.subtotal)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-muted-foreground">{t("suppliers.payments")}</p>
            <div className="max-h-56 space-y-2 overflow-y-auto print:max-h-none text-sm">
              {(paymentsData?.payments ?? []).map(
                (p: { id: string; amount: number; paymentMethod: string; reference?: string; notes?: string; paidAt: string; createdBy?: { name: string } }) => (
                  <div key={p.id} className="flex items-center justify-between rounded-lg border p-2.5">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-emerald-600">{formatCurrency(p.amount)}</span>
                        <Badge variant="secondary">{t(`payment.${p.paymentMethod}`)}</Badge>
                        {p.reference && <span className="font-mono text-xs text-muted-foreground" dir="ltr">{p.reference}</span>}
                      </div>
                      {p.notes && <p className="mt-0.5 text-xs text-muted-foreground">{p.notes}</p>}
                    </div>
                    <div className="text-end text-xs text-muted-foreground">
                      <p>{formatDateTime(p.paidAt)}</p>
                      {p.createdBy?.name && <p>{p.createdBy.name}</p>}
                    </div>
                  </div>
                )
              )}
              {(!paymentsData?.payments || paymentsData.payments.length === 0) && (
                <p className="py-4 text-center text-xs text-muted-foreground">{t("common.noResults")}</p>
              )}
            </div>
          </div>

          <DialogFooter className="no-print">
            <Button variant="outline" onClick={() => setPaySupplier(null)}>{t("common.close")}</Button>
            <Button onClick={() => window.print()}>
              <Printer className="size-4" />
              {t("suppliers.printStatement")}
            </Button>
          </DialogFooter>
        </div>
      </Dialog>

      <Dialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
        <DialogHeader>
          <DialogTitle>{t("common.confirmDelete")}</DialogTitle>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setDeleteId(null)}>{t("common.cancel")}</Button>
          <Button variant="destructive" onClick={handleDelete}>{t("common.delete")}</Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
