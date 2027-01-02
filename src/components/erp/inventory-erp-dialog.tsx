"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Boxes, CalendarClock, Plus, Trash2, Warehouse as WarehouseIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { formatCurrency, formatDate } from "@/lib/utils";

interface VariantRow {
  id: string;
  sku: string;
  color?: string | null;
  size?: string | null;
  priceDelta: number;
  quantity: number;
}

interface BatchRow {
  id: string;
  batchNumber: string;
  expiryDate?: string | null;
  quantity: number;
  unitCost: number;
  isExpired?: boolean;
  isExpiringSoon?: boolean;
  warehouse?: { id: string; name: string; code: string } | null;
}

interface WarehouseRow {
  id: string;
  name: string;
  code: string;
  branchName: string;
  isDefault: boolean;
}

export function InventoryErpDialog({
  open,
  onOpenChange,
  product,
  initialTab = "variants",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: { id: string; name: string; sku: string; costPrice: number } | null;
  initialTab?: "variants" | "batches" | "warehouses";
}) {
  const { t, language } = useTranslation();
  const canEdit = usePermission("inventory.edit");
  const qc = useQueryClient();
  const [tab, setTab] = useState<string>(product ? initialTab : "warehouses");

  // Variant form
  const [vSku, setVSku] = useState("");
  const [vColor, setVColor] = useState("");
  const [vSize, setVSize] = useState("");
  const [vQty, setVQty] = useState("1");
  const [vDelta, setVDelta] = useState("0");

  // Batch form
  const [bNum, setBNum] = useState("");
  const [bWh, setBWh] = useState("");
  const [bExpiry, setBExpiry] = useState("");
  const [bQty, setBQty] = useState("10");
  const [bCost, setBCost] = useState("");

  // Warehouse transfer form
  const [trBatchId, setTrBatchId] = useState("");
  const [trDestWh, setTrDestWh] = useState("");
  const [trQty, setTrQty] = useState("1");
  const [transferring, setTransferring] = useState(false);

  // Warehouse form
  const [wName, setWName] = useState("");
  const [wCode, setWCode] = useState("");
  const [wBranch, setWBranch] = useState("Main");

  const variantsQ = useQuery<{ data: VariantRow[] }>({
    queryKey: ["product-variants", product?.id],
    queryFn: async () => (await fetch(`/api/products/${product!.id}/variants`)).json(),
    enabled: open && Boolean(product?.id),
  });

  const batchesQ = useQuery<{ data: BatchRow[] }>({
    queryKey: ["product-batches", product?.id],
    queryFn: async () => (await fetch(`/api/products/${product!.id}/batches`)).json(),
    enabled: open && Boolean(product?.id),
  });

  const warehousesQ = useQuery<{ data: WarehouseRow[] }>({
    queryKey: ["erp-warehouses"],
    queryFn: async () => (await fetch("/api/warehouses")).json(),
    enabled: open,
  });

  async function addVariant(e: React.FormEvent) {
    e.preventDefault();
    if (!product) return;
    const res = await fetch(`/api/products/${product.id}/variants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sku: vSku.trim() || `${product.sku}-${vColor || "V"}-${vSize || "1"}`,
        color: vColor.trim() || undefined,
        size: vSize.trim() || undefined,
        quantity: Number(vQty) || 0,
        priceDelta: Number(vDelta) || 0,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(d.error ?? t("common.error"));
    toast.success(t("common.saved"));
    setVSku("");
    setVColor("");
    setVSize("");
    setVQty("1");
    setVDelta("0");
    qc.invalidateQueries({ queryKey: ["product-variants", product.id] });
    qc.invalidateQueries({ queryKey: ["products"] });
  }

  async function addBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!product) return;
    const res = await fetch(`/api/products/${product.id}/batches`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        batchNumber: bNum.trim(),
        warehouseId: bWh || undefined,
        expiryDate: bExpiry || undefined,
        quantity: Number(bQty) || 1,
        unitCost: Number(bCost || product.costPrice) || 0,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(d.error ?? t("common.error"));
    toast.success(t("common.saved"));
    setBNum("");
    setBExpiry("");
    setBQty("10");
    setBCost("");
    qc.invalidateQueries({ queryKey: ["product-batches", product.id] });
    qc.invalidateQueries({ queryKey: ["products"] });
  }

  async function addWarehouse(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: wName.trim(), code: wCode.trim(), branchName: wBranch.trim() || "Main" }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(d.error ?? t("common.error"));
    toast.success(t("common.saved"));
    setWName("");
    setWCode("");
    qc.invalidateQueries({ queryKey: ["erp-warehouses"] });
  }

  async function deleteWarehouse(id: string) {
    const res = await fetch(`/api/warehouses?id=${id}`, { method: "DELETE" });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(d.error ?? t("common.error"));
    toast.success(t("common.saved"));
    qc.invalidateQueries({ queryKey: ["erp-warehouses"] });
  }

  const variants = variantsQ.data?.data ?? [];
  const batches = batchesQ.data?.data ?? [];
  const warehouses = warehousesQ.data?.data ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange} className="max-w-3xl">
      <DialogHeader>
        <DialogTitle>
          {product ? `${product.name} (${product.sku})` : t("erp.warehouses")}
        </DialogTitle>
        <DialogDescription>
          {t("erp.variants")} · {t("erp.batches")} · {t("erp.warehouses")}
        </DialogDescription>
      </DialogHeader>

      <Tabs value={product ? tab : "warehouses"} onValueChange={setTab}>
        <TabsList className="mb-4">
          {product && (
            <TabsTrigger value="variants" className="gap-1.5">
              <Boxes className="size-3.5" />
              {t("erp.variants")} ({variants.length})
            </TabsTrigger>
          )}
          {product && (
            <TabsTrigger value="batches" className="gap-1.5">
              <CalendarClock className="size-3.5" />
              {t("erp.batches")} ({batches.length})
            </TabsTrigger>
          )}
          <TabsTrigger value="warehouses" className="gap-1.5">
            <WarehouseIcon className="size-3.5" />
            {t("erp.warehouses")} ({warehouses.length})
          </TabsTrigger>
        </TabsList>

        {product && (
          <TabsContent value="variants" className="space-y-4">
            {canEdit && (
              <form onSubmit={addVariant} className="grid gap-2.5 rounded-xl border border-border/80 bg-muted/30 p-3.5 sm:grid-cols-5">
                <div className="space-y-1">
                  <Label className="text-xs">SKU</Label>
                  <Input value={vSku} onChange={(e) => setVSku(e.target.value)} placeholder={`${product.sku}-M`} dir="ltr" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">اللون / Color</Label>
                  <Input value={vColor} onChange={(e) => setVColor(e.target.value)} placeholder="Black" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">المقاس / Size</Label>
                  <Input value={vSize} onChange={(e) => setVSize(e.target.value)} placeholder="L / 42" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("common.quantity")}</Label>
                  <Input type="number" min="0" value={vQty} onChange={(e) => setVQty(e.target.value)} dir="ltr" />
                </div>
                <div className="flex items-end">
                  <Button type="submit" size="sm" className="w-full">
                    <Plus className="size-4 me-1" />
                    {t("common.add")}
                  </Button>
                </div>
              </form>
            )}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>SKU</TableHead>
                  <TableHead>اللون / Color</TableHead>
                  <TableHead>المقاس / Size</TableHead>
                  <TableHead>{t("common.quantity")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {variants.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="text-xs tabular-nums" dir="ltr">{v.sku}</TableCell>
                    <TableCell>{v.color || "—"}</TableCell>
                    <TableCell>{v.size || "—"}</TableCell>
                    <TableCell className="font-semibold tabular-nums">{v.quantity}</TableCell>
                  </TableRow>
                ))}
                {variants.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-sm text-muted-foreground">
                      {t("common.noResults")}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TabsContent>
        )}

        {product && (
          <TabsContent value="batches" className="space-y-4">
            {canEdit && (
              <form onSubmit={addBatch} className="grid gap-2.5 rounded-xl border border-border/80 bg-muted/30 p-3.5 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label className="text-xs">رقم الدفعة / Lot *</Label>
                  <Input value={bNum} onChange={(e) => setBNum(e.target.value)} placeholder="LOT-2026-01" dir="ltr" required />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("erp.warehouses")}</Label>
                  <Select value={bWh} onChange={(e) => setBWh(e.target.value)}>
                    <option value="">{t("common.none")}</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">تاريخ الصلاحية / Expiry</Label>
                  <Input type="date" value={bExpiry} onChange={(e) => setBExpiry(e.target.value)} dir="ltr" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("common.quantity")} *</Label>
                  <Input type="number" min="1" value={bQty} onChange={(e) => setBQty(e.target.value)} dir="ltr" required />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">تكلفة الوحدة / Cost</Label>
                  <Input type="number" min="0" value={bCost} onChange={(e) => setBCost(e.target.value)} placeholder={String(product.costPrice)} dir="ltr" />
                </div>
                <div className="flex items-end">
                  <Button type="submit" size="sm" className="w-full">
                    <Plus className="size-4 me-1" />
                    {t("common.add")}
                  </Button>
                </div>
              </form>
            )}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Lot</TableHead>
                  <TableHead>{t("erp.warehouses")}</TableHead>
                  <TableHead>الصلاحية</TableHead>
                  <TableHead>{t("common.quantity")}</TableHead>
                  <TableHead>التكلفة</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {batches.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell className="text-xs font-medium tabular-nums" dir="ltr">{b.batchNumber}</TableCell>
                    <TableCell className="text-xs">{b.warehouse?.name ?? "—"}</TableCell>
                    <TableCell className="text-xs tabular-nums">
                      {b.expiryDate ? formatDate(b.expiryDate) : "—"}
                      {b.isExpired && <Badge variant="destructive" className="ms-1.5">منتهي</Badge>}
                      {!b.isExpired && b.isExpiringSoon && <Badge variant="warning" className="ms-1.5">قريب الانتهاء</Badge>}
                    </TableCell>
                    <TableCell className="font-semibold tabular-nums">{b.quantity}</TableCell>
                    <TableCell className="text-xs tabular-nums">{formatCurrency(b.unitCost)}</TableCell>
                  </TableRow>
                ))}
                {batches.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-sm text-muted-foreground">
                      {t("common.noResults")}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>

            {canEdit && warehouses.length >= 2 && batches.length > 0 && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!trBatchId || !trDestWh || transferring) return;
                  setTransferring(true);
                  try {
                    const res = await fetch("/api/warehouses/transfer", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        batchId: trBatchId,
                        toWarehouseId: trDestWh,
                        quantity: Number(trQty) || 1,
                      }),
                    });
                    const d = await res.json().catch(() => ({}));
                    if (!res.ok) {
                      toast.error(d.error ?? t("common.error"));
                      return;
                    }
                    toast.success(
                      language === "ar"
                        ? `تم نقل ×${d.movedQuantity} إلى ${d.toWarehouseName}`
                        : `Transferred ×${d.movedQuantity} → ${d.toWarehouseName}`,
                    );
                    setTrBatchId("");
                    setTrDestWh("");
                    setTrQty("1");
                    qc.invalidateQueries({ queryKey: ["product-batches", product.id] });
                    qc.invalidateQueries({ queryKey: ["batches-expiring"] });
                  } finally {
                    setTransferring(false);
                  }
                }}
                className="grid gap-2.5 rounded-xl border border-primary/20 bg-primary/5 p-3.5 sm:grid-cols-4"
              >
                <div className="sm:col-span-4 flex items-center gap-1.5 text-xs font-semibold text-primary">
                  <ArrowLeftRight className="size-3.5" />
                  {language === "ar" ? "تحويل دفعة بين المخازن" : language === "fr" ? "Transfert entre entrepôts" : "Inter-Warehouse Transfer"}
                </div>
                <Select value={trBatchId} onChange={(e) => setTrBatchId(e.target.value)} required>
                  <option value="">{language === "ar" ? "اختر الدفعة" : "Select lot"}</option>
                  {batches.filter((b) => b.quantity > 0).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.batchNumber} ({b.warehouse?.name ?? "Main"} · ×{b.quantity})
                    </option>
                  ))}
                </Select>
                <Select value={trDestWh} onChange={(e) => setTrDestWh(e.target.value)} required>
                  <option value="">{language === "ar" ? "المخزن المستلم" : "Destination warehouse"}</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
                  ))}
                </Select>
                <Input type="number" min="1" value={trQty} onChange={(e) => setTrQty(e.target.value)} dir="ltr" required />
                <Button type="submit" size="sm" disabled={transferring || !trBatchId || !trDestWh}>
                  <ArrowLeftRight className="size-3.5 me-1" />
                  {language === "ar" ? "نقل" : "Transfer"}
                </Button>
              </form>
            )}
          </TabsContent>
        )}

        <TabsContent value="warehouses" className="space-y-4">
          {canEdit && (
            <form onSubmit={addWarehouse} className="grid gap-2.5 rounded-xl border border-border/80 bg-muted/30 p-3.5 sm:grid-cols-4">
              <div className="space-y-1">
                <Label className="text-xs">{t("common.name")} *</Label>
                <Input value={wName} onChange={(e) => setWName(e.target.value)} placeholder="مخزن التبريد" required />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">الرمز / Code *</Label>
                <Input value={wCode} onChange={(e) => setWCode(e.target.value)} placeholder="WH-02" dir="ltr" required />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("repairs.branch")}</Label>
                <Input value={wBranch} onChange={(e) => setWBranch(e.target.value)} placeholder="Main" />
              </div>
              <div className="flex items-end">
                <Button type="submit" size="sm" className="w-full">
                  <Plus className="size-4 me-1" />
                  {t("common.create")}
                </Button>
              </div>
            </form>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("common.name")}</TableHead>
                <TableHead>Code</TableHead>
                <TableHead>{t("repairs.branch")}</TableHead>
                {canEdit && <TableHead>{t("common.actions")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {warehouses.map((w) => (
                <TableRow key={w.id}>
                  <TableCell className="font-medium">
                    {w.name} {w.isDefault && <Badge variant="info" className="ms-1">رئيسي</Badge>}
                  </TableCell>
                  <TableCell className="text-xs tabular-nums" dir="ltr">{w.code}</TableCell>
                  <TableCell className="text-xs">{w.branchName}</TableCell>
                  {canEdit && (
                    <TableCell>
                      {!w.isDefault && (
                        <Button size="icon-sm" variant="ghost" onClick={() => deleteWarehouse(w.id)}>
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TabsContent>
      </Tabs>
    </Dialog>
  );
}
