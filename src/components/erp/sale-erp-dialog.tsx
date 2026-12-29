"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, CheckCircle2, RefreshCw } from "lucide-react";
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

interface InstallmentRow {
  id: string;
  installmentNo: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  status: string;
  paidAt?: string | null;
}

interface ReturnRow {
  id: string;
  returnNumber: string;
  type: string;
  refundAmount: number;
  reason: string;
  createdAt: string;
}

export function SaleErpDialog({
  sale,
  onClose,
  products,
}: {
  sale: {
    id: string;
    invoiceNumber: string;
    total: number;
    amountPaid: number;
    status: string;
    items: { id: string; productId?: string | null; name: string; quantity: number; unitPrice: number }[];
  } | null;
  onClose: () => void;
  products: { id: string; name: string; sellPrice: number; quantity: number }[];
}) {
  const { t } = useTranslation();
  const canCreate = usePermission("sales.create");
  const canRefund = usePermission("sales.refund");
  const qc = useQueryClient();

  const [tab, setTab] = useState("installments");
  const [returnType, setReturnType] = useState<"RETURN" | "EXCHANGE">("RETURN");
  const [selectedItemIdx, setSelectedItemIdx] = useState("0");
  const [returnQty, setReturnQty] = useState("1");
  const [exchangeProductId, setExchangeProductId] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const instQ = useQuery<{ data: InstallmentRow[] }>({
    queryKey: ["sale-installments", sale?.id],
    queryFn: async () => (await fetch(`/api/sales/${sale!.id}/installments`)).json(),
    enabled: Boolean(sale?.id),
  });

  const retQ = useQuery<{ data: ReturnRow[] }>({
    queryKey: ["sale-returns", sale?.id],
    queryFn: async () => (await fetch(`/api/sales/${sale!.id}/returns`)).json(),
    enabled: Boolean(sale?.id),
  });

  async function payInstallment(inst: InstallmentRow) {
    if (!sale) return;
    const remaining = Math.max(0, Number(inst.amount) - Number(inst.paidAmount));
    if (remaining <= 0) return;
    const res = await fetch(`/api/sales/${sale.id}/installments`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ installmentId: inst.id, amount: remaining }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(d.error ?? t("common.error"));
    toast.success(t("common.saved"));
    qc.invalidateQueries({ queryKey: ["sale-installments", sale.id] });
    qc.invalidateQueries({ queryKey: ["sales"] });
  }

  async function submitReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!sale) return;
    const item = sale.items[Number(selectedItemIdx)] ?? sale.items[0];
    if (!item) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/sales/${sale.id}/returns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: returnType,
          reason: reason.trim(),
          items: [
            {
              productId: item.productId || undefined,
              name: item.name,
              quantity: Math.min(item.quantity, Math.max(1, Number(returnQty) || 1)),
              unitPrice: item.unitPrice,
            },
          ],
          exchangeItem:
            returnType === "EXCHANGE" && exchangeProductId
              ? { productId: exchangeProductId, quantity: Math.max(1, Number(returnQty) || 1) }
              : undefined,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(d.error ?? t("common.error"));
      toast.success(t("common.saved"));
      setReason("");
      qc.invalidateQueries({ queryKey: ["sale-returns", sale.id] });
      qc.invalidateQueries({ queryKey: ["sales"] });
      qc.invalidateQueries({ queryKey: ["products-pos"] });
    } finally {
      setSubmitting(false);
    }
  }

  const installments = instQ.data?.data ?? [];
  const returns = retQ.data?.data ?? [];

  return (
    <Dialog open={Boolean(sale)} onOpenChange={(o) => !o && onClose()} className="max-w-2xl">
      <DialogHeader>
        <DialogTitle className="tabular-nums">{sale?.invoiceNumber}</DialogTitle>
        <DialogDescription>
          {t("erp.installments")} · {t("erp.returns")}
        </DialogDescription>
      </DialogHeader>

      {sale && (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="mb-4">
            <TabsTrigger value="installments" className="gap-1.5">
              <CalendarCheck className="size-3.5" />
              {t("erp.installments")} ({installments.length})
            </TabsTrigger>
            <TabsTrigger value="returns" className="gap-1.5">
              <RefreshCw className="size-3.5" />
              {t("erp.returns")} ({returns.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="installments">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>{t("common.date")}</TableHead>
                  <TableHead>{t("common.total")}</TableHead>
                  <TableHead>{t("sales.amountPaid")}</TableHead>
                  <TableHead>{t("common.status")}</TableHead>
                  {canCreate && <TableHead>{t("common.actions")}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {installments.map((inst) => (
                  <TableRow key={inst.id}>
                    <TableCell className="tabular-nums">{inst.installmentNo}</TableCell>
                    <TableCell className="text-xs tabular-nums">{formatDate(inst.dueDate)}</TableCell>
                    <TableCell className="font-medium tabular-nums">{formatCurrency(inst.amount)}</TableCell>
                    <TableCell className="tabular-nums">{formatCurrency(inst.paidAmount)}</TableCell>
                    <TableCell>
                      <Badge variant={inst.status === "PAID" ? "success" : inst.status === "PARTIAL" ? "warning" : "secondary"}>
                        {inst.status}
                      </Badge>
                    </TableCell>
                    {canCreate && (
                      <TableCell>
                        {inst.status !== "PAID" && (
                          <Button size="sm" variant="outline" onClick={() => payInstallment(inst)}>
                            <CheckCircle2 className="size-3.5 me-1" />
                            تحصيل القسط
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
                {installments.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-sm text-muted-foreground">
                      لا توجد أقساط مجدولة لهذه الفاتورة
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TabsContent>

          <TabsContent value="returns" className="space-y-4">
            {canRefund && sale.items.length > 0 && (
              <form onSubmit={submitReturn} className="grid gap-3 rounded-xl border border-border/80 bg-muted/30 p-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">نوع العملية</Label>
                  <Select value={returnType} onChange={(e) => setReturnType(e.target.value as "RETURN" | "EXCHANGE")}>
                    <option value="RETURN">إرجاع جزئي / Return</option>
                    <option value="EXCHANGE">استبدال بمنتج آخر / Exchange</option>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">المنتج المرجع</Label>
                  <Select value={selectedItemIdx} onChange={(e) => setSelectedItemIdx(e.target.value)}>
                    {sale.items.map((it, idx) => (
                      <option key={it.id} value={String(idx)}>
                        {it.name} (×{it.quantity})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("common.quantity")}</Label>
                  <Input type="number" min="1" value={returnQty} onChange={(e) => setReturnQty(e.target.value)} dir="ltr" />
                </div>
                {returnType === "EXCHANGE" && (
                  <div className="space-y-1">
                    <Label className="text-xs">المنتج البديل *</Label>
                    <Select value={exchangeProductId} onChange={(e) => setExchangeProductId(e.target.value)} required>
                      <option value="">— اختر المنتج البديل —</option>
                      {products.filter((p) => p.quantity > 0).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.quantity})
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-xs">سبب الإرجاع أو الاستبدال *</Label>
                  <Input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} placeholder="مثال: تغيير المقاس أو عيب مصنعي" />
                </div>
                <div className="sm:col-span-2 flex justify-end">
                  <Button type="submit" size="sm" disabled={submitting}>
                    {submitting ? t("common.loading") : t("common.confirm")}
                  </Button>
                </div>
              </form>
            )}

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>النوع</TableHead>
                  <TableHead>السبب</TableHead>
                  <TableHead>المبلغ</TableHead>
                  <TableHead>{t("common.date")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {returns.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-xs tabular-nums" dir="ltr">{r.returnNumber}</TableCell>
                    <TableCell><Badge variant={r.type === "EXCHANGE" ? "info" : "warning"}>{r.type}</Badge></TableCell>
                    <TableCell className="text-xs">{r.reason}</TableCell>
                    <TableCell className="tabular-nums">{formatCurrency(r.refundAmount)}</TableCell>
                    <TableCell className="text-xs tabular-nums">{formatDate(r.createdAt)}</TableCell>
                  </TableRow>
                ))}
                {returns.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-sm text-muted-foreground">
                      {t("common.noResults")}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TabsContent>
        </Tabs>
      )}
    </Dialog>
  );
}
