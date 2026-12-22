"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Barcode,
  CreditCard,
  Lock,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
  Unlock,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { SaleStatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { PAYMENT_METHODS, SALE_STATUSES } from "@/lib/constants";
import { formatCurrency, formatDateTime } from "@/lib/utils";

interface Product {
  id: string;
  sku: string;
  name: string;
  sellPrice: number;
  quantity: number;
}

interface CartItem {
  productId?: string;
  name: string;
  quantity: number;
  unitPrice: number;
  maxStock?: number;
  imei?: string;
}

interface SaleRow {
  id: string;
  invoiceNumber: string;
  customer?: { name: string; phone?: string } | null;
  cashier?: { name: string } | null;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paymentMethod: string;
  amountPaid: number;
  status: string;
  createdAt: string;
  items: { id: string; name: string; quantity: number; unitPrice: number; total: number }[];
}

export default function SalesPage() {
  const { t } = useTranslation();
  const canCreate = usePermission("sales.create");
  const canRefund = usePermission("sales.refund");
  const queryClient = useQueryClient();

  const [cart, setCart] = useState<CartItem[]>([]);
  const [search, setSearch] = useState("");
  const [barcode, setBarcode] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [discount, setDiscount] = useState("0");
  const [taxRate, setTaxRate] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [amountPaid, setAmountPaid] = useState("");

  // Custom item modal
  const [customOpen, setCustomOpen] = useState(false);
  const [customItem, setCustomItem] = useState({ name: "", unitPrice: "", quantity: "1" });

  // Sales list filters & modals
  const [salesSearch, setSalesSearch] = useState("");
  const [salesStatus, setSalesStatus] = useState("");
  const [salesPage, setSalesPage] = useState(1);
  const [receiptSaleId, setReceiptSaleId] = useState<string | null>(null);
  const [refundSale, setRefundSale] = useState<SaleRow | null>(null);
  const [refundReason, setRefundReason] = useState("");

  // Cash shift modals
  const [shiftModal, setShiftModal] = useState<"open" | "close" | null>(null);
  const [shiftCash, setShiftCash] = useState("0");
  const [shiftNotes, setShiftNotes] = useState("");

  const { data: productsData } = useQuery({
    queryKey: ["products-pos", search],
    queryFn: async () => (await fetch(`/api/products?search=${encodeURIComponent(search)}&limit=50`)).json(),
  });

  const { data: salesData } = useQuery({
    queryKey: ["sales", salesSearch, salesStatus, salesPage],
    queryFn: async () => {
      const params = new URLSearchParams({
        search: salesSearch,
        status: salesStatus,
        page: String(salesPage),
        limit: "15",
      });
      return (await fetch(`/api/sales?${params}`)).json();
    },
  });

  const { data: customersData } = useQuery({
    queryKey: ["customers-list"],
    queryFn: async () => (await fetch("/api/customers?limit=200")).json(),
  });

  const { data: receiptData } = useQuery({
    queryKey: ["sale-receipt", receiptSaleId],
    queryFn: async () => (await fetch(`/api/sales/${receiptSaleId}`)).json(),
    enabled: !!receiptSaleId,
  });

  const { data: shiftData } = useQuery({
    queryKey: ["cash-shift-active"],
    queryFn: async () => (await fetch("/api/cash-shifts?active=1")).json(),
  });

  const products: Product[] = productsData?.data ?? [];
  const sales: SaleRow[] = salesData?.data ?? [];
  const activeShift = shiftData?.activeShift ?? null;

  const subtotal = cart.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const discountNum = Number(discount) || 0;
  const taxNum = Math.round(Math.max(0, subtotal - discountNum) * ((Number(taxRate) || 0) / 100));
  const total = Math.max(0, subtotal - discountNum + taxNum);
  const paid = amountPaid === "" ? total : Number(amountPaid) || 0;
  const change = Math.max(0, paid - total);
  const remainingDue = Math.max(0, total - paid);

  function addToCart(p: Product) {
    if (p.quantity <= 0) {
      toast.error(t("inventory.outOfStock"));
      return;
    }
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === p.id);
      if (existing) {
        if (existing.quantity + 1 > p.quantity) {
          toast.error(t("inventory.outOfStock"));
          return prev;
        }
        return prev.map((i) => (i.productId === p.id ? { ...i, quantity: i.quantity + 1, maxStock: p.quantity } : i));
      }
      return [...prev, { productId: p.id, name: p.name, quantity: 1, unitPrice: p.sellPrice, maxStock: p.quantity }];
    });
  }

  function handleBarcodeScan(e: React.FormEvent) {
    e.preventDefault();
    const code = barcode.trim().toLowerCase();
    if (!code) return;
    const match = products.find((p) => p.sku.toLowerCase() === code || p.name.toLowerCase() === code);
    if (!match) {
      toast.error(t("common.noResults"), { description: barcode });
      return;
    }
    addToCart(match);
    setBarcode("");
  }

  function addCustomItem(e: React.FormEvent) {
    e.preventDefault();
    if (!customItem.name.trim()) return;
    setCart((prev) => [
      ...prev,
      {
        name: customItem.name.trim(),
        quantity: Math.max(1, Number(customItem.quantity) || 1),
        unitPrice: Math.max(0, Number(customItem.unitPrice) || 0),
      },
    ]);
    setCustomItem({ name: "", unitPrice: "", quantity: "1" });
    setCustomOpen(false);
  }

  function updateQty(index: number, delta: number) {
    setCart((prev) =>
      prev
        .map((i, idx) => {
          if (idx !== index) return i;
          const next = i.quantity + delta;
          if (delta > 0 && i.maxStock !== undefined && next > i.maxStock) {
            toast.error(t("inventory.outOfStock"));
            return i;
          }
          return { ...i, quantity: next };
        })
        .filter((i) => i.quantity > 0)
    );
  }

  async function completeSale() {
    if (cart.length === 0) {
      toast.error(t("sales.cartEmpty"));
      return;
    }
    const res = await fetch("/api/sales", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId: customerId || null,
        items: cart.map(({ productId, name, quantity, unitPrice, imei }) => ({
          productId,
          name,
          quantity,
          unitPrice,
          imei: imei || undefined,
        })),
        discount: discountNum,
        tax: taxNum,
        paymentMethod,
        amountPaid: paid,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.success"), { description: d.sale.invoiceNumber });
    setCart([]);
    setDiscount("0");
    setAmountPaid("");
    setCustomerId("");
    setReceiptSaleId(d.sale.id);
    queryClient.invalidateQueries({ queryKey: ["sales"] });
    queryClient.invalidateQueries({ queryKey: ["products-pos"] });
    queryClient.invalidateQueries({ queryKey: ["cash-shift-active"] });
  }

  async function handleRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!refundSale) return;
    const res = await fetch(`/api/sales/${refundSale.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "refund", reason: refundReason }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setRefundSale(null);
    setRefundReason("");
    queryClient.invalidateQueries({ queryKey: ["sales"] });
    queryClient.invalidateQueries({ queryKey: ["products-pos"] });
  }

  async function handleSettleBalance(s: SaleRow) {
    const due = Math.max(0, s.total - s.amountPaid);
    if (due <= 0) return;
    const res = await fetch(`/api/sales/${s.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "pay", amount: due }),
    });
    if (res.ok) {
      toast.success(t("common.saved"));
      queryClient.invalidateQueries({ queryKey: ["sales"] });
    }
  }

  async function handleShiftSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (shiftModal === "open") {
      const res = await fetch("/api/cash-shifts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ openingCash: Number(shiftCash) || 0, notes: shiftNotes }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("common.saved"));
    } else if (shiftModal === "close" && activeShift) {
      const res = await fetch(`/api/cash-shifts/${activeShift.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ closingCash: Number(shiftCash) || 0, notes: shiftNotes }),
      });
      if (!res.ok) {
        toast.error(t("common.error"));
        return;
      }
      toast.success(t("common.saved"));
    }
    setShiftModal(null);
    setShiftCash("0");
    setShiftNotes("");
    queryClient.invalidateQueries({ queryKey: ["cash-shift-active"] });
  }

  const receiptSale = receiptData?.sale;
  const receiptShop = receiptData?.shop;

  return (
    <div>
      <PageHeader
        title={t("sales.title")}
        description={t("sales.subtitle")}
        action={
          canCreate ? (
            <div className="flex items-center gap-2">
              {activeShift ? (
                <Button variant="outline" size="sm" onClick={() => { setShiftCash(String(activeShift.expectedCash ?? 0)); setShiftModal("close"); }}>
                  <Lock className="size-4 text-emerald-600" />
                  {t("shift.close")} ({formatCurrency(activeShift.expectedCash ?? activeShift.openingCash)})
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={() => { setShiftCash("0"); setShiftModal("open"); }}>
                  <Unlock className="size-4" />
                  {t("shift.open")}
                </Button>
              )}
            </div>
          ) : undefined
        }
      />

      {canCreate && (
        <div className="grid gap-4 lg:grid-cols-5">
          {/* Product picker */}
          <Card className="lg:col-span-3">
            <CardHeader className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>{t("sales.selectProduct")}</CardTitle>
                <Button size="sm" variant="outline" onClick={() => setCustomOpen(true)}>
                  <Plus className="size-4" />
                  {t("sales.customItem")}
                </Button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="relative">
                  <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input placeholder={t("common.search")} value={search} onChange={(e) => setSearch(e.target.value)} className="ps-9" />
                </div>
                <form onSubmit={handleBarcodeScan} className="relative">
                  <Barcode className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder={t("sales.scanSku")}
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    className="ps-9 font-mono"
                    dir="ltr"
                  />
                </form>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid max-h-[420px] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
                {products.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => addToCart(p)}
                    disabled={p.quantity <= 0}
                    className="rounded-lg border p-3 text-start transition-colors hover:border-primary hover:bg-primary/5 disabled:opacity-50 cursor-pointer"
                  >
                    <p className="truncate text-sm font-medium">{p.name}</p>
                    <p className="font-mono text-[10px] text-muted-foreground" dir="ltr">{p.sku}</p>
                    <p className="mt-1 text-sm font-bold text-primary">{formatCurrency(p.sellPrice)}</p>
                    <p className="text-xs text-muted-foreground">
                      {t("inventory.quantity")}: {p.quantity}
                    </p>
                  </button>
                ))}
                {products.length === 0 && <p className="col-span-full text-center text-sm text-muted-foreground">{t("common.noResults")}</p>}
              </div>
            </CardContent>
          </Card>

          {/* Cart */}
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShoppingCart className="size-4" />
                {t("sales.items")} ({cart.reduce((s, i) => s + i.quantity, 0)})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1">
                <Label>{t("repairs.customer")} ({t("common.optional")})</Label>
                <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                  <option value="">—</option>
                  {(customersData?.data ?? []).map((c: { id: string; name: string; phone: string }) => (
                    <option key={c.id} value={c.id}>{c.name} — {c.phone}</option>
                  ))}
                </Select>
              </div>

              <div className="max-h-52 space-y-2 overflow-y-auto">
                {cart.length === 0 && <p className="text-center text-sm text-muted-foreground">{t("sales.cartEmpty")}</p>}
                {cart.map((item, idx) => (
                  <div key={idx} className="space-y-1 rounded-lg border p-2 text-sm">
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{item.name}</p>
                        <p className="text-xs text-muted-foreground">{formatCurrency(item.unitPrice)}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button size="icon-sm" variant="outline" onClick={() => updateQty(idx, -1)}><Minus className="size-3" /></Button>
                        <span className="w-6 text-center font-bold">{item.quantity}</span>
                        <Button size="icon-sm" variant="outline" onClick={() => updateQty(idx, 1)}><Plus className="size-3" /></Button>
                      </div>
                      <span className="w-20 text-end font-semibold">{formatCurrency(item.quantity * item.unitPrice)}</span>
                      <Button size="icon-sm" variant="ghost" onClick={() => setCart((p) => p.filter((_, i) => i !== idx))}>
                        <Trash2 className="size-3 text-destructive" />
                      </Button>
                    </div>
                    {item.productId && (
                      <Input
                        value={item.imei ?? ""}
                        onChange={(e) =>
                          setCart((prev) => prev.map((c, i) => (i === idx ? { ...c, imei: e.target.value } : c)))
                        }
                        placeholder="IMEI (optional)"
                        dir="ltr"
                        className="h-7 text-xs font-mono"
                      />
                    )}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label>{t("common.discount")}</Label>
                  <Input type="number" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>{t("common.tax")} (%)</Label>
                  <Input type="number" min="0" max="100" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>{t("sales.paymentMethod")}</Label>
                  <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>{t(`payment.${m}`)}</option>
                    ))}
                  </Select>
                </div>
              </div>
              <div className="space-y-1">
                <Label>{t("sales.amountPaid")}</Label>
                <Input type="number" min="0" placeholder={String(total)} value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} />
              </div>

              <div className="space-y-1 rounded-lg bg-muted/50 p-3 text-sm">
                <div className="flex justify-between"><span>{t("common.subtotal")}</span><span>{formatCurrency(subtotal)}</span></div>
                <div className="flex justify-between"><span>{t("common.discount")}</span><span>{formatCurrency(discountNum)}</span></div>
                {taxNum > 0 && <div className="flex justify-between"><span>{t("common.tax")} ({taxRate}%)</span><span>{formatCurrency(taxNum)}</span></div>}
                <div className="flex justify-between text-base font-bold"><span>{t("common.total")}</span><span className="text-primary">{formatCurrency(total)}</span></div>
                {remainingDue > 0 ? (
                  <div className="flex justify-between text-amber-600"><span>{t("repairs.balance")}</span><span>{formatCurrency(remainingDue)}</span></div>
                ) : (
                  <div className="flex justify-between text-emerald-600"><span>{t("sales.change")}</span><span>{formatCurrency(change)}</span></div>
                )}
              </div>

              <Button className="w-full" size="lg" onClick={completeSale} disabled={cart.length === 0}>
                {t("sales.complete")} — {formatCurrency(total)}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Sales history */}
      <Card className="mt-4">
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>{t("sales.history")}</CardTitle>
          <div className="flex gap-2">
            <Input
              placeholder={t("common.search")}
              value={salesSearch}
              onChange={(e) => { setSalesSearch(e.target.value); setSalesPage(1); }}
              className="w-48"
            />
            <Select value={salesStatus} onChange={(e) => { setSalesStatus(e.target.value); setSalesPage(1); }} className="w-36">
              <option value="">{t("common.all")}</option>
              {SALE_STATUSES.map((s) => (
                <option key={s} value={s}>{t(`saleStatus.${s}`)}</option>
              ))}
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {sales.length === 0 ? (
            <EmptyState title={t("sales.noSales")} />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("sales.invoice")}</TableHead>
                    <TableHead>{t("repairs.customer")}</TableHead>
                    <TableHead>{t("common.total")}</TableHead>
                    <TableHead>{t("sales.paymentMethod")}</TableHead>
                    <TableHead>{t("common.status")}</TableHead>
                    <TableHead>{t("common.date")}</TableHead>
                    <TableHead>{t("common.actions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sales.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-mono text-xs">{s.invoiceNumber}</TableCell>
                      <TableCell className="text-xs">{s.customer?.name ?? "—"}</TableCell>
                      <TableCell className="font-semibold">
                        {formatCurrency(s.total)}
                        {s.status === "PENDING" && s.amountPaid < s.total && (
                          <span className="block text-[10px] text-amber-600">
                            {t("repairs.balance")}: {formatCurrency(s.total - s.amountPaid)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">{t(`payment.${s.paymentMethod}`)}</TableCell>
                      <TableCell><SaleStatusBadge status={s.status} /></TableCell>
                      <TableCell className="text-xs">{formatDateTime(s.createdAt)}</TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button size="icon-sm" variant="ghost" title={t("common.print")} onClick={() => setReceiptSaleId(s.id)}>
                            <Printer className="size-4" />
                          </Button>
                          {canCreate && s.status === "PENDING" && (
                            <Button size="icon-sm" variant="ghost" title={t("repairs.recordPayment")} onClick={() => handleSettleBalance(s)}>
                              <CreditCard className="size-4 text-emerald-600" />
                            </Button>
                          )}
                          {canRefund && (s.status === "COMPLETED" || s.status === "PENDING") && (
                            <Button size="icon-sm" variant="ghost" title={t("sales.refund")} onClick={() => setRefundSale(s)}>
                              <RotateCcw className="size-4 text-destructive" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pagination
                page={salesData?.page ?? 1}
                totalPages={salesData?.totalPages ?? 1}
                total={salesData?.total}
                onPageChange={setSalesPage}
              />
            </>
          )}
        </CardContent>
      </Card>

      {/* Custom item dialog */}
      <Dialog open={customOpen} onOpenChange={setCustomOpen}>
        <DialogHeader>
          <DialogTitle>{t("sales.customItem")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={addCustomItem} className="space-y-3">
          <div className="space-y-1">
            <Label>{t("common.name")} *</Label>
            <Input value={customItem.name} onChange={(e) => setCustomItem((c) => ({ ...c, name: e.target.value }))} required />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>{t("sales.unitPrice")} *</Label>
              <Input type="number" min="0" value={customItem.unitPrice} onChange={(e) => setCustomItem((c) => ({ ...c, unitPrice: e.target.value }))} required />
            </div>
            <div className="space-y-1">
              <Label>{t("sales.quantity")}</Label>
              <Input type="number" min="1" value={customItem.quantity} onChange={(e) => setCustomItem((c) => ({ ...c, quantity: e.target.value }))} required />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCustomOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.add")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Printable Receipt dialog */}
      <Dialog open={!!receiptSaleId} onOpenChange={(o) => !o && setReceiptSaleId(null)}>
        <DialogHeader className="no-print">
          <DialogTitle>{t("sales.receipt")}</DialogTitle>
        </DialogHeader>
        {receiptSale && (
          <div className="space-y-3 text-sm">
            <div className="text-center border-b pb-2">
              <p className="text-lg font-bold">{receiptShop?.shop_name || "PhoneShop Pro"}</p>
              {receiptShop?.shop_address && <p className="text-xs text-muted-foreground">{receiptShop.shop_address}</p>}
              {receiptShop?.shop_phone && <p className="text-xs text-muted-foreground" dir="ltr">{receiptShop.shop_phone}</p>}
              {receiptShop?.shop_tax_id && <p className="text-xs text-muted-foreground" dir="ltr">{receiptShop.shop_tax_id}</p>}
            </div>
            <div className="flex justify-between text-xs">
              <span className="font-mono font-semibold" dir="ltr">{receiptSale.invoiceNumber}</span>
              <span>{formatDateTime(receiptSale.createdAt)}</span>
            </div>
            {receiptSale.customer && (
              <p className="text-xs">{t("repairs.customer")}: <strong>{receiptSale.customer.name}</strong></p>
            )}
            <div className="divide-y border-y py-2 space-y-1">
              {(receiptSale.items ?? []).map((it: { id: string; name: string; quantity: number; unitPrice: number; total: number }) => (
                <div key={it.id} className="flex justify-between pt-1">
                  <span>{it.name} × {it.quantity}</span>
                  <span>{formatCurrency(it.total)}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1 text-xs">
              <div className="flex justify-between"><span>{t("common.subtotal")}</span><span>{formatCurrency(receiptSale.subtotal)}</span></div>
              {receiptSale.discount > 0 && <div className="flex justify-between"><span>{t("common.discount")}</span><span>-{formatCurrency(receiptSale.discount)}</span></div>}
              {receiptSale.tax > 0 && <div className="flex justify-between"><span>{t("common.tax")}</span><span>{formatCurrency(receiptSale.tax)}</span></div>}
              <div className="flex justify-between text-base font-bold pt-1 border-t"><span>{t("common.total")}</span><span>{formatCurrency(receiptSale.total)}</span></div>
              <div className="flex justify-between"><span>{t("sales.amountPaid")}</span><span>{formatCurrency(receiptSale.amountPaid)}</span></div>
            </div>
            {receiptShop?.receipt_footer && (
              <p className="text-center text-xs text-muted-foreground border-t pt-2">{receiptShop.receipt_footer}</p>
            )}
            <DialogFooter className="no-print">
              <Button variant="outline" onClick={() => setReceiptSaleId(null)}>{t("common.close")}</Button>
              <Button onClick={() => window.print()}>
                <Printer className="size-4" />
                {t("common.print")}
              </Button>
            </DialogFooter>
          </div>
        )}
      </Dialog>

      {/* Refund confirmation dialog */}
      <Dialog open={!!refundSale} onOpenChange={(o) => !o && setRefundSale(null)}>
        <DialogHeader>
          <DialogTitle>{t("sales.refund")} — {refundSale?.invoiceNumber}</DialogTitle>
          <DialogDescription>{t("sales.refundDesc")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleRefund} className="space-y-3">
          <div className="space-y-1">
            <Label>{t("inventory.reason")} *</Label>
            <Input value={refundReason} onChange={(e) => setRefundReason(e.target.value)} required />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRefundSale(null)}>{t("common.cancel")}</Button>
            <Button type="submit" variant="destructive">{t("sales.refund")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Cash Shift Open/Close dialog */}
      <Dialog open={!!shiftModal} onOpenChange={(o) => !o && setShiftModal(null)}>
        <DialogHeader>
          <DialogTitle>{shiftModal === "open" ? t("shift.open") : t("shift.close")}</DialogTitle>
          {shiftModal === "close" && activeShift && (
            <DialogDescription>
              {t("shift.expected")}: {formatCurrency(activeShift.expectedCash ?? 0)}
            </DialogDescription>
          )}
        </DialogHeader>
        <form onSubmit={handleShiftSubmit} className="space-y-3">
          {shiftModal === "close" && activeShift && (
            <div className="rounded-lg bg-muted/50 p-3 text-xs space-y-1">
              <div className="flex justify-between"><span>{t("shift.opening")}</span><span>{formatCurrency(activeShift.openingCash)}</span></div>
              <div className="flex justify-between"><span>{t("payment.cash")}</span><span>{formatCurrency(activeShift.totalCashSales ?? 0)}</span></div>
              <div className="flex justify-between"><span>{t("payment.card")}</span><span>{formatCurrency(activeShift.totalCardSales ?? 0)}</span></div>
              <div className="flex justify-between"><span>{t("payment.transfer")}</span><span>{formatCurrency(activeShift.totalTransferSales ?? 0)}</span></div>
              <div className="flex justify-between font-bold border-t pt-1">
                <span>{t("shift.expected")}</span>
                <Badge variant="secondary">{formatCurrency(activeShift.expectedCash ?? 0)}</Badge>
              </div>
            </div>
          )}
          <div className="space-y-1">
            <Label>{shiftModal === "open" ? t("shift.opening") : t("shift.closing")} *</Label>
            <Input type="number" min="0" value={shiftCash} onChange={(e) => setShiftCash(e.target.value)} required />
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")}</Label>
            <Input value={shiftNotes} onChange={(e) => setShiftNotes(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShiftModal(null)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.save")}</Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
}
