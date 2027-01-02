"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Barcode,
  CalendarCheck,
  CreditCard,
  FileText,
  Lock,
  Mail,
  MessageCircle,
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  Unlock,
  UserPlus,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { SaleErpDialog } from "@/components/erp/sale-erp-dialog";
import { SalesQuotesDialog } from "@/components/erp/sales-quotes-dialog";
import { ZReportDialog } from "@/components/shift/z-report-dialog";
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
import { useShopSettings } from "@/hooks/use-shop-settings";
import { useTenantContext } from "@/hooks/use-tenant-context";
import { useTranslation } from "@/hooks/use-translation";
import { amountToWordsAr, amountToWordsFr, calculateTimbreFiscal } from "@/lib/algerian-invoice";
import { PAYMENT_METHODS, SALE_STATUSES } from "@/lib/constants";
import { buildWhatsAppUrl, formatCurrency, formatDate, formatDateTime } from "@/lib/utils";

interface Product {
  id: string;
  sku: string;
  name: string;
  unit?: string;
  sellPrice: number;
  wholesalePrice?: number;
  quantity: number;
}

interface CartItem {
  productId?: string;
  name: string;
  quantity: number;
  unitPrice: number;
  maxStock?: number;
  imei?: string;
  warrantyDays?: number;
}

interface ParkedCart {
  id: string;
  label: string;
  savedAt: string;
  customerId: string;
  discount: string;
  cart: CartItem[];
}

const PARKED_KEY = "phoneshop_parked_carts";

function loadParkedCarts(): ParkedCart[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(PARKED_KEY);
    return raw ? (JSON.parse(raw) as ParkedCart[]) : [];
  } catch {
    return [];
  }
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
  items: { id: string; productId?: string | null; name: string; quantity: number; unitPrice: number; total: number }[];
}

