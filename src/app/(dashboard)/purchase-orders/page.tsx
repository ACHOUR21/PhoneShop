"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, MessageCircle, PackageCheck, Plus, Printer, Search, Send, ShoppingBag, Sparkles, Trash2, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { POStatusBadge } from "@/components/ui/status-badge";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { PO_STATUSES } from "@/lib/constants";
import { formatCurrency, formatDate } from "@/lib/utils";

interface POItem {
  id: string;
  productId?: string | null;
  name: string;
  quantity: number;
  received: number;
  unitCost: number;
  total: number;
}

interface PO {
  id: string;
  poNumber: string;
  supplierId?: string | null;
  supplier: string;
  supplierRef?: {
    id: string;
    name: string;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    city?: string | null;
  } | null;
  status: string;
  subtotal: number;
  expectedDate?: string;
  notes?: string | null;
  createdAt: string;
  items: POItem[];
}

interface DraftItem {
  productId: string;
  name: string;
  quantity: number;
  unitCost: number;
}

export default function PurchaseOrdersPage() {
  const { t } = useTranslation();
  const canManage = usePermission("purchasing.manage");
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [receivePO, setReceivePO] = useState<PO | null>(null);
  const [printPO, setPrintPO] = useState<PO | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, number>>({});

  const [supplierId, setSupplierId] = useState("");
  const [supplier, setSupplier] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<DraftItem[]>([{ productId: "", name: "", quantity: 1, unitCost: 0 }]);

  const { data, isLoading } = useQuery({
    queryKey: ["purchase-orders", search, statusFilter, page],
    queryFn: async () => {
      const params = new URLSearchParams({ search, status: statusFilter, page: String(page), limit: "15" });
      return (await fetch(`/api/purchase-orders?${params}`)).json();
    },
  });

  const { data: productsData } = useQuery({
    queryKey: ["products-po-select"],
    queryFn: async () => (await fetch("/api/products?limit=200")).json(),
  });

  const { data: suppliersData } = useQuery({
    queryKey: ["suppliers-po-select"],
    queryFn: async () => (await fetch("/api/suppliers?limit=200")).json(),
  });

  const orders: PO[] = data?.data ?? [];
  const shop = data?.shop;
  const products: { id: string; sku: string; name: string; costPrice: number }[] = productsData?.data ?? [];
  const suppliers: { id: string; name: string }[] = suppliersData?.data ?? [];

  function updateItem(idx: number, k: keyof DraftItem, v: string | number) {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, [k]: v } : it)));
  }

  function selectProduct(idx: number, productId: string) {
    const p = products.find((x) => x.id === productId);
    setItems((prev) =>
      prev.map((it, i) =>
        i === idx
          ? {
              ...it,
              productId,
              name: p ? p.name : it.name,
              unitCost: p ? p.costPrice : it.unitCost,
            }
          : it
      )
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const cleanItems = items.filter((i) => i.name.trim());
    if (cleanItems.length === 0) {
      toast.error(t("sales.cartEmpty"));
      return;
    }
    const res = await fetch("/api/purchase-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        supplierId: supplierId || null,
        supplier,
        status: "ORDERED",
        expectedDate: expectedDate || null,
        notes,
        items: cleanItems.map((i) => ({
          productId: i.productId || null,
          name: i.name,
          quantity: Number(i.quantity) || 1,
          unitCost: Number(i.unitCost) || 0,
        })),
      }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setDialogOpen(false);
    setSupplierId("");
    setSupplier("");
    setExpectedDate("");
    setNotes("");
    setItems([{ productId: "", name: "", quantity: 1, unitCost: 0 }]);
    queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
  }

  async function updateStatus(id: string, status: string, addToStock = false) {
    const res = await fetch(`/api/purchase-orders/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, addToStock }),
    });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.saved"));
    queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
    queryClient.invalidateQueries({ queryKey: ["products"] });
  }

  function openReceiveModal(po: PO) {
    const initial: Record<string, number> = {};
    for (const it of po.items) {
      initial[it.id] = Math.max(0, it.quantity - (it.received ?? 0));
    }
    setReceiveQtys(initial);
    setReceivePO(po);
  }

  async function submitPartialReceive(e: React.FormEvent) {
    e.preventDefault();
    if (!receivePO) return;
    const receivedItems = Object.entries(receiveQtys)
      .filter(([, qty]) => qty > 0)
      .map(([itemId, qty]) => ({ itemId, qty }));
    if (receivedItems.length === 0) {
      toast.error(t("common.error"));
      return;
    }
    const res = await fetch(`/api/purchase-orders/${receivePO.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ receivedItems, addToStock: true }),
    });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.saved"));
    setReceivePO(null);
    queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
    queryClient.invalidateQueries({ queryKey: ["products"] });
  }

  async function handleDelete() {
    if (!deleteId) return;
    const res = await fetch(`/api/purchase-orders/${deleteId}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.deleted"));
    setDeleteId(null);
    queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
  }

  async function fillFromLowStock() {
    const res = await fetch("/api/products?lowStock=1&limit=100");
    if (!res.ok) return;
    const d = await res.json();
    const low: { id: string; name: string; costPrice: number; quantity: number; minQuantity: number }[] = d.data ?? [];
    if (low.length === 0) {
      toast.info(t("po.noLowStock"));
      return;
    }
    setItems(
      low.map((p) => ({
        productId: p.id,
        name: p.name,
        quantity: Math.max(5, p.minQuantity * 2 - p.quantity),
        unitCost: p.costPrice,
      }))
    );
    setDialogOpen(true);
  }

  return (
    <div>
      <PageHeader
        title={t("po.title")}
        description={t("po.subtitle")}
        action={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={fillFromLowStock}>
                <Sparkles className="size-4 text-amber-500" />
                {t("po.autoFillLowStock")}
              </Button>
              <Button onClick={() => setDialogOpen(true)}>
                <Plus className="size-4" />
                {t("po.new")}
              </Button>
            </div>
          ) : undefined
        }
      />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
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
        <Select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="sm:w-48"
        >
          <option value="">{t("common.all")}</option>
          {PO_STATUSES.map((s) => (
            <option key={s} value={s}>{t(`poStatus.${s}`)}</option>
          ))}
        </Select>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : orders.length === 0 ? (
        <EmptyState icon={<ShoppingBag className="size-10" />} title={t("po.noOrders")} />
      ) : (
        <>
          <div className="grid gap-4">
            {orders.map((po) => {
              const supplierPhone = po.supplierRef?.phone?.replace(/[^0-9]/g, "") ?? "";
              const waText = encodeURIComponent(
                `${shop?.shop_name || "PhoneShop Pro"} — ${t("po.title")} ${po.poNumber}\n` +
                  po.items.map((it) => `• ${it.name} x${it.quantity} (${formatCurrency(it.unitCost)})`).join("\n") +
                  `\n${t("common.total")}: ${formatCurrency(po.subtotal)}` +
                  (po.expectedDate ? `\n${t("po.expected")}: ${formatDate(po.expectedDate)}` : "")
              );
              return (
                <Card key={po.id}>
                  <CardContent className="pt-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-mono text-sm font-bold" dir="ltr">{po.poNumber}</p>
                        <p className="text-sm font-medium">{po.supplier}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatDate(po.createdAt)}
                          {po.expectedDate ? ` — ${t("po.expected")}: ${formatDate(po.expectedDate)}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <POStatusBadge status={po.status} />
                        <span className="font-bold text-primary">{formatCurrency(po.subtotal)}</span>
                      </div>
                    </div>
                    <div className="mt-3 space-y-1 rounded-lg bg-muted/40 p-3 text-sm">
                      {po.items.map((it) => (
                        <div key={it.id} className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            {it.name} × {it.quantity}
                            <span className="ms-2 text-xs text-muted-foreground">
                              ({t("po.receivedQty")}: {it.received ?? 0}/{it.quantity})
                            </span>
                          </span>
                          <span>{formatCurrency(it.total)}</span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => setPrintPO(po)}>
                        <Printer className="size-4" />
                        {t("po.printOrder")}
                      </Button>
                      {supplierPhone && (
                        <a href={`https://wa.me/${supplierPhone}?text=${waText}`} target="_blank" rel="noreferrer">
                          <Button size="sm" variant="outline" type="button">
                            <MessageCircle className="size-4 text-emerald-600" />
                            {t("po.whatsappSupplier")}
                          </Button>
                        </a>
                      )}
                      {canManage && (
                        <>
                          {po.status === "DRAFT" && (
                            <Button size="sm" variant="outline" onClick={() => updateStatus(po.id, "ORDERED")}>
                              <Send className="size-4" />
                              {t("poStatus.ORDERED")}
                            </Button>
                          )}
                          {po.status !== "RECEIVED" && po.status !== "CANCELLED" && (
                            <>
                              <Button size="sm" variant="outline" onClick={() => openReceiveModal(po)}>
                                <PackageCheck className="size-4" />
                                {t("po.receivePartial")}
                              </Button>
                              <Button size="sm" onClick={() => updateStatus(po.id, "RECEIVED", true)}>
                                <CheckCircle2 className="size-4" />
                                {t("po.markReceived")}
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => updateStatus(po.id, "CANCELLED")}>
                                <XCircle className="size-4 text-destructive" />
                                {t("common.cancel")}
                              </Button>
                            </>
                          )}
                          <Button size="sm" variant="ghost" className="ms-auto" onClick={() => setDeleteId(po.id)}>
                            <Trash2 className="size-4 text-destructive" />
                          </Button>
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
          <Pagination
            page={data?.page ?? 1}
            totalPages={data?.totalPages ?? 1}
            total={data?.total}
            onPageChange={setPage}
          />
        </>
      )}

      {/* Create PO dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("po.new")}</DialogTitle>
          <DialogDescription>{t("po.subtitle")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label>{t("nav.suppliers")}</Label>
              <Select
                value={supplierId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSupplierId(id);
                  const found = suppliers.find((s) => s.id === id);
                  if (found) setSupplier(found.name);
                }}
              >
                <option value="">—</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{t("po.supplier")} *</Label>
              <Input value={supplier} onChange={(e) => setSupplier(e.target.value)} required />
            </div>
            <div className="space-y-1">
              <Label>{t("po.expected")}</Label>
              <Input type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
            </div>
          </div>
          <div className="space-y-2">
            <Label>{t("sales.items")} *</Label>
            {items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2">
                <Select
                  className="col-span-4"
                  value={it.productId}
                  onChange={(e) => selectProduct(idx, e.target.value)}
                >
                  <option value="">{t("sales.selectProduct")}</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>
                  ))}
                </Select>
                <Input
                  className="col-span-4"
                  placeholder={t("common.name")}
                  value={it.name}
                  onChange={(e) => updateItem(idx, "name", e.target.value)}
                />
                <Input
                  className="col-span-2"
                  type="number"
                  min="1"
                  placeholder={t("sales.quantity")}
                  value={it.quantity}
                  onChange={(e) => updateItem(idx, "quantity", e.target.value)}
                />
                <Input
                  className="col-span-2"
                  type="number"
                  min="0"
                  placeholder={t("sales.unitPrice")}
                  value={it.unitCost}
                  onChange={(e) => updateItem(idx, "unitCost", e.target.value)}
                />
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setItems((p) => [...p, { productId: "", name: "", quantity: 1, unitCost: 0 }])}
            >
              <Plus className="size-4" />
              {t("sales.addItem")}
            </Button>
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")}</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.create")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Partial receive dialog */}
      <Dialog open={!!receivePO} onOpenChange={(o) => !o && setReceivePO(null)}>
        <DialogHeader>
          <DialogTitle>{t("po.receivePartial")} — {receivePO?.poNumber}</DialogTitle>
          <DialogDescription>{receivePO?.supplier}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submitPartialReceive} className="space-y-3">
          {(receivePO?.items ?? []).map((it) => {
            const remaining = Math.max(0, it.quantity - (it.received ?? 0));
            return (
              <div key={it.id} className="flex items-center justify-between gap-2 rounded-lg border p-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{it.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {t("po.receivedQty")}: {it.received ?? 0}/{it.quantity}
                  </p>
                </div>
                <Input
                  type="number"
                  min="0"
                  max={remaining}
                  className="w-24"
                  value={receiveQtys[it.id] ?? 0}
                  onChange={(e) => setReceiveQtys((q) => ({ ...q, [it.id]: Number(e.target.value) || 0 }))}
                  disabled={remaining === 0}
                />
              </div>
            );
          })}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setReceivePO(null)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.save")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Printable Purchase Order dialog */}
      <Dialog open={!!printPO} onOpenChange={(o) => !o && setPrintPO(null)} className="max-w-2xl">
        <DialogHeader className="no-print">
          <DialogTitle>{t("po.printOrder")} — {printPO?.poNumber}</DialogTitle>
        </DialogHeader>
        {printPO && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-3">
              <div>
                <p className="text-lg font-bold">{shop?.shop_name || "PhoneShop Pro"}</p>
                {shop?.shop_address && <p className="text-xs text-muted-foreground">{shop.shop_address}</p>}
                {shop?.shop_phone && <p className="text-xs text-muted-foreground" dir="ltr">{shop.shop_phone}</p>}
                {shop?.shop_tax_id && <p className="text-xs text-muted-foreground" dir="ltr">{shop.shop_tax_id}</p>}
              </div>
              <div className="text-end">
                <p className="text-base font-bold">{t("po.printTitle")}</p>
                <p className="font-mono text-xs font-semibold" dir="ltr">{printPO.poNumber}</p>
                <p className="text-xs text-muted-foreground">{formatDate(printPO.createdAt)}</p>
                {printPO.expectedDate && (
                  <p className="text-xs text-muted-foreground">
                    {t("po.expected")}: {formatDate(printPO.expectedDate)}
                  </p>
                )}
              </div>
            </div>

            <div className="rounded-lg border p-3 text-xs space-y-1">
              <p className="font-semibold text-muted-foreground">{t("po.supplier")}</p>
              <p className="text-sm font-bold">{printPO.supplierRef?.name || printPO.supplier}</p>
              {printPO.supplierRef?.phone && <p dir="ltr">{printPO.supplierRef.phone}</p>}
              {(printPO.supplierRef?.address || printPO.supplierRef?.city) && (
                <p className="text-muted-foreground">
                  {[printPO.supplierRef.address, printPO.supplierRef.city].filter(Boolean).join(", ")}
                </p>
              )}
            </div>

            <div className="overflow-hidden rounded-lg border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="p-2 text-start">{t("inventory.product")}</th>
                    <th className="p-2 text-center">{t("sales.quantity")}</th>
                    <th className="p-2 text-end">{t("inventory.costPrice")}</th>
                    <th className="p-2 text-end">{t("common.total")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {printPO.items.map((it) => (
                    <tr key={it.id}>
                      <td className="p-2 font-medium">{it.name}</td>
                      <td className="p-2 text-center">{it.quantity}</td>
                      <td className="p-2 text-end">{formatCurrency(it.unitCost)}</td>
                      <td className="p-2 text-end font-semibold">{formatCurrency(it.total)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t bg-muted/30">
                  <tr>
                    <td colSpan={3} className="p-2 text-end font-bold">{t("common.total")}</td>
                    <td className="p-2 text-end text-sm font-bold text-primary">{formatCurrency(printPO.subtotal)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {printPO.notes && (
              <p className="rounded-lg bg-muted/40 p-2.5 text-xs">
                <strong>{t("common.notes")}:</strong> {printPO.notes}
              </p>
            )}

            <div className="grid grid-cols-2 gap-6 pt-6 text-center text-xs">
              <div className="border-t pt-2">{t("tradeIn.shopSignature")}</div>
              <div className="border-t pt-2">{t("po.supplierSignature")}</div>
            </div>

            <DialogFooter className="no-print">
              <Button variant="outline" onClick={() => setPrintPO(null)}>{t("common.close")}</Button>
              <Button onClick={() => window.print()}>
                <Printer className="size-4" />
                {t("common.print")}
              </Button>
            </DialogFooter>
          </div>
        )}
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
