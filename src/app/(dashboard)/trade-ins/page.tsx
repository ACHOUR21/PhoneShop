"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Printer, RefreshCw, Search, Trash2 } from "lucide-react";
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
import { formatCurrency, formatDate } from "@/lib/utils";

interface TradeInRow {
  id: string;
  referenceNumber: string;
  sellerName: string;
  sellerPhone: string;
  sellerIdNumber: string;
  brand: string;
  model: string;
  storage?: string;
  color?: string;
  imei: string;
  batteryHealth?: number;
  conditionNotes?: string;
  buyPrice: number;
  resalePrice: number;
  paymentMethod: string;
  status: string;
  createdAt: string;
}

const EMPTY = {
  sellerName: "",
  sellerPhone: "",
  sellerIdNumber: "",
  brand: "",
  model: "",
  storage: "",
  color: "",
  imei: "",
  batteryHealth: "",
  conditionNotes: "",
  buyPrice: "",
  resalePrice: "",
  paymentMethod: "cash",
  notes: "",
  addToInventory: true,
};

export default function TradeInsPage() {
  const { t } = useTranslation();
  const canEdit = usePermission("inventory.edit");
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [printId, setPrintId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<TradeInRow | null>(null);
  const [editForm, setEditForm] = useState({ resalePrice: "", status: "IN_STOCK", notes: "" });
  const [form, setFormState] = useState(EMPTY);

  const { data, isLoading } = useQuery({
    queryKey: ["trade-ins", search, status, page],
    queryFn: async () => {
      const params = new URLSearchParams({ search, status, page: String(page), limit: "20" });
      return (await fetch(`/api/trade-ins?${params}`)).json();
    },
  });

  const { data: printData } = useQuery({
    queryKey: ["trade-in-print", printId],
    queryFn: async () => (await fetch(`/api/trade-ins/${printId}`)).json(),
    enabled: !!printId,
  });

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setFormState((f) => ({ ...f, [k]: e.target.value }));

  function openEdit(it: TradeInRow & { notes?: string }) {
    setEditingItem(it);
    setEditForm({
      resalePrice: String(it.resalePrice ?? 0),
      status: it.status ?? "IN_STOCK",
      notes: it.notes ?? "",
    });
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editingItem) return;
    const res = await fetch(`/api/trade-ins/${editingItem.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        resalePrice: Number(editForm.resalePrice) || 0,
        status: editForm.status,
        notes: editForm.notes,
      }),
    });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.saved"));
    setEditingItem(null);
    queryClient.invalidateQueries({ queryKey: ["trade-ins"] });
    queryClient.invalidateQueries({ queryKey: ["products"] });
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/trade-ins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        batteryHealth: form.batteryHealth ? Number(form.batteryHealth) : null,
        buyPrice: Number(form.buyPrice) || 0,
        resalePrice: Number(form.resalePrice) || 0,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setDialogOpen(false);
    setFormState(EMPTY);
    setPrintId(d.tradeIn.id);
    queryClient.invalidateQueries({ queryKey: ["trade-ins"] });
    queryClient.invalidateQueries({ queryKey: ["products"] });
  }

  async function handleDelete() {
    if (!deleteId) return;
    const res = await fetch(`/api/trade-ins/${deleteId}`, { method: "DELETE" });
    if (res.ok) {
      toast.success(t("common.deleted"));
      setDeleteId(null);
      queryClient.invalidateQueries({ queryKey: ["trade-ins"] });
    }
  }

  const items: TradeInRow[] = data?.data ?? [];
  const doc = printData?.tradeIn as TradeInRow | undefined;
  const shop = printData?.shop;

  return (
    <div>
      <PageHeader
        title={t("tradeIn.title")}
        description={t("tradeIn.subtitle")}
        action={
          canEdit ? (
            <Button onClick={() => setDialogOpen(true)}>
              <Plus className="size-4" />
              {t("tradeIn.new")}
            </Button>
          ) : undefined
        }
      />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t("common.search")}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="ps-9"
          />
        </div>
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="sm:w-44">
          <option value="">{t("common.all")}</option>
          <option value="IN_STOCK">IN_STOCK</option>
          <option value="SOLD">SOLD</option>
          <option value="RETURNED">RETURNED</option>
        </Select>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : items.length === 0 ? (
        <EmptyState icon={<RefreshCw className="size-10" />} title={t("tradeIn.empty")} />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("tradeIn.ref")}</TableHead>
                <TableHead>{t("tradeIn.seller")}</TableHead>
                <TableHead>{t("repairs.device")}</TableHead>
                <TableHead>IMEI</TableHead>
                <TableHead>{t("tradeIn.buyPrice")}</TableHead>
                <TableHead>{t("tradeIn.resalePrice")}</TableHead>
                <TableHead>{t("common.status")}</TableHead>
                <TableHead>{t("common.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((it) => (
                <TableRow key={it.id}>
                  <TableCell className="font-mono text-xs font-semibold" dir="ltr">{it.referenceNumber}</TableCell>
                  <TableCell>
                    <p className="text-xs font-medium">{it.sellerName}</p>
                    <p className="text-[11px] text-muted-foreground" dir="ltr">
                      {it.sellerPhone} · CNI: {it.sellerIdNumber}
                    </p>
                  </TableCell>
                  <TableCell className="text-xs">
                    {it.brand} {it.model} {it.storage ?? ""}
                    {it.batteryHealth != null && <span className="ms-1 text-muted-foreground">({it.batteryHealth}%)</span>}
                  </TableCell>
                  <TableCell className="font-mono text-xs" dir="ltr">{it.imei}</TableCell>
                  <TableCell className="text-xs font-semibold">{formatCurrency(it.buyPrice)}</TableCell>
                  <TableCell className="text-xs font-semibold text-primary">{formatCurrency(it.resalePrice)}</TableCell>
                  <TableCell>
                    <Badge variant={it.status === "IN_STOCK" ? "success" : "secondary"}>{it.status}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="icon-sm" variant="ghost" title={t("tradeIn.printAgreement")} onClick={() => setPrintId(it.id)}>
                        <Printer className="size-4" />
                      </Button>
                      {canEdit && (
                        <>
                          <Button size="icon-sm" variant="ghost" title={t("common.edit")} onClick={() => openEdit(it)}>
                            <Pencil className="size-4" />
                          </Button>
                          <Button size="icon-sm" variant="ghost" onClick={() => setDeleteId(it.id)}>
                            <Trash2 className="size-4 text-destructive" />
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pagination page={data?.page ?? 1} totalPages={data?.totalPages ?? 1} total={data?.total} onPageChange={setPage} />
        </>
      )}

      {/* Create Trade-In modal */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("tradeIn.new")}</DialogTitle>
          <DialogDescription>{t("tradeIn.subtitle")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>{t("tradeIn.sellerName")} *</Label>
            <Input value={form.sellerName} onChange={set("sellerName")} required />
          </div>
          <div className="space-y-1">
            <Label>{t("common.phone")} *</Label>
            <Input value={form.sellerPhone} onChange={set("sellerPhone")} dir="ltr" required />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>{t("tradeIn.sellerId")} *</Label>
            <Input value={form.sellerIdNumber} onChange={set("sellerIdNumber")} dir="ltr" required placeholder="CNI / Passport Number" />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.brand")} *</Label>
            <Input value={form.brand} onChange={set("brand")} required placeholder="Apple / Samsung" />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.model")} *</Label>
            <Input value={form.model} onChange={set("model")} required placeholder="iPhone 14 Pro" />
          </div>
          <div className="space-y-1">
            <Label>{t("tradeIn.storage")}</Label>
            <Input value={form.storage} onChange={set("storage")} placeholder="128GB / 256GB" dir="ltr" />
          </div>
          <div className="space-y-1">
            <Label>{t("tradeIn.batteryHealth")}</Label>
            <Input type="number" min="0" max="100" value={form.batteryHealth} onChange={set("batteryHealth")} placeholder="88" />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>IMEI *</Label>
            <Input value={form.imei} onChange={set("imei")} dir="ltr" className="font-mono" required />
          </div>
          <div className="space-y-1">
            <Label>{t("tradeIn.buyPrice")} *</Label>
            <Input type="number" min="0" value={form.buyPrice} onChange={set("buyPrice")} required />
          </div>
          <div className="space-y-1">
            <Label>{t("tradeIn.resalePrice")} *</Label>
            <Input type="number" min="0" value={form.resalePrice} onChange={set("resalePrice")} required />
          </div>
          <div className="space-y-1">
            <Label>{t("sales.paymentMethod")}</Label>
            <Select value={form.paymentMethod} onChange={set("paymentMethod")}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>{t(`payment.${m}`)}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1 flex items-end pb-2">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={form.addToInventory}
                onChange={(e) => setFormState((f) => ({ ...f, addToInventory: e.target.checked }))}
              />
              {t("tradeIn.autoInventory")}
            </label>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>{t("repairs.conditionNotes")}</Label>
            <Textarea value={form.conditionNotes} onChange={set("conditionNotes")} rows={2} />
          </div>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.create")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Printable Legal Buyback Agreement */}
      <Dialog open={!!printId} onOpenChange={(o) => !o && setPrintId(null)} className="max-w-xl">
        <DialogHeader className="no-print">
          <DialogTitle>{t("tradeIn.agreementTitle")}</DialogTitle>
        </DialogHeader>
        {doc && (
          <div className="space-y-4 text-sm">
            <div className="border-b pb-3 text-center">
              <p className="text-lg font-bold">{shop?.shop_name || "PhoneShop Pro"}</p>
              {shop?.shop_address && <p className="text-xs text-muted-foreground">{shop.shop_address}</p>}
              {shop?.shop_phone && <p className="text-xs text-muted-foreground" dir="ltr">{shop.shop_phone}</p>}
              <p className="mt-2 font-bold text-base">{t("tradeIn.agreementTitle")}</p>
              <p className="font-mono text-xs text-muted-foreground" dir="ltr">
                {doc.referenceNumber} — {formatDate(doc.createdAt)}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-lg border p-3 text-xs">
              <div><span className="text-muted-foreground">{t("tradeIn.sellerName")}:</span> <strong>{doc.sellerName}</strong></div>
              <div><span className="text-muted-foreground">{t("common.phone")}:</span> <strong dir="ltr">{doc.sellerPhone}</strong></div>
              <div className="col-span-2"><span className="text-muted-foreground">{t("tradeIn.sellerId")}:</span> <strong className="font-mono" dir="ltr">{doc.sellerIdNumber}</strong></div>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-lg border p-3 text-xs">
              <div><span className="text-muted-foreground">{t("repairs.device")}:</span> <strong>{doc.brand} {doc.model} {doc.storage ?? ""}</strong></div>
              <div><span className="text-muted-foreground">IMEI:</span> <strong className="font-mono" dir="ltr">{doc.imei}</strong></div>
              {doc.batteryHealth != null && <div><span className="text-muted-foreground">{t("tradeIn.batteryHealth")}:</span> <strong>{doc.batteryHealth}%</strong></div>}
              <div><span className="text-muted-foreground">{t("tradeIn.buyPrice")}:</span> <strong className="text-primary">{formatCurrency(doc.buyPrice)}</strong></div>
              {doc.conditionNotes && <div className="col-span-2"><span className="text-muted-foreground">{t("repairs.conditionNotes")}:</span> {doc.conditionNotes}</div>}
            </div>

            <p className="rounded-lg bg-muted/40 p-3 text-xs leading-relaxed">
              {t("tradeIn.legalDeclaration")}
            </p>

            <div className="grid grid-cols-2 gap-6 pt-6 text-center text-xs">
              <div className="border-t pt-2">{t("tradeIn.sellerSignature")}</div>
              <div className="border-t pt-2">{t("tradeIn.shopSignature")}</div>
            </div>

            <DialogFooter className="no-print">
              <Button variant="outline" onClick={() => setPrintId(null)}>{t("common.close")}</Button>
              <Button onClick={() => window.print()}>
                <Printer className="size-4" />
                {t("common.print")}
              </Button>
            </DialogFooter>
          </div>
        )}
      </Dialog>

      {/* Edit Trade-In modal */}
      <Dialog open={!!editingItem} onOpenChange={(o) => !o && setEditingItem(null)}>
        <DialogHeader>
          <DialogTitle>
            {t("common.edit")} — {editingItem?.referenceNumber}
          </DialogTitle>
          <DialogDescription>
            {editingItem?.brand} {editingItem?.model} ({editingItem?.imei})
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleUpdate} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>{t("tradeIn.resalePrice")}</Label>
              <Input
                type="number"
                min="0"
                value={editForm.resalePrice}
                onChange={(e) => setEditForm((f) => ({ ...f, resalePrice: e.target.value }))}
                required
              />
            </div>
            <div className="space-y-1">
              <Label>{t("common.status")}</Label>
              <Select
                value={editForm.status}
                onChange={(e) => setEditForm((f) => ({ ...f, status: e.target.value }))}
              >
                <option value="IN_STOCK">IN_STOCK</option>
                <option value="SOLD">SOLD</option>
                <option value="RETURNED">RETURNED</option>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")}</Label>
            <Textarea
              value={editForm.notes}
              onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))}
              rows={2}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditingItem(null)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit">{t("common.save")}</Button>
          </DialogFooter>
        </form>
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
