"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpDown, Barcode, Boxes, CalendarClock, ClipboardCheck, History, Package, Pencil, Plus, Printer, Search, Trash2, Upload, Warehouse } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { BatchExpiryDialog } from "@/components/erp/batch-expiry-dialog";
import { CustomFieldsInputs, parseCustomValues } from "@/components/erp/custom-fields-inputs";
import { InventoryErpDialog } from "@/components/erp/inventory-erp-dialog";
import { Badge } from "@/components/ui/badge";
import { BarcodeSvg } from "@/components/ui/barcode-svg";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { StockBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePermission } from "@/hooks/use-permission";
import { useShopSettings } from "@/hooks/use-shop-settings";
import { useTranslation } from "@/hooks/use-translation";
import { PRODUCT_UNITS } from "@/lib/business-verticals";
import { PRODUCT_CATEGORIES } from "@/lib/constants";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils";

interface ProductRow {
  id: string;
  sku: string;
  name: string;
  category: string;
  brand?: string;
  description?: string;
  unit?: string;
  costPrice: number;
  sellPrice: number;
  wholesalePrice?: number;
  quantity: number;
  minQuantity: number;
  customValuesJson?: string | null;
}

interface StocktakeReceipt {
  reference: string;
  reason?: string;
  appliedAt: string;
  adjustedCount: number;
  netUnitsDelta: number;
  netValueDelta: number;
  adjustments: {
    productId: string;
    sku: string;
    name: string;
    beforeQty: number;
    afterQty: number;
    delta: number;
    valueDelta: number;
  }[];
}

const EMPTY = {
  sku: "",
  name: "",
  category: "general",
  brand: "",
  description: "",
  unit: "piece",
  costPrice: "0",
  sellPrice: "0",
  wholesalePrice: "0",
  quantity: "0",
  minQuantity: "5",
};