export default function SalesPage() {
  const { t, language } = useTranslation();
  const { defaultTaxRate } = useShopSettings();
  const { vertical } = useTenantContext();
  const canCreate = usePermission("sales.create");
  const canRefund = usePermission("sales.refund");
  const queryClient = useQueryClient();

  const [cart, setCart] = useState<CartItem[]>([]);
  const [search, setSearch] = useState("");
  const [barcode, setBarcode] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [discount, setDiscount] = useState("0");
  const [taxRateOverride, setTaxRateOverride] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [amountPaid, setAmountPaid] = useState("");
  const [splitPayment, setSplitPayment] = useState(false);
  const [splitSecondMethod, setSplitSecondMethod] = useState("card");
  const [splitSecondAmount, setSplitSecondAmount] = useState("");
  const [installmentsCount, setInstallmentsCount] = useState("1");
  const [saleType, setSaleType] = useState<"RETAIL" | "WHOLESALE">("RETAIL");
  const [orderMode, setOrderMode] = useState<"COUNTER" | "DINE_IN" | "TAKEAWAY" | "DELIVERY">("COUNTER");
  const [tableNumber, setTableNumber] = useState("");
  const [erpSale, setErpSale] = useState<SaleRow | null>(null);
  const [quotesOpen, setQuotesOpen] = useState(false);
  const [savingQuote, setSavingQuote] = useState(false);

  // Custom item, quick customer & parked carts modals
  const [customOpen, setCustomOpen] = useState(false);
  const [customItem, setCustomItem] = useState({ name: "", unitPrice: "", quantity: "1" });
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [quickCust, setQuickCust] = useState({ name: "", phone: "", city: "" });
  const [parkedCarts, setParkedCarts] = useState<ParkedCart[]>(() => loadParkedCarts());
  const [parkedOpen, setParkedOpen] = useState(false);

  // Sales list filters & modals
  const [salesSearch, setSalesSearch] = useState("");
  const [salesStatus, setSalesStatus] = useState("");
  const [salesPage, setSalesPage] = useState(1);
  const [receiptSaleId, setReceiptSaleId] = useState<string | null>(null);
  const [receiptEmail, setReceiptEmail] = useState("");
  const [sendingEmail, setSendingEmail] = useState(false);
  const [refundSale, setRefundSale] = useState<SaleRow | null>(null);
  const [refundReason, setRefundReason] = useState("");

  // Cash shift modals
  const [shiftModal, setShiftModal] = useState<"open" | "close" | null>(null);
  const [shiftCash, setShiftCash] = useState("0");
  const [shiftNotes, setShiftNotes] = useState("");
  const [zReportShiftId, setZReportShiftId] = useState<string | null>(null);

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
  const taxRate = taxRateOverride ?? String(defaultTaxRate);

  const subtotal = cart.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const discountNum = Number(discount) || 0;
  const taxNum = Math.round(Math.max(0, subtotal - discountNum) * ((Number(taxRate) || 0) / 100));
  const total = Math.max(0, subtotal - discountNum + taxNum);
  const firstLegPaid = amountPaid === "" ? (splitPayment ? Math.max(0, total - (Number(splitSecondAmount) || 0)) : total) : Number(amountPaid) || 0;
  const secondLegPaid = splitPayment ? Math.max(0, Number(splitSecondAmount) || 0) : 0;
  const paid = splitPayment ? firstLegPaid + secondLegPaid : firstLegPaid;
  const change = Math.max(0, paid - total);
  const remainingDue = Math.max(0, total - paid);

  function persistParked(next: ParkedCart[]) {
    setParkedCarts(next);
    try {
      localStorage.setItem(PARKED_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }

  function parkCurrentCart() {
    if (cart.length === 0) return;
    const cust = (customersData?.data ?? []).find((c: { id: string; name: string }) => c.id === customerId);
    const entry: ParkedCart = {
      id: `${Date.now()}`,
      label: cust?.name || `${cart[0].name}${cart.length > 1 ? ` +${cart.length - 1}` : ""}`,
      savedAt: new Date().toISOString(),
      customerId,
      discount,
      cart,
    };
    persistParked([entry, ...parkedCarts].slice(0, 10));
    setCart([]);
    setCustomerId("");
    setDiscount("0");
    setAmountPaid("");
    toast.success(t("sales.cartHeld"));
  }

  function resumeParkedCart(p: ParkedCart) {
    setCart(p.cart);
    setCustomerId(p.customerId);
    setDiscount(p.discount);
    persistParked(parkedCarts.filter((x) => x.id !== p.id));
    setParkedOpen(false);
  }

  function removeParkedCart(id: string) {
    persistParked(parkedCarts.filter((x) => x.id !== id));
  }

  function resolveProductPrice(p: Product, mode: "RETAIL" | "WHOLESALE" = saleType): number {
    if (mode === "WHOLESALE" && Number(p.wholesalePrice) > 0) {
      return Number(p.wholesalePrice);
    }
    return Number(p.sellPrice) || 0;
  }

  function switchSaleType(next: "RETAIL" | "WHOLESALE") {
    setSaleType(next);
    const byId = new Map<string, Product>(products.map((p) => [p.id, p]));
    setCart((prev) =>
      prev.map((item) => {
        if (!item.productId) return item;
        const prod = byId.get(item.productId);
        return prod ? { ...item, unitPrice: resolveProductPrice(prod, next) } : item;
      }),
    );
  }

  function addToCart(p: Product, imei?: string) {
    if (p.quantity <= 0) {
      toast.error(t("inventory.outOfStock"));
      return;
    }
    const price = resolveProductPrice(p);
    setCart((prev) => {
      if (imei) {
        if (prev.some((i) => i.imei === imei)) {
          toast.error(t("sales.imeiInCart"));
          return prev;
        }
        return [...prev, { productId: p.id, name: p.name, quantity: 1, unitPrice: price, maxStock: p.quantity, imei }];
      }
      const existing = prev.find((i) => i.productId === p.id && !i.imei);
      if (existing) {
        if (existing.quantity + 1 > p.quantity) {
          toast.error(t("inventory.outOfStock"));
          return prev;
        }
        return prev.map((i) =>
          i.productId === p.id && !i.imei ? { ...i, quantity: i.quantity + 1, maxStock: p.quantity } : i
        );
      }
      return [...prev, { productId: p.id, name: p.name, quantity: 1, unitPrice: price, maxStock: p.quantity }];
    });
  }

  async function handleBarcodeScan(e: React.FormEvent) {
    e.preventDefault();
    const raw = barcode.trim();
    const code = raw.toLowerCase();
    if (!code) return;

    // 1. Check currently loaded products by exact SKU or name
    const match = products.find((p) => p.sku.toLowerCase() === code || p.name.toLowerCase() === code);
    if (match) {
      addToCart(match);
      setBarcode("");
      return;
    }

    // 2. Check serialized IMEI inventory (e.g. phones & trade-in devices)
    try {
      const serialRes = await fetch(`/api/serials/lookup?imei=${encodeURIComponent(raw)}`);
      if (serialRes.ok) {
        const sd = await serialRes.json();
        const ser = sd.serial;
        if (ser && ser.product) {
          if (ser.status !== "IN_STOCK") {
            toast.error(t("inventory.outOfStock"), { description: `${ser.imei} (${ser.status})` });
            return;
          }
          addToCart(
            {
              id: ser.product.id,
              sku: ser.product.sku,
              name: ser.product.name,
              sellPrice: ser.product.sellPrice,
              quantity: Math.max(1, Number(ser.product.quantity ?? 1)),
            },
            ser.imei
          );
          setBarcode("");
          return;
        }
      }

      // 3. Fallback search across all products on server
      const prodRes = await fetch(`/api/products?search=${encodeURIComponent(raw)}&limit=5`);
      if (prodRes.ok) {
        const pd = await prodRes.json();
        const exact = (pd.data ?? []).find((p: Product) => p.sku.toLowerCase() === code);
        if (exact) {
          addToCart(exact);
          setBarcode("");
          return;
        }
      }
    } catch {
      // fall through to noResults toast
    }

    toast.error(t("common.noResults"), { description: barcode });
  }

  async function handleQuickCustomer(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(quickCust),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    await queryClient.invalidateQueries({ queryKey: ["customers-list"] });
    if (d.customer?.id) setCustomerId(d.customer.id);
    setQuickCust({ name: "", phone: "", city: "" });
    setQuickCustOpen(false);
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
    const splitPaymentsPayload = splitPayment
      ? [
          ...(firstLegPaid > 0 ? [{ method: paymentMethod, amount: firstLegPaid }] : []),
          ...(secondLegPaid > 0 ? [{ method: splitSecondMethod, amount: secondLegPaid }] : []),
        ]
      : undefined;

    const res = await fetch("/api/sales", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId: customerId || null,
        items: cart.map(({ productId, name, quantity, unitPrice, imei, warrantyDays }) => ({
          productId,
          name,
          quantity,
          unitPrice,
          imei: imei || undefined,
          warrantyDays: imei && warrantyDays ? warrantyDays : undefined,
        })),
        discount: discountNum,
        tax: taxNum,
        paymentMethod,
        payments: splitPaymentsPayload && splitPaymentsPayload.length > 0 ? splitPaymentsPayload : undefined,
        amountPaid: paid,
        installmentsCount: Number(installmentsCount) > 1 ? Number(installmentsCount) : undefined,
        saleType,
        orderMode,
        tableNumber: orderMode === "DINE_IN" && tableNumber.trim() ? tableNumber.trim() : undefined,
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
    setSplitPayment(false);
    setSplitSecondAmount("");
    setInstallmentsCount("1");
    setTableNumber("");
    setCustomerId("");
    setReceiptSaleId(d.sale.id);
    queryClient.invalidateQueries({ queryKey: ["sales"] });
    queryClient.invalidateQueries({ queryKey: ["products-pos"] });
    queryClient.invalidateQueries({ queryKey: ["cash-shift-active"] });
  }

  async function saveCartAsQuote() {
    if (cart.length === 0 || savingQuote) return;
    setSavingQuote(true);
    try {
      const res = await fetch("/api/sales/quotes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: customerId || undefined,
          saleType,
          discount: discountNum,
          tax: taxNum,
          items: cart.map((i) => ({
            productId: i.productId || undefined,
            name: i.name,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
          })),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(
        language === "ar"
          ? `تم حفظ عرض السعر ${d.quoteNumber ?? ""}`
          : language === "fr"
            ? `Devis enregistré ${d.quoteNumber ?? ""}`
            : `Quote saved ${d.quoteNumber ?? ""}`
      );
      setCart([]);
      setDiscount("0");
      setAmountPaid("");
      setCustomerId("");
      queryClient.invalidateQueries({ queryKey: ["sales-quotes"] });
      setQuotesOpen(true);
    } finally {
      setSavingQuote(false);
    }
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
    queryClient.invalidateQueries({ queryKey: ["trade-ins"] });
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
      const closedId = activeShift.id;
      const res = await fetch(`/api/cash-shifts/${closedId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ closingCash: Number(shiftCash) || 0, notes: shiftNotes }),
      });
      if (!res.ok) {
        toast.error(t("common.error"));
        return;
      }
      toast.success(t("common.saved"));
      setZReportShiftId(closedId);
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
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setQuotesOpen(true)}>
              <FileText className="size-4" />
              {language === "ar" ? "عروض الأسعار" : language === "fr" ? "Devis" : "Quotes"}
            </Button>
            {canCreate &&
              (activeShift ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    title={t("shift.zReport")}
                    onClick={() => setZReportShiftId(activeShift.id)}
                  >
                    <Printer className="size-4" />
                    <span className="hidden sm:inline">{t("shift.zReport")}</span>
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => { setShiftCash(String(activeShift.expectedCash ?? 0)); setShiftModal("close"); }}>
                    <Lock className="size-4 text-emerald-600" />
                    {t("shift.close")} ({formatCurrency(activeShift.expectedCash ?? activeShift.openingCash)})
                  </Button>
                </>
              ) : (
                <Button variant="outline" size="sm" onClick={() => { setShiftCash("0"); setShiftModal("open"); }}>
                  <Unlock className="size-4" />
                  {t("shift.open")}
                </Button>
              ))}
          </div>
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
                <form onSubmit={handleBarcodeScan} className="relative" dir="ltr">
                  <Barcode className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder={t("sales.scanSku")}
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    className="pl-9 font-mono"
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
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <ShoppingCart className="size-4" />
                {t("sales.items")} ({cart.reduce((s, i) => s + i.quantity, 0)})
              </CardTitle>
              <div className="flex items-center gap-1">
                {cart.length > 0 && (
                  <Button size="sm" variant="outline" onClick={parkCurrentCart} title={t("sales.holdCart")}>
                    <PauseCircle className="size-4" />
                    <span className="hidden sm:inline">{t("sales.holdCart")}</span>
                  </Button>
                )}
                {parkedCarts.length > 0 && (
                  <Button size="sm" variant="secondary" onClick={() => setParkedOpen(true)}>
                    <PlayCircle className="size-4" />
                    {t("sales.heldCarts")} ({parkedCarts.length})
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1">
                <Label>{t("repairs.customer")} ({t("common.optional")})</Label>
                <div className="flex gap-1.5">
                  <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="flex-1">
                    <option value="">—</option>
                    {(customersData?.data ?? []).map((c: { id: string; name: string; phone: string }) => (
                      <option key={c.id} value={c.id}>{c.name} — {c.phone}</option>
                    ))}
                  </Select>
                  <Button type="button" size="icon" variant="outline" title={t("customers.new")} onClick={() => setQuickCustOpen(true)}>
                    <UserPlus className="size-4" />
                  </Button>
                </div>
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
                      <div className="flex gap-1.5">
                        <Input
                          value={item.imei ?? ""}
                          onChange={(e) =>
                            setCart((prev) => prev.map((c, i) => (i === idx ? { ...c, imei: e.target.value } : c)))
                          }
                          placeholder="IMEI (optional)"
                          dir="ltr"
                          className="h-7 flex-1 text-xs font-mono"
                        />
                        {item.imei?.trim() && (
                          <Select
                            value={String(item.warrantyDays ?? 0)}
                            onChange={(e) =>
                              setCart((prev) =>
                                prev.map((c, i) =>
                                  i === idx ? { ...c, warrantyDays: Number(e.target.value) || 0 } : c
                                )
                              )
                            }
                            className="h-7 w-28 text-xs"
                            aria-label={t("repairs.warrantyDays")}
                          >
                            <option value="0">{t("sales.noWarranty")}</option>
                            <option value="30">30d</option>
                            <option value="90">90d</option>
                            <option value="180">180d</option>
                            <option value="365">365d</option>
                          </Select>
                        )}
                      </div>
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
                  <Input type="number" min="0" max="100" value={taxRate} onChange={(e) => setTaxRateOverride(e.target.value)} />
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
              {/* Vertical-Adaptive POS Controls: Retail/Wholesale & Restaurant Table Mode */}
              <div className="space-y-2 border-t border-border/70 pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">نوع التسعير</span>
                  <div role="tablist" className="inline-flex rounded-lg border border-border/80 bg-muted/40 p-0.5 text-xs">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={saleType === "RETAIL"}
                      onClick={() => switchSaleType("RETAIL")}
                      className={`rounded-md px-2.5 py-1 font-medium transition-[background-color,color] duration-150 ${
                        saleType === "RETAIL" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      تجزئة
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={saleType === "WHOLESALE"}
                      onClick={() => switchSaleType("WHOLESALE")}
                      className={`rounded-md px-2.5 py-1 font-medium transition-[background-color,color] duration-150 ${
                        saleType === "WHOLESALE" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      جملة
                    </button>
                  </div>
                </div>

                {vertical.code === "restaurant_cafe" && (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs">نمط الطلب</Label>
                      <Select
                        value={orderMode}
                        onChange={(e) => setOrderMode(e.target.value as "COUNTER" | "DINE_IN" | "TAKEAWAY" | "DELIVERY")}
                      >
                        <option value="DINE_IN">صالة (طاولة)</option>
                        <option value="TAKEAWAY">سفري</option>
                        <option value="DELIVERY">توصيل</option>
                        <option value="COUNTER">مباشر</option>
                      </Select>
                    </div>
                    {orderMode === "DINE_IN" && (
                      <div className="space-y-1">
                        <Label className="text-xs">رقم الطاولة</Label>
                        <Input value={tableNumber} onChange={(e) => setTableNumber(e.target.value)} placeholder="T-05" dir="ltr" />
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label>{t("sales.amountPaid")}</Label>
                    <button
                      type="button"
                      onClick={() => {
                        setSplitPayment((v) => !v);
                        setSplitSecondAmount("");
                      }}
                      className={`text-[11px] font-semibold transition-colors ${splitPayment ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
                    >
                      {splitPayment ? `✓ ${t("payment.split")}` : `+ ${t("payment.split")}`}
                    </button>
                  </div>
                  <Input type="number" min="0" placeholder={String(splitPayment ? firstLegPaid : total)} value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>{t("erp.installments")}</Label>
                  <Select value={installmentsCount} onChange={(e) => setInstallmentsCount(e.target.value)}>
                    <option value="1">1 (فوري)</option>
                    <option value="2">2</option>
                    <option value="3">3</option>
                    <option value="4">4</option>
                    <option value="6">6</option>
                    <option value="12">12</option>
                  </Select>
                </div>
              </div>

              {splitPayment && (
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-primary/25 bg-primary/5 p-2.5">
                  <div className="space-y-1">
                    <Label className="text-xs">{t("sales.paymentMethod")} #2</Label>
                    <Select value={splitSecondMethod} onChange={(e) => setSplitSecondMethod(e.target.value)}>
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>{t(`payment.${m}`)}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t("common.amount")} #2</Label>
                    <Input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={splitSecondAmount}
                      onChange={(e) => setSplitSecondAmount(e.target.value)}
                    />
                  </div>
                </div>
              )}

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

              <div className="grid gap-2">
                <Button className="w-full" size="lg" onClick={completeSale} disabled={cart.length === 0}>
                  {t("sales.complete")} — {formatCurrency(total)}
                </Button>
                <Button
                  type="button"
                  className="w-full"
                  variant="outline"
                  onClick={saveCartAsQuote}
                  disabled={cart.length === 0 || savingQuote}
                >
                  <FileText className="size-4" />
                  {language === "ar"
                    ? "حفظ كعرض سعر (بدون خصم المخزون)"
                    : language === "fr"
                      ? "Enregistrer comme devis (sans déduire le stock)"
                      : "Save as Quote (no stock deduction)"}
                </Button>
              </div>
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
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            title={`${t("erp.installments")} / ${t("erp.returns")}`}
                            onClick={() => setErpSale(s)}
                          >
                            <CalendarCheck className="size-4 text-primary" />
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
            {(receiptSale.serializedItems ?? []).length > 0 && (
              <div className="rounded-lg border bg-muted/30 p-2.5 space-y-1 text-xs">
                <p className="flex items-center gap-1 font-semibold">
                  <ShieldCheck className="size-3.5 text-emerald-600" />
                  {t("sales.imeiWarranty")}
                </p>
                {(receiptSale.serializedItems as { id: string; imei: string; warrantyUntil?: string | null }[]).map((ser) => (
                  <div key={ser.id} className="flex flex-wrap items-center justify-between gap-1 font-mono">
                    <span dir="ltr">IMEI: {ser.imei}</span>
                    {ser.warrantyUntil && (
                      <Badge variant="success">
                        {t("tracking.validUntil")} {formatDate(ser.warrantyUntil)}
                      </Badge>
                    )}
                  </div>
                ))}
                {receiptShop?.warranty_terms && (
                  <p className="pt-1 text-[11px] text-muted-foreground">{receiptShop.warranty_terms}</p>
                )}
              </div>
            )}
            <div className="space-y-1 text-xs">
              <div className="flex justify-between"><span>{t("common.subtotal")}</span><span>{formatCurrency(receiptSale.subtotal)}</span></div>
              {receiptSale.discount > 0 && <div className="flex justify-between"><span>{t("common.discount")}</span><span>-{formatCurrency(receiptSale.discount)}</span></div>}
              {receiptSale.tax > 0 && <div className="flex justify-between"><span>{t("common.tax")}</span><span>{formatCurrency(receiptSale.tax)}</span></div>}
              {(() => {
                const timbre = calculateTimbreFiscal(receiptSale.total, receiptSale.paymentMethod);
                return timbre > 0 ? (
                  <div className="flex justify-between text-muted-foreground">
                    <span>{t("sales.timbreFiscal")} (1%)</span>
                    <span>{formatCurrency(timbre)}</span>
                  </div>
                ) : null;
              })()}
              <div className="flex justify-between text-base font-bold pt-1 border-t"><span>{t("common.total")}</span><span>{formatCurrency(receiptSale.total)}</span></div>
              <div className="flex justify-between"><span>{t("sales.amountPaid")}</span><span>{formatCurrency(receiptSale.amountPaid)}</span></div>
              <p className="pt-1 text-[11px] italic text-muted-foreground">
                {language === "ar" ? amountToWordsAr(receiptSale.total) : amountToWordsFr(receiptSale.total)}
              </p>
            </div>
            {receiptShop?.receipt_footer && (
              <p className="text-center text-xs text-muted-foreground border-t pt-2">{receiptShop.receipt_footer}</p>
            )}
            <div className="no-print flex items-center gap-2 border-t pt-2.5">
              <Input
                type="email"
                dir="ltr"
                value={receiptEmail}
                onChange={(e) => setReceiptEmail(e.target.value)}
                placeholder={receiptSale.customer?.email || "client@example.com"}
                className="h-8 flex-1 text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={sendingEmail}
                onClick={async () => {
                  const target = (receiptEmail || receiptSale.customer?.email || "").trim();
                  if (!target) {
                    toast.error("يرجى إدخال البريد الإلكتروني للعميل");
                    return;
                  }
                  setSendingEmail(true);
                  try {
                    const res = await fetch(`/api/sales/${receiptSale.id}/send-email`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ to: target, lang: language }),
                    });
                    const d = await res.json().catch(() => ({}));
                    if (!res.ok) {
                      toast.error(d.error || t("common.error"));
                      return;
                    }
                    toast.success(`تم إرسال الفاتورة إلى ${target}`);
                  } finally {
                    setSendingEmail(false);
                  }
                }}
              >
                <Mail className="size-3.5" />
                إرسال بالبريد
              </Button>
            </div>
            <DialogFooter className="no-print">
              <Button variant="outline" onClick={() => setReceiptSaleId(null)}>{t("common.close")}</Button>
              <a
                href={`/api/sales/${receiptSale.id}/pdf?print=1&lang=${language}`}
                target="_blank"
                rel="noreferrer"
              >
                <Button type="button" variant="outline">
                  <FileText className="size-4" />
                  PDF
                </Button>
              </a>
              {(() => {
                const waUrl = buildWhatsAppUrl(
                  receiptSale.customer?.phone,
                  `${receiptShop?.shop_name || "PhoneShop Pro"}\n${t("sales.receipt")} ${receiptSale.invoiceNumber}\n` +
                    (receiptSale.items ?? [])
                      .map((it: { name: string; quantity: number; total: number }) => `• ${it.name} x${it.quantity} — ${formatCurrency(it.total)}`)
                      .join("\n") +
                    ((receiptSale.serializedItems ?? []).length > 0
                      ? `\nIMEI: ${(receiptSale.serializedItems as { imei: string }[]).map((s) => s.imei).join(", ")}`
                      : "") +
                    `\n${t("common.total")}: ${formatCurrency(receiptSale.total)}`
                );
                return waUrl ? (
                  <a href={waUrl} target="_blank" rel="noreferrer">
                    <Button type="button" variant="outline">
                      <MessageCircle className="size-4 text-emerald-600" />
                      {t("sales.whatsappReceipt")}
                    </Button>
                  </a>
                ) : null;
              })()}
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
              <div className="flex justify-between"><span>{t("payment.cash")}</span><span className="text-emerald-600">+{formatCurrency(activeShift.totalCashSales ?? 0)}</span></div>
              {Number(activeShift.totalRepairCash ?? 0) > 0 && (
                <div className="flex justify-between"><span>{t("shift.repairCash")}</span><span className="text-emerald-600">+{formatCurrency(activeShift.totalRepairCash)}</span></div>
              )}
              {Number(activeShift.totalExpenses ?? 0) > 0 && (
                <div className="flex justify-between"><span>{t("nav.expenses")}</span><span className="text-destructive">-{formatCurrency(activeShift.totalExpenses)}</span></div>
              )}
              {Number(activeShift.totalTradeInCash ?? 0) > 0 && (
                <div className="flex justify-between"><span>{t("shift.tradeInCash")}</span><span className="text-destructive">-{formatCurrency(activeShift.totalTradeInCash)}</span></div>
              )}
              <div className="flex justify-between text-muted-foreground border-t pt-1"><span>{t("payment.card")}</span><span>{formatCurrency(activeShift.totalCardSales ?? 0)}</span></div>
              <div className="flex justify-between text-muted-foreground"><span>{t("payment.transfer")}</span><span>{formatCurrency(activeShift.totalTransferSales ?? 0)}</span></div>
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

      {/* Quick-add customer dialog */}
      <Dialog open={quickCustOpen} onOpenChange={setQuickCustOpen}>
        <DialogHeader>
          <DialogTitle>{t("customers.new")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleQuickCustomer} className="space-y-3">
          <div className="space-y-1">
            <Label>{t("common.name")} *</Label>
            <Input value={quickCust.name} onChange={(e) => setQuickCust((c) => ({ ...c, name: e.target.value }))} required />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>{t("common.phone")} *</Label>
              <Input value={quickCust.phone} onChange={(e) => setQuickCust((c) => ({ ...c, phone: e.target.value }))} dir="ltr" required />
            </div>
            <div className="space-y-1">
              <Label>{t("common.city")}</Label>
              <Input value={quickCust.city} onChange={(e) => setQuickCust((c) => ({ ...c, city: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setQuickCustOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.create")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Held / Parked Carts dialog */}
      <Dialog open={parkedOpen} onOpenChange={setParkedOpen}>
        <DialogHeader>
          <DialogTitle>{t("sales.heldCarts")} ({parkedCarts.length})</DialogTitle>
        </DialogHeader>
        <div className="max-h-72 space-y-2 overflow-y-auto text-sm">
          {parkedCarts.map((p) => {
            const sum = p.cart.reduce((s, it) => s + it.quantity * it.unitPrice, 0);
            return (
              <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg border p-2.5">
                <div className="min-w-0">
                  <p className="truncate font-medium">{p.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {p.cart.reduce((s, it) => s + it.quantity, 0)} × — {formatCurrency(sum)} — {formatDateTime(p.savedAt)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button size="sm" onClick={() => resumeParkedCart(p)}>
                    <PlayCircle className="size-3.5" />
                    {t("sales.resumeCart")}
                  </Button>
                  <Button size="icon-sm" variant="ghost" onClick={() => removeParkedCart(p.id)}>
                    <Trash2 className="size-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
            );
          })}
          {parkedCarts.length === 0 && <p className="py-6 text-center text-muted-foreground">{t("common.noResults")}</p>}
        </div>
      </Dialog>

      <ZReportDialog shiftId={zReportShiftId} onClose={() => setZReportShiftId(null)} />
      <SaleErpDialog sale={erpSale} onClose={() => setErpSale(null)} products={products} />
      <SalesQuotesDialog
        open={quotesOpen}
        onOpenChange={setQuotesOpen}
        canCreate={canCreate}
        onConverted={(saleId) => setReceiptSaleId(saleId)}
      />
    </div>
  );
}
