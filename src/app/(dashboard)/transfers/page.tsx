"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, CheckCircle2, Plus, Printer, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { formatDateTime } from "@/lib/utils";

interface TransferRow {
  id: string;
  referenceNumber: string;
  fromBranch: string;
  toBranch: string;
  quantity: number;
  imei?: string | null;
  status: "IN_TRANSIT" | "RECEIVED" | "CANCELLED";
  notes?: string | null;
  createdAt: string;
  receivedAt?: string | null;
  product?: { id: string; sku: string; name: string } | null;
}

export default function TransfersPage() {
  const { t } = useTranslation();
  const canEdit = usePermission("inventory.edit");
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [printTransfer, setPrintTransfer] = useState<TransferRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    fromBranch: "",
    toBranch: "",
    productId: "",
    quantity: "1",
    imei: "",
    notes: "",
  });

  const { data, isLoading } = useQuery({
    queryKey: ["stock-transfers"],
    queryFn: async () => (await fetch("/api/transfers")).json(),
  });

  const { data: branchesData } = useQuery({
    queryKey: ["branches-list"],
    queryFn: async () => (await fetch("/api/branches")).json(),
    enabled: createOpen,
  });

  const { data: productsData } = useQuery({
    queryKey: ["products-for-transfer"],
    queryFn: async () => (await fetch("/api/products?limit=200")).json(),
    enabled: createOpen,
  });

  const transfers: TransferRow[] = data?.data ?? [];
  const branches: { id: string; name: string }[] = branchesData?.branches ?? [];
  const products: { id: string; sku: string; name: string; quantity: number }[] = productsData?.data ?? [];

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromBranch: form.fromBranch,
          toBranch: form.toBranch,
          productId: form.productId,
          quantity: Number(form.quantity) || 1,
          imei: form.imei.trim() || undefined,
          notes: form.notes.trim() || undefined,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("common.saved"), { description: d.transfer?.referenceNumber });
      setCreateOpen(false);
      setForm({ fromBranch: "", toBranch: "", productId: "", quantity: "1", imei: "", notes: "" });
      queryClient.invalidateQueries({ queryKey: ["stock-transfers"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
    } finally {
      setSaving(false);
    }
  }

  async function handleAction(id: string, action: "receive" | "cancel") {
    const res = await fetch(`/api/transfers/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    queryClient.invalidateQueries({ queryKey: ["stock-transfers"] });
    queryClient.invalidateQueries({ queryKey: ["products"] });
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("transfers.title")}
        description={t("transfers.subtitle")}
        action={
          canEdit ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" />
              {t("transfers.new")}
            </Button>
          ) : undefined
        }
      />

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : transfers.length === 0 ? (
        <EmptyState icon={<ArrowLeftRight className="size-10" />} title={t("common.noData")} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("tradeIn.ref")}</TableHead>
              <TableHead>{t("transfers.route")}</TableHead>
              <TableHead>{t("sales.selectProduct")}</TableHead>
              <TableHead>{t("sales.quantity")}</TableHead>
              <TableHead>{t("common.status")}</TableHead>
              <TableHead>{t("common.date")}</TableHead>
              <TableHead className="no-print">{t("common.actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {transfers.map((tr) => (
              <TableRow key={tr.id}>
                <TableCell className="font-mono text-xs font-semibold" dir="ltr">
                  {tr.referenceNumber}
                </TableCell>
                <TableCell className="text-xs">
                  <span className="font-medium">{tr.fromBranch}</span> → <span className="font-medium">{tr.toBranch}</span>
                </TableCell>
                <TableCell className="text-xs">
                  <p className="font-medium">{tr.product?.name ?? "—"}</p>
                  {tr.imei && (
                    <p className="font-mono text-[10px] text-muted-foreground" dir="ltr">
                      IMEI: {tr.imei}
                    </p>
                  )}
                </TableCell>
                <TableCell className="font-bold text-xs">{tr.quantity}</TableCell>
                <TableCell>
                  <Badge variant={tr.status === "RECEIVED" ? "success" : tr.status === "CANCELLED" ? "destructive" : "warning"}>
                    {t(`transferStatus.${tr.status}`)}
                  </Badge>
                </TableCell>
                <TableCell className="text-xs">{formatDateTime(tr.createdAt)}</TableCell>
                <TableCell className="no-print">
                  <div className="flex flex-wrap gap-1">
                    {canEdit && tr.status === "IN_TRANSIT" && (
                      <>
                        <Button size="sm" onClick={() => handleAction(tr.id, "receive")}>
                          <CheckCircle2 className="size-3.5" />
                          {t("transfers.receive")}
                        </Button>
                        <Button size="sm" variant="destructive" onClick={() => handleAction(tr.id, "cancel")}>
                          <XCircle className="size-3.5" />
                          {t("common.cancel")}
                        </Button>
                      </>
                    )}
                    <Button size="icon-sm" variant="ghost" onClick={() => setPrintTransfer(tr)}>
                      <Printer className="size-4" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {/* New Transfer Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogHeader>
          <DialogTitle>{t("transfers.new")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleCreate} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("transfers.fromBranch")} *</Label>
              {branches.length > 0 ? (
                <Select value={form.fromBranch} onChange={(e) => setForm((f) => ({ ...f, fromBranch: e.target.value }))} required>
                  <option value="">—</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.name}>{b.name}</option>
                  ))}
                </Select>
              ) : (
                <Input value={form.fromBranch} onChange={(e) => setForm((f) => ({ ...f, fromBranch: e.target.value }))} required />
              )}
            </div>
            <div className="space-y-1">
              <Label>{t("transfers.toBranch")} *</Label>
              {branches.length > 0 ? (
                <Select value={form.toBranch} onChange={(e) => setForm((f) => ({ ...f, toBranch: e.target.value }))} required>
                  <option value="">—</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.name}>{b.name}</option>
                  ))}
                </Select>
              ) : (
                <Input value={form.toBranch} onChange={(e) => setForm((f) => ({ ...f, toBranch: e.target.value }))} required />
              )}
            </div>
          </div>
          <div className="space-y-1">
            <Label>{t("sales.selectProduct")} *</Label>
            <Select value={form.productId} onChange={(e) => setForm((f) => ({ ...f, productId: e.target.value }))} required>
              <option value="">—</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} — {p.name} ({p.quantity})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("sales.quantity")} *</Label>
              <Input type="number" min="1" value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} required />
            </div>
            <div className="space-y-1">
              <Label>IMEI ({t("common.optional")})</Label>
              <Input value={form.imei} onChange={(e) => setForm((f) => ({ ...f, imei: e.target.value }))} dir="ltr" />
            </div>
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")}</Label>
            <Textarea value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} rows={2} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit" disabled={saving}>{saving ? t("common.loading") : t("common.save")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Printable Bon de Transfert */}
      <Dialog open={!!printTransfer} onOpenChange={(o) => !o && setPrintTransfer(null)}>
        <DialogHeader className="no-print">
          <DialogTitle>{t("transfers.slipTitle")}</DialogTitle>
        </DialogHeader>
        {printTransfer && (
          <div className="space-y-3 rounded-lg border bg-white p-4 text-sm text-black">
            <div className="flex justify-between border-b pb-2">
              <div>
                <p className="font-bold">{t("transfers.slipTitle")}</p>
                <p className="font-mono text-xs" dir="ltr">{printTransfer.referenceNumber}</p>
              </div>
              <p className="text-xs">{formatDateTime(printTransfer.createdAt)}</p>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <p><strong>{t("transfers.fromBranch")}:</strong> {printTransfer.fromBranch}</p>
              <p><strong>{t("transfers.toBranch")}:</strong> {printTransfer.toBranch}</p>
              <p><strong>{t("sales.selectProduct")}:</strong> {printTransfer.product?.name}</p>
              <p><strong>{t("sales.quantity")}:</strong> {printTransfer.quantity}</p>
              {printTransfer.imei && <p className="col-span-2 font-mono" dir="ltr">IMEI: {printTransfer.imei}</p>}
            </div>
            {printTransfer.notes && <p className="border-t pt-2 text-xs">{printTransfer.notes}</p>}
            <div className="grid grid-cols-2 gap-4 border-t pt-6 text-center text-xs">
              <div className="border-t border-black/30 pt-1">{t("transfers.fromBranch")}</div>
              <div className="border-t border-black/30 pt-1">{t("transfers.toBranch")}</div>
            </div>
          </div>
        )}
        <DialogFooter className="no-print">
          <Button variant="outline" onClick={() => setPrintTransfer(null)}>{t("common.close")}</Button>
          <Button onClick={() => window.print()}>
            <Printer className="size-4" />
            {t("common.print")}
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