export default function InventoryPage() {
  const { t, language } = useTranslation();
  const shop = useShopSettings();
  const canEdit = usePermission("inventory.edit");
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [form, setFormState] = useState(EMPTY);
  const [customValues, setCustomValues] = useState<Record<string, string>>({});

  const [adjustProduct, setAdjustProduct] = useState<ProductRow | null>(null);
  const [adjustDelta, setAdjustDelta] = useState("1");
  const [adjustReason, setAdjustReason] = useState("");

  const [detailProductId, setDetailProductId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState("movements");
  const [newImei, setNewImei] = useState("");
  const [newImeiNotes, setNewImeiNotes] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importCsv, setImportCsv] = useState("");
  const [importing, setImporting] = useState(false);
  const [labelProduct, setLabelProduct] = useState<ProductRow | null>(null);
  const [labelCopies, setLabelCopies] = useState(1);

  // Stocktake / physical inventory audit modal
  const [stocktakeOpen, setStocktakeOpen] = useState(false);
  const [stocktakeSearch, setStocktakeSearch] = useState("");
  const [stocktakeReason, setStocktakeReason] = useState("");
  const [countedMap, setCountedMap] = useState<Record<string, string>>({});
  const [applyingStocktake, setApplyingStocktake] = useState(false);
  const [stocktakeReceipt, setStocktakeReceipt] = useState<StocktakeReceipt | null>(null);

  // Batch Expiry Alerts Dashboard modal
  const [batchExpiryOpen, setBatchExpiryOpen] = useState(false);

  // Smart ERP Variants / Batches / Warehouses modal
  const [erpDialogOpen, setErpDialogOpen] = useState(false);
  const [erpDialogProduct, setErpDialogProduct] = useState<ProductRow | null>(null);
  const [erpDialogTab, setErpDialogTab] = useState<"variants" | "batches" | "warehouses">("variants");

  async function handleCsvFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportCsv(await file.text());
  }

  function downloadTemplate() {
    const sample = "sku,name,category,brand,costPrice,sellPrice,quantity,minQuantity\nACC-001,USB-C Fast Cable,accessories,Anker,600,1400,25,5\n";
    const blob = new Blob(["\uFEFF" + sample], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "phoneshop-products-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function submitCsvImport(e: React.FormEvent) {
    e.preventDefault();
    if (!importCsv.trim()) return;
    setImporting(true);
    try {
      const res = await fetch("/api/products/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv: importCsv }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Import failed" });
        return;
      }
      toast.success(t("common.saved"), { description: `+${d.created} / ↻${d.updated}` });
      setImportOpen(false);
      setImportCsv("");
      queryClient.invalidateQueries({ queryKey: ["products"] });
    } finally {
      setImporting(false);
    }
  }

  const { data, isLoading } = useQuery({
    queryKey: ["products", search, category, lowStockOnly, page],
    queryFn: async () => {
      const params = new URLSearchParams({
        search,
        category,
        lowStock: lowStockOnly ? "1" : "0",
        page: String(page),
        limit: "20",
      });
      const res = await fetch(`/api/products?${params}`);
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
  });

  const { data: detailData, refetch: refetchDetail } = useQuery({
    queryKey: ["product-detail", detailProductId],
    queryFn: async () => (await fetch(`/api/products/${detailProductId}`)).json(),
    enabled: !!detailProductId,
  });

  const { data: stocktakeData } = useQuery({
    queryKey: ["products-stocktake"],
    queryFn: async () => (await fetch("/api/products?limit=200")).json(),
    enabled: stocktakeOpen,
  });

  const stocktakeProducts: ProductRow[] = stocktakeData?.data ?? [];
  const stocktakeChanges = stocktakeProducts
    .map((p) => {
      const raw = countedMap[p.id];
      if (raw === undefined || raw === "") return null;
      const countedQty = Math.max(0, Math.floor(Number(raw)));
      if (Number.isNaN(countedQty) || countedQty === p.quantity) return null;
      const delta = countedQty - p.quantity;
      return { product: p, countedQty, delta, valueDelta: delta * p.costPrice };
    })
    .filter((x): x is { product: ProductRow; countedQty: number; delta: number; valueDelta: number } => x !== null);

  async function submitStocktake(e: React.FormEvent) {
    e.preventDefault();
    if (stocktakeChanges.length === 0) return;
    setApplyingStocktake(true);
    try {
      const res = await fetch("/api/products/stocktake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: stocktakeReason.trim() || undefined,
          items: stocktakeChanges.map((c) => ({ productId: c.product.id, countedQty: c.countedQty })),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("common.saved"), { description: `${d.reference} (${d.adjustedCount})` });
      setStocktakeReceipt({
        reference: d.reference,
        reason: stocktakeReason.trim() || undefined,
        appliedAt: new Date().toISOString(),
        adjustedCount: d.adjustedCount ?? 0,
        netUnitsDelta: d.netUnitsDelta ?? 0,
        netValueDelta: d.netValueDelta ?? 0,
        adjustments: d.adjustments ?? [],
      });
      setCountedMap({});
      setStocktakeReason("");
      setStocktakeSearch("");
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["products-stocktake"] });
    } finally {
      setApplyingStocktake(false);
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setFormState((f) => ({ ...f, [k]: e.target.value }));

  function openCreate() {
    setEditingId(null);
    setFormState(EMPTY);
    setCustomValues({});
    setDialogOpen(true);
  }

  function openEdit(p: ProductRow) {
    setEditingId(p.id);
    setFormState({
      sku: p.sku,
      name: p.name,
      category: p.category,
      brand: p.brand ?? "",
      description: p.description ?? "",
      unit: p.unit ?? "piece",
      costPrice: String(p.costPrice),
      sellPrice: String(p.sellPrice),
      wholesalePrice: String(p.wholesalePrice ?? 0),
      quantity: String(p.quantity),
      minQuantity: String(p.minQuantity),
    });
    setCustomValues(parseCustomValues(p.customValuesJson));
    setDialogOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const url = editingId ? `/api/products/${editingId}` : "/api/products";
    const nonEmptyCustom = Object.fromEntries(
      Object.entries(customValues).filter(([, v]) => String(v ?? "").trim() !== ""),
    );
    const res = await fetch(url, {
      method: editingId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        costPrice: Number(form.costPrice) || 0,
        sellPrice: Number(form.sellPrice) || 0,
        wholesalePrice: Number(form.wholesalePrice) || 0,
        quantity: Number(form.quantity) || 0,
        minQuantity: Number(form.minQuantity) || 0,
        customValuesJson: Object.keys(nonEmptyCustom).length > 0 ? JSON.stringify(nonEmptyCustom) : null,
      }),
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
    setCustomValues({});
    queryClient.invalidateQueries({ queryKey: ["products"] });
  }

  async function handleAdjust(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustProduct) return;
    const res = await fetch(`/api/products/${adjustProduct.id}/adjust`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delta: Number(adjustDelta), reason: adjustReason }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setAdjustProduct(null);
    setAdjustDelta("1");
    setAdjustReason("");
    queryClient.invalidateQueries({ queryKey: ["products"] });
  }

  async function handleAddImei(e: React.FormEvent) {
    e.preventDefault();
    if (!detailProductId || !newImei.trim()) return;
    const res = await fetch(`/api/products/${detailProductId}/serials`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imei: newImei.trim(), notes: newImeiNotes }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setNewImei("");
    setNewImeiNotes("");
    refetchDetail();
  }

  async function handleDeleteImei(serialId: string) {
    if (!detailProductId) return;
    const res = await fetch(`/api/products/${detailProductId}/serials?serialId=${serialId}`, { method: "DELETE" });
    if (res.ok) {
      toast.success(t("common.deleted"));
      refetchDetail();
    }
  }

  async function handleDelete() {
    if (!deleteId) return;
    const res = await fetch(`/api/products/${deleteId}`, { method: "DELETE" });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.deleted"));
    setDeleteId(null);
    queryClient.invalidateQueries({ queryKey: ["products"] });
  }

  const products: ProductRow[] = data?.data ?? [];
  const stockValue = data?.stockValue ?? 0;
  const expiringBatchesCount = Number(data?.expiringBatchesCount ?? 0);

  return (
    <div>
      <PageHeader
        title={t("inventory.title")}
        description={`${t("inventory.subtitle")} — ${t("inventory.value")}: ${formatCurrency(stockValue)}`}
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setBatchExpiryOpen(true)}>
              <CalendarClock className="size-4" />
              {language === "ar" ? "صلاحية الدفعات" : language === "fr" ? "Lots & Expiration" : "Batch Expiry"}
              {expiringBatchesCount > 0 && (
                <Badge variant="warning" className="ms-1 px-1.5 py-0 text-[10px] tabular-nums">
                  {expiringBatchesCount}
                </Badge>
              )}
            </Button>
            {canEdit && (
              <>
                <Button
                  variant="outline"
                  onClick={() => {
                    setErpDialogProduct(null);
                    setErpDialogTab("warehouses");
                    setErpDialogOpen(true);
                  }}
                >
                  <Warehouse className="size-4" />
                  {t("erp.warehouses")}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setStocktakeReceipt(null);
                    setStocktakeOpen(true);
                  }}
                >
                  <ClipboardCheck className="size-4" />
                  {t("inventory.stocktake")}
                </Button>
                <Button variant="outline" onClick={() => setImportOpen(true)}>
                  <Upload className="size-4" />
                  {t("inventory.importCsv")}
                </Button>
                <Button onClick={openCreate}>
                  <Plus className="size-4" />
                  {t("inventory.new")}
                </Button>
              </>
            )}
          </div>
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
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(1);
          }}
          className="sm:w-44"
        >
          <option value="">{t("common.all")}</option>
          {PRODUCT_CATEGORIES.map((c) => (
            <option key={c} value={c}>{t(`productCat.${c}`)}</option>
          ))}
        </Select>
        <Button
          type="button"
          variant={lowStockOnly ? "destructive" : "outline"}
          onClick={() => {
            setLowStockOnly((v) => !v);
            setPage(1);
          }}
        >
          <AlertTriangle className="size-4" />
          {t("inventory.lowStock")}
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : products.length === 0 ? (
        <EmptyState icon={<Package className="size-10" />} title={t("inventory.noProducts")} />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("inventory.sku")}</TableHead>
                <TableHead>{t("inventory.product")}</TableHead>
                <TableHead>{t("inventory.category")}</TableHead>
                <TableHead>{t("inventory.costPrice")}</TableHead>
                <TableHead>{t("inventory.sellPrice")}</TableHead>
                <TableHead>{t("inventory.quantity")}</TableHead>
                <TableHead>{t("common.status")}</TableHead>
                <TableHead>{t("common.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-mono text-xs" dir="ltr">{p.sku}</TableCell>
                  <TableCell>
                    <p className="font-medium">{p.name}</p>
                    {p.brand && <p className="text-xs text-muted-foreground">{p.brand}</p>}
                  </TableCell>
                  <TableCell className="text-xs">{t(`productCat.${p.category}`)}</TableCell>
                  <TableCell className="text-xs">{formatCurrency(p.costPrice)}</TableCell>
                  <TableCell className="font-semibold">{formatCurrency(p.sellPrice)}</TableCell>
                  <TableCell className="font-bold">{p.quantity}</TableCell>
                  <TableCell><StockBadge quantity={p.quantity} min={p.minQuantity} /></TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title={`${t("erp.variants")} / ${t("erp.batches")}`}
                        onClick={() => {
                          setErpDialogProduct(p);
                          setErpDialogTab("variants");
                          setErpDialogOpen(true);
                        }}
                      >
                        <Boxes className="size-4 text-primary" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title={t("inventory.printLabel")}
                        onClick={() => setLabelProduct(p)}
                      >
                        <Printer className="size-4" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title={t("inventory.movements")}
                        onClick={() => {
                          setDetailProductId(p.id);
                          setDetailTab("movements");
                        }}
                      >
                        <History className="size-4" />
                      </Button>
                      {canEdit && (
                        <>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            title={t("inventory.adjustStock")}
                            onClick={() => setAdjustProduct(p)}
                          >
                            <ArrowUpDown className="size-4 text-primary" />
                          </Button>
                          <Button size="icon-sm" variant="ghost" title={t("common.edit")} onClick={() => openEdit(p)}>
                            <Pencil className="size-4" />
                          </Button>
                          <Button size="icon-sm" variant="ghost" title={t("common.delete")} onClick={() => setDeleteId(p.id)}>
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
          <Pagination
            page={data?.page ?? 1}
            totalPages={data?.totalPages ?? 1}
            total={data?.total}
            onPageChange={setPage}
          />
        </>
      )}

      {/* Create / Edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogHeader>
          <DialogTitle>{editingId ? t("common.edit") : t("inventory.new")}</DialogTitle>
          <DialogDescription>{t("inventory.subtitle")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("inventory.sku")} *</Label>
              <Input value={form.sku} onChange={set("sku")} dir="ltr" required placeholder="ACC-001" />
            </div>
            <div className="space-y-1">
              <Label>{t("inventory.product")} *</Label>
              <Input value={form.name} onChange={set("name")} required />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label>{t("inventory.category")}</Label>
              <Input
                list="erp-product-categories"
                value={form.category}
                onChange={set("category")}
                placeholder="general"
              />
              <datalist id="erp-product-categories">
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{t(`productCat.${c}`)}</option>
                ))}
              </datalist>
            </div>
            <div className="space-y-1">
              <Label>{t("repairs.brand")}</Label>
              <Input value={form.brand} onChange={set("brand")} />
            </div>
            <div className="space-y-1">
              <Label>وحدة القياس / Unit</Label>
              <Select value={form.unit} onChange={set("unit")}>
                {PRODUCT_UNITS.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label>{t("inventory.costPrice")}</Label>
              <Input type="number" min="0" value={form.costPrice} onChange={set("costPrice")} dir="ltr" />
            </div>
            <div className="space-y-1">
              <Label>{t("inventory.sellPrice")}</Label>
              <Input type="number" min="0" value={form.sellPrice} onChange={set("sellPrice")} dir="ltr" />
            </div>
            <div className="space-y-1">
              <Label>سعر الجملة / Wholesale</Label>
              <Input type="number" min="0" value={form.wholesalePrice} onChange={set("wholesalePrice")} dir="ltr" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("inventory.quantity")}</Label>
              <Input type="number" min="0" value={form.quantity} onChange={set("quantity")} dir="ltr" />
            </div>
            <div className="space-y-1">
              <Label>{t("inventory.minQuantity")}</Label>
              <Input type="number" min="0" value={form.minQuantity} onChange={set("minQuantity")} dir="ltr" />
            </div>
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")}</Label>
            <Textarea value={form.description} onChange={set("description")} rows={2} />
          </div>
          <CustomFieldsInputs entityType="product" values={customValues} onChange={setCustomValues} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{editingId ? t("common.save") : t("common.create")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Quick Stock Adjustment dialog */}
      <Dialog open={!!adjustProduct} onOpenChange={(o) => !o && setAdjustProduct(null)}>
        <DialogHeader>
          <DialogTitle>{t("inventory.adjustStock")} — {adjustProduct?.name}</DialogTitle>
          <DialogDescription>
            {t("inventory.quantity")}: {adjustProduct?.quantity ?? 0}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleAdjust} className="space-y-3">
          <div className="space-y-1">
            <Label>{t("inventory.deltaHint")}</Label>
            <Input type="number" value={adjustDelta} onChange={(e) => setAdjustDelta(e.target.value)} required dir="ltr" />
          </div>
          <div className="space-y-1">
            <Label>{t("inventory.reason")} *</Label>
            <Input value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} required placeholder="Stocktake / Damaged / Supplier bonus" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAdjustProduct(null)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.save")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Product Movements + IMEI Serials dialog */}
      <Dialog open={!!detailProductId} onOpenChange={(o) => !o && setDetailProductId(null)} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{detailData?.product?.name ?? t("inventory.movements")}</DialogTitle>
          <DialogDescription className="font-mono" dir="ltr">{detailData?.product?.sku}</DialogDescription>
        </DialogHeader>
        <Tabs value={detailTab} onValueChange={setDetailTab}>
          <TabsList>
            <TabsTrigger value="movements">
              <History className="size-3.5 me-1" />
              {t("inventory.movements")}
            </TabsTrigger>
            <TabsTrigger value="serials">
              <Barcode className="size-3.5 me-1" />
              IMEI / {t("repairs.serial")} ({detailData?.product?.serializedItems?.length ?? 0})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="movements">
            <div className="max-h-72 space-y-2 overflow-y-auto text-sm">
              {(detailData?.product?.stockMovements ?? []).map(
                (m: { id: string; type: string; quantity: number; beforeQty: number; afterQty: number; reason?: string; createdAt: string; user?: { name: string } }) => (
                  <div key={m.id} className="flex items-center justify-between rounded-lg border p-2.5">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge variant={m.quantity > 0 ? "success" : "destructive"}>
                          {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                        </Badge>
                        <span className="font-mono text-xs">{m.type}</span>
                        <span className="text-xs text-muted-foreground">
                          ({m.beforeQty} → {m.afterQty})
                        </span>
                      </div>
                      {m.reason && <p className="mt-1 text-xs text-muted-foreground">{m.reason}</p>}
                    </div>
                    <div className="text-end text-xs text-muted-foreground">
                      <p>{formatDateTime(m.createdAt)}</p>
                      {m.user?.name && <p>{m.user.name}</p>}
                    </div>
                  </div>
                )
              )}
              {(!detailData?.product?.stockMovements || detailData.product.stockMovements.length === 0) && (
                <p className="py-6 text-center text-muted-foreground">{t("common.noResults")}</p>
              )}
            </div>
          </TabsContent>

          <TabsContent value="serials">
            {canEdit && (
              <form onSubmit={handleAddImei} className="mb-3 flex gap-2">
                <Input
                  value={newImei}
                  onChange={(e) => setNewImei(e.target.value)}
                  placeholder="IMEI / S/N"
                  dir="ltr"
                  className="font-mono"
                  required
                />
                <Input
                  value={newImeiNotes}
                  onChange={(e) => setNewImeiNotes(e.target.value)}
                  placeholder={t("common.notes")}
                />
                <Button type="submit" size="sm">
                  <Plus className="size-4" />
                </Button>
              </form>
            )}
            <div className="max-h-64 space-y-2 overflow-y-auto text-sm">
              {(detailData?.product?.serializedItems ?? []).map(
                (s: { id: string; imei: string; status: string; notes?: string; createdAt: string }) => (
                  <div key={s.id} className="flex items-center justify-between rounded-lg border p-2.5">
                    <div>
                      <p className="font-mono text-xs font-semibold" dir="ltr">{s.imei}</p>
                      {s.notes && <p className="text-xs text-muted-foreground">{s.notes}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={s.status === "IN_STOCK" ? "success" : "secondary"}>{s.status}</Badge>
                      {canEdit && s.status !== "SOLD" && (
                        <Button size="icon-sm" variant="ghost" onClick={() => handleDeleteImei(s.id)}>
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </div>
                )
              )}
              {(!detailData?.product?.serializedItems || detailData.product.serializedItems.length === 0) && (
                <p className="py-6 text-center text-muted-foreground">{t("common.noResults")}</p>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen} className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("inventory.importCsv")}</DialogTitle>
          <DialogDescription>{t("inventory.importCsvDesc")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submitCsvImport} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Input type="file" accept=".csv,text/csv" onChange={handleCsvFile} />
            <Button type="button" size="sm" variant="outline" onClick={downloadTemplate}>
              {t("inventory.csvTemplate")}
            </Button>
          </div>
          <Textarea
            value={importCsv}
            onChange={(e) => setImportCsv(e.target.value)}
            rows={6}
            dir="ltr"
            className="font-mono text-xs"
            placeholder="sku,name,category,brand,costPrice,sellPrice,quantity,minQuantity"
            required
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setImportOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit" disabled={importing}>
              {importing ? t("common.loading") : t("inventory.importCsv")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <Dialog
        open={!!labelProduct}
        onOpenChange={(o) => {
          if (!o) {
            setLabelProduct(null);
            setLabelCopies(1);
          }
        }}
        className={labelCopies > 1 ? "max-w-3xl" : undefined}
      >
        <DialogHeader className="no-print">
          <DialogTitle>{t("inventory.printLabel")}</DialogTitle>
          <DialogDescription>{t("inventory.labelCopiesHint")}</DialogDescription>
        </DialogHeader>
        {labelProduct && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 no-print">
              <Label className="text-xs">{t("inventory.copies")}:</Label>
              {[1, 4, 8, 12].map((n) => (
                <Button
                  key={n}
                  type="button"
                  size="sm"
                  variant={labelCopies === n ? "default" : "outline"}
                  onClick={() => setLabelCopies(n)}
                >
                  ×{n}
                </Button>
              ))}
              <Input
                type="number"
                min="1"
                max="24"
                value={labelCopies}
                onChange={(e) => setLabelCopies(Math.min(24, Math.max(1, Number(e.target.value) || 1)))}
                className="h-8 w-16 text-center text-xs"
                dir="ltr"
              />
            </div>
            <div
              className={
                labelCopies === 1
                  ? "mx-auto w-full max-w-[280px]"
                  : "grid grid-cols-2 gap-2 sm:grid-cols-3"
              }
            >
              {Array.from({ length: labelCopies }).map((_, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border-2 border-dashed bg-white p-2.5 text-center text-black break-inside-avoid"
                >
                  <p className="truncate text-xs font-bold">{labelProduct.name}</p>
                  {labelProduct.brand && <p className="text-[10px] text-neutral-600">{labelProduct.brand}</p>}
                  <div className="my-1.5">
                    <BarcodeSvg value={labelProduct.sku} height={labelCopies > 1 ? 34 : 44} />
                  </div>
                  <p className={labelCopies > 1 ? "text-sm font-black" : "text-base font-black"}>
                    {formatCurrency(labelProduct.sellPrice)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
        <DialogFooter className="no-print">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setLabelProduct(null);
              setLabelCopies(1);
            }}
          >
            {t("common.close")}
          </Button>
          <Button type="button" onClick={() => window.print()}>
            <Printer className="size-4" />
            {t("common.print")} ({labelCopies})
          </Button>
        </DialogFooter>
      </Dialog>

      {/* Physical Inventory Stocktake / Audit modal */}
      <Dialog
        open={stocktakeOpen}
        onOpenChange={(next) => {
          setStocktakeOpen(next);
          if (!next) setStocktakeReceipt(null);
        }}
        className="max-w-3xl"
      >
        {stocktakeReceipt ? (
          <div className="space-y-4">
            <div className="space-y-4 rounded-xl border bg-background p-5 print:border-0 print:p-0">
              <div className="flex items-start justify-between gap-4 border-b pb-3">
                <div>
                  <h3 className="text-base font-extrabold">{shop.shopName || "PhoneShop Pro"}</h3>
                  {shop.settings?.shop_address && (
                    <p className="text-xs text-muted-foreground">{shop.settings.shop_address}</p>
                  )}
                  {shop.settings?.shop_phone && (
                    <p className="text-xs text-muted-foreground" dir="ltr">
                      {shop.settings.shop_phone}
                    </p>
                  )}
                </div>
                <div className="text-end">
                  <p className="text-sm font-extrabold text-primary">
                    {language === "ar"
                      ? "سند اعتماد الجرد الفعلي للمخزون"
                      : language === "fr"
                        ? "PROCÈS-VERBAL D'INVENTAIRE"
                        : "STOCKTAKE AUDIT REPORT"}
                  </p>
                  <p className="font-mono text-xs font-bold" dir="ltr">
                    {stocktakeReceipt.reference}
                  </p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {formatDateTime(stocktakeReceipt.appliedAt)}
                  </p>
                </div>
              </div>

              {stocktakeReceipt.reason && (
                <p className="text-xs text-muted-foreground">
                  {t("inventory.reason")}: <strong className="text-foreground">{stocktakeReceipt.reason}</strong>
                </p>
              )}

              <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 p-3 text-center text-xs">
                <div>
                  <p className="text-muted-foreground">{t("inventory.adjustedItems")}</p>
                  <p className="mt-0.5 text-base font-bold tabular-nums">{stocktakeReceipt.adjustedCount}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t("inventory.variance")}</p>
                  <p
                    className={`mt-0.5 text-base font-bold tabular-nums ${
                      stocktakeReceipt.netUnitsDelta < 0 ? "text-destructive" : "text-emerald-600"
                    }`}
                  >
                    {stocktakeReceipt.netUnitsDelta > 0 ? "+" : ""}
                    {stocktakeReceipt.netUnitsDelta}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">
                    {language === "ar" ? "فارق القيمة" : language === "fr" ? "Écart valeur" : "Value Variance"}
                  </p>
                  <p
                    className={`mt-0.5 text-base font-bold tabular-nums ${
                      stocktakeReceipt.netValueDelta < 0 ? "text-destructive" : "text-emerald-600"
                    }`}
                  >
                    {formatCurrency(stocktakeReceipt.netValueDelta)}
                  </p>
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto rounded-lg border print:max-h-none">
                <table className="w-full text-xs">
                  <thead className="bg-muted/60">
                    <tr>
                      <th className="p-2 text-start">{t("inventory.product")}</th>
                      <th className="p-2 text-center">{t("inventory.systemQty")}</th>
                      <th className="p-2 text-center">{t("inventory.countedQty")}</th>
                      <th className="p-2 text-center">{t("inventory.variance")}</th>
                      <th className="p-2 text-end">{language === "ar" ? "فارق التكلفة" : "Value Δ"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {stocktakeReceipt.adjustments.map((adj) => (
                      <tr key={adj.productId}>
                        <td className="p-2">
                          <p className="font-medium">{adj.name}</p>
                          <p className="font-mono text-[10px] text-muted-foreground" dir="ltr">
                            {adj.sku}
                          </p>
                        </td>
                        <td className="p-2 text-center tabular-nums">{adj.beforeQty}</td>
                        <td className="p-2 text-center font-semibold tabular-nums">{adj.afterQty}</td>
                        <td
                          className={`p-2 text-center font-bold tabular-nums ${
                            adj.delta < 0 ? "text-destructive" : "text-emerald-600"
                          }`}
                        >
                          {adj.delta > 0 ? `+${adj.delta}` : adj.delta}
                        </td>
                        <td
                          className={`p-2 text-end font-semibold tabular-nums ${
                            adj.valueDelta < 0 ? "text-destructive" : "text-emerald-600"
                          }`}
                        >
                          {formatCurrency(adj.valueDelta)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-2 gap-6 pt-6 text-center text-xs text-muted-foreground">
                <div className="border-t border-dashed pt-2">
                  {language === "ar" ? "توقيع مسؤول الجرد" : language === "fr" ? "Responsable inventaire" : "Auditor Signature"}
                </div>
                <div className="border-t border-dashed pt-2">
                  {language === "ar" ? "توقيع المدير" : language === "fr" ? "Direction" : "Manager Signature"}
                </div>
              </div>
            </div>

            <DialogFooter className="no-print">
              <Button
                variant="outline"
                onClick={() => {
                  setStocktakeReceipt(null);
                  setStocktakeOpen(false);
                }}
              >
                {t("common.close")}
              </Button>
              <Button onClick={() => window.print()}>
                <Printer className="size-4" />
                {t("common.print")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <>
            <DialogHeader className="no-print">
              <DialogTitle className="flex items-center gap-2">
                <ClipboardCheck className="size-5 text-primary" />
                {t("inventory.stocktake")}
              </DialogTitle>
              <DialogDescription>{t("inventory.stocktakeDesc")}</DialogDescription>
            </DialogHeader>

            {/* Print-only Count Sheet Header */}
            <div className="hidden print:flex items-start justify-between border-b pb-3 text-xs">
              <div>
                <p className="text-base font-bold">{shop.shopName || "PhoneShop Pro"}</p>
                {shop.settings?.shop_address && <p>{shop.settings.shop_address}</p>}
              </div>
              <div className="text-end">
                <p className="text-sm font-bold">
                  {language === "ar" ? "ورقة الجرد الفعلي للمخزون" : language === "fr" ? "Feuille de comptage" : "Stocktake Count Sheet"}
                </p>
                <p className="tabular-nums">{formatDate(new Date().toISOString())}</p>
              </div>
            </div>

            <form onSubmit={submitStocktake} className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2 no-print">
                <div className="relative">
                  <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder={t("common.search")}
                    value={stocktakeSearch}
                    onChange={(e) => setStocktakeSearch(e.target.value)}
                    className="ps-9"
                  />
                </div>
                <Input
                  placeholder={t("inventory.reason")}
                  value={stocktakeReason}
                  onChange={(e) => setStocktakeReason(e.target.value)}
                />
              </div>

              <div className="max-h-72 overflow-y-auto rounded-lg border print:max-h-none">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                    <tr>
                      <th className="p-2 text-start">{t("inventory.product")}</th>
                      <th className="p-2 text-center">{t("inventory.systemQty")}</th>
                      <th className="p-2 text-center">{t("inventory.countedQty")}</th>
                      <th className="p-2 text-end">{t("inventory.variance")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {stocktakeProducts
                      .filter((p) => {
                        const q = stocktakeSearch.trim().toLowerCase();
                        if (!q) return true;
                        return p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
                      })
                      .map((p) => {
                        const raw = countedMap[p.id];
                        const hasVal = raw !== undefined && raw !== "";
                        const parsed = hasVal ? Math.max(0, Math.floor(Number(raw))) : p.quantity;
                        const delta = Number.isNaN(parsed) ? 0 : parsed - p.quantity;
                        return (
                          <tr key={p.id} className={delta !== 0 ? "bg-amber-500/5" : ""}>
                            <td className="p-2">
                              <p className="font-medium">{p.name}</p>
                              <p className="font-mono text-[10px] text-muted-foreground" dir="ltr">
                                {p.sku}
                              </p>
                            </td>
                            <td className="p-2 text-center font-semibold tabular-nums">{p.quantity}</td>
                            <td className="p-2 text-center">
                              <Input
                                type="number"
                                min="0"
                                placeholder={String(p.quantity)}
                                value={raw ?? ""}
                                onChange={(e) => setCountedMap((m) => ({ ...m, [p.id]: e.target.value }))}
                                className="mx-auto h-7 w-20 text-center no-print"
                                dir="ltr"
                              />
                              <span className="hidden print:inline-block min-w-14 border-b border-dashed pb-0.5 tabular-nums">
                                {hasVal ? parsed : ""}
                              </span>
                            </td>
                            <td
                              className={`p-2 text-end font-bold tabular-nums ${
                                delta > 0 ? "text-emerald-600" : delta < 0 ? "text-destructive" : "text-muted-foreground"
                              }`}
                            >
                              {delta === 0 ? "0" : delta > 0 ? `+${delta}` : delta}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs">
                <span>
                  {t("inventory.adjustedItems")}: <strong className="tabular-nums">{stocktakeChanges.length}</strong>
                </span>
                <span>
                  {t("inventory.variance")}:{" "}
                  <strong
                    className={`tabular-nums ${
                      stocktakeChanges.reduce((s, c) => s + c.delta, 0) < 0 ? "text-destructive" : "text-emerald-600"
                    }`}
                  >
                    {stocktakeChanges.reduce((s, c) => s + c.delta, 0) > 0 ? "+" : ""}
                    {stocktakeChanges.reduce((s, c) => s + c.delta, 0)} (
                    {formatCurrency(stocktakeChanges.reduce((s, c) => s + c.valueDelta, 0))})
                  </strong>
                </span>
              </div>

              <div className="hidden print:grid grid-cols-2 gap-6 pt-8 text-center text-xs text-muted-foreground">
                <div className="border-t border-dashed pt-2">
                  {language === "ar" ? "توقيع مسؤول الجرد" : "Auditor Signature"}
                </div>
                <div className="border-t border-dashed pt-2">
                  {language === "ar" ? "توقيع المدير" : "Manager Signature"}
                </div>
              </div>

              <DialogFooter className="no-print">
                <Button type="button" variant="outline" onClick={() => window.print()}>
                  <Printer className="size-4" />
                  {language === "ar" ? "طباعة ورقة الجرد" : language === "fr" ? "Imprimer la feuille" : "Print Sheet"}
                </Button>
                <Button type="button" variant="outline" onClick={() => setStocktakeOpen(false)}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" disabled={applyingStocktake || stocktakeChanges.length === 0}>
                  {applyingStocktake ? t("common.loading") : t("inventory.applyStocktake")}
                </Button>
              </DialogFooter>
            </form>
          </>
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
      <InventoryErpDialog
        key={`${erpDialogProduct?.id ?? "warehouses"}-${erpDialogTab}`}
        open={erpDialogOpen}
        onOpenChange={setErpDialogOpen}
        product={erpDialogProduct}
        initialTab={erpDialogTab}
      />
      <BatchExpiryDialog open={batchExpiryOpen} onOpenChange={setBatchExpiryOpen} />
    </div>
  );
}
