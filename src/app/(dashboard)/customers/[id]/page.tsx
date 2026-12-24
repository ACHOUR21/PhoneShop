"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CreditCard, MessageCircle, Pencil, Printer, Wallet, Wrench } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Skeleton, StatCard } from "@/components/ui/misc";
import { RepairStatusBadge, SaleStatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { formatCurrency, formatDate } from "@/lib/utils";

interface CustomerRepair {
  id: string;
  ticketNumber: string;
  brand: string;
  model: string;
  status: string;
  estimatedCost: number;
  finalCost: number;
  deposit: number;
  paidAmount?: number;
  createdAt: string;
}

interface CustomerSale {
  id: string;
  invoiceNumber: string;
  total: number;
  amountPaid: number;
  status: string;
  createdAt: string;
}

interface CustomerTradeIn {
  id: string;
  referenceNumber: string;
  brand: string;
  model: string;
  imei: string;
  buyPrice: number;
  status: string;
  createdAt: string;
}

export default function CustomerDetailPage() {
  const { t, dir } = useTranslation();
  const canEdit = usePermission("customers.edit");
  const canPayRepair = usePermission("repairs.edit");
  const canPaySale = usePermission("sales.create");
  const params = useParams();
  const id = params.id as string;
  const queryClient = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", secondaryPhone: "", email: "", address: "", city: "", notes: "" });

  const { data, isLoading } = useQuery({
    queryKey: ["customer", id],
    queryFn: async () => {
      const res = await fetch(`/api/customers/${id}`);
      if (!res.ok) throw new Error("not found");
      return res.json();
    },
  });

  if (isLoading) return <Skeleton className="h-96" />;
  const customer = data?.customer;
  if (!customer) return <p className="text-destructive">{t("errors.404")}</p>;

  const shop = data?.shop;
  const tradeIns: CustomerTradeIn[] = data?.tradeIns ?? [];
  const BackIcon = dir === "rtl" ? ArrowRight : ArrowLeft;
  const cleanPhone = String(customer.phone ?? "").replace(/[^\d+]/g, "");
  const waHref = cleanPhone ? `https://wa.me/${cleanPhone.replace(/^\+/, "").replace(/^0/, "213")}` : null;

  function openEdit() {
    setForm({
      name: customer.name ?? "",
      phone: customer.phone ?? "",
      secondaryPhone: customer.secondaryPhone ?? "",
      email: customer.email ?? "",
      address: customer.address ?? "",
      city: customer.city ?? "",
      notes: customer.notes ?? "",
    });
    setEditOpen(true);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/customers/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.saved"));
    setEditOpen(false);
    queryClient.invalidateQueries({ queryKey: ["customer", id] });
  }

  async function settleRepair(r: CustomerRepair) {
    const bill = r.finalCost || r.estimatedCost || 0;
    const paid = Math.max(r.paidAmount ?? 0, r.deposit ?? 0);
    const due = Math.max(0, bill - paid);
    if (due <= 0) return;
    const res = await fetch(`/api/repairs/${r.id}/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: due, paymentMethod: "cash", note: "Settled from customer profile" }),
    });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.saved"));
    queryClient.invalidateQueries({ queryKey: ["customer", id] });
    queryClient.invalidateQueries({ queryKey: ["customer-debts"] });
  }

  async function settleSale(s: CustomerSale) {
    const due = Math.max(0, s.total - (s.amountPaid ?? 0));
    if (due <= 0) return;
    const res = await fetch(`/api/sales/${s.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "pay", amount: due }),
    });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.saved"));
    queryClient.invalidateQueries({ queryKey: ["customer", id] });
    queryClient.invalidateQueries({ queryKey: ["customer-debts"] });
  }

  return (
    <div>
      {/* Print-only shop statement header */}
      <div className="hidden print:flex items-center justify-between border-b pb-3 mb-4">
        <div>
          <h1 className="text-lg font-bold">{shop?.name || "PhoneShop Pro"}</h1>
          {shop?.address && <p className="text-xs">{shop.address}</p>}
          {shop?.phone && <p className="text-xs" dir="ltr">{shop.phone}</p>}
        </div>
        <div className="text-end text-xs">
          <p className="font-bold">{t("customers.statement")}</p>
          <p>{formatDate(new Date().toISOString())}</p>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 no-print">
        <Link href="/customers">
          <Button variant="outline" size="sm">
            <BackIcon className="size-4" />
            {t("common.back")}
          </Button>
        </Link>
        <div className="ms-auto flex flex-wrap gap-2">
          {waHref && (
            <a href={waHref} target="_blank" rel="noreferrer">
              <Button variant="outline" size="sm">
                <MessageCircle className="size-4 text-emerald-600" />
                WhatsApp
              </Button>
            </a>
          )}
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="size-4" />
            {t("customers.statement")}
          </Button>
          {canEdit && (
            <Button variant="outline" size="sm" onClick={openEdit}>
              <Pencil className="size-4" />
              {t("common.edit")}
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">{customer.name}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">{t("common.phone")}</span><span dir="ltr">{customer.phone}</span></div>
            {customer.secondaryPhone && <div className="flex justify-between"><span className="text-muted-foreground">{t("customers.secondaryPhone")}</span><span dir="ltr">{customer.secondaryPhone}</span></div>}
            {customer.email && <div className="flex justify-between"><span className="text-muted-foreground">{t("common.email")}</span><span>{customer.email}</span></div>}
            {customer.city && <div className="flex justify-between"><span className="text-muted-foreground">{t("common.city")}</span><span>{customer.city}</span></div>}
            {customer.address && <div className="flex justify-between"><span className="text-muted-foreground">{t("common.address")}</span><span>{customer.address}</span></div>}
            <div className="flex justify-between"><span className="text-muted-foreground">{t("customers.since")}</span><span>{formatDate(customer.createdAt)}</span></div>
            {customer.notes && <p className="rounded-lg bg-muted/50 p-2 text-xs">{customer.notes}</p>}
          </CardContent>
        </Card>

        <div className="lg:col-span-2 space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard title={t("customers.totalRepairs")} value={data.stats.repairs} icon={<Wrench className="size-4" />} />
            <StatCard title={t("customers.totalSpent")} value={formatCurrency(data.stats.spent)} icon={<Wallet className="size-4" />} />
            <StatCard
              title={t("repairs.balance")}
              value={formatCurrency(data.stats.balanceDue ?? 0)}
              icon={<Wallet className="size-4" />}
              trend={(data.stats.balanceDue ?? 0) > 0 ? "down" : "neutral"}
            />
          </div>

          <CustomerTabs
            customer={customer}
            tradeIns={tradeIns}
            canPayRepair={canPayRepair}
            canPaySale={canPaySale}
            onSettleRepair={settleRepair}
            onSettleSale={settleSale}
          />
        </div>
      </div>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogHeader>
          <DialogTitle>{t("common.edit")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={saveEdit} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("common.name")} *</Label>
              <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required />
            </div>
            <div className="space-y-1">
              <Label>{t("common.phone")} *</Label>
              <Input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} dir="ltr" required />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("customers.secondaryPhone")} ({t("common.optional")})</Label>
              <Input value={form.secondaryPhone} onChange={(e) => setForm((f) => ({ ...f, secondaryPhone: e.target.value }))} dir="ltr" />
            </div>
            <div className="space-y-1">
              <Label>{t("common.email")}</Label>
              <Input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} dir="ltr" />
            </div>
          </div>
          <div className="space-y-1">
            <Label>{t("common.city")}</Label>
            <Input value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label>{t("common.address")}</Label>
            <Input value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")}</Label>
            <Textarea value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} rows={2} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.save")}</Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
}

function CustomerTabs({
  customer,
  tradeIns,
  canPayRepair,
  canPaySale,
  onSettleRepair,
  onSettleSale,
}: {
  customer: { repairs: CustomerRepair[]; sales: CustomerSale[] };
  tradeIns: CustomerTradeIn[];
  canPayRepair: boolean;
  canPaySale: boolean;
  onSettleRepair: (r: CustomerRepair) => void;
  onSettleSale: (s: CustomerSale) => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState("repairs");
  const repairs = customer.repairs ?? [];
  const sales = customer.sales ?? [];

  return (
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList className="no-print">
        <TabsTrigger value="repairs">{t("customers.repairHistory")} ({repairs.length})</TabsTrigger>
        <TabsTrigger value="sales">{t("customers.purchaseHistory")} ({sales.length})</TabsTrigger>
        <TabsTrigger value="tradeins">{t("nav.tradeIns")} ({tradeIns.length})</TabsTrigger>
      </TabsList>
      <TabsContent value="repairs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("repairs.ticket")}</TableHead>
              <TableHead>{t("repairs.device")}</TableHead>
              <TableHead>{t("common.status")}</TableHead>
              <TableHead>{t("repairs.balance")}</TableHead>
              <TableHead>{t("common.date")}</TableHead>
              {canPayRepair && <TableHead className="no-print">{t("common.actions")}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {repairs.map((r) => {
              const bill = r.finalCost || r.estimatedCost || 0;
              const paid = Math.max(r.paidAmount ?? 0, r.deposit ?? 0);
              const due = r.status === "CANCELLED" ? 0 : Math.max(0, bill - paid);
              return (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link href={`/repairs/${r.id}`} className="font-mono text-xs text-primary hover:underline">{r.ticketNumber}</Link>
                  </TableCell>
                  <TableCell className="text-xs">{r.brand} {r.model}</TableCell>
                  <TableCell><RepairStatusBadge status={r.status} /></TableCell>
                  <TableCell className="text-xs font-semibold">
                    {due > 0 ? <Badge variant="warning">{formatCurrency(due)}</Badge> : <Badge variant="success">{t("payStatus.PAID")}</Badge>}
                  </TableCell>
                  <TableCell className="text-xs">{formatDate(r.createdAt)}</TableCell>
                  {canPayRepair && (
                    <TableCell className="no-print">
                      {due > 0 && (
                        <Button size="sm" variant="outline" onClick={() => onSettleRepair(r)}>
                          <CreditCard className="size-3.5 text-emerald-600" />
                          {t("customers.settle")}
                        </Button>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
            {repairs.length === 0 && (
              <TableRow><TableCell colSpan={canPayRepair ? 6 : 5} className="text-center text-muted-foreground">{t("common.noResults")}</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TabsContent>
      <TabsContent value="sales">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("sales.invoice")}</TableHead>
              <TableHead>{t("common.total")}</TableHead>
              <TableHead>{t("common.status")}</TableHead>
              <TableHead>{t("repairs.balance")}</TableHead>
              <TableHead>{t("common.date")}</TableHead>
              {canPaySale && <TableHead className="no-print">{t("common.actions")}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {sales.map((s) => {
              const due = s.status === "PENDING" ? Math.max(0, s.total - (s.amountPaid ?? 0)) : 0;
              return (
                <TableRow key={s.id}>
                  <TableCell className="font-mono text-xs">{s.invoiceNumber}</TableCell>
                  <TableCell className="font-semibold">{formatCurrency(s.total)}</TableCell>
                  <TableCell><SaleStatusBadge status={s.status} /></TableCell>
                  <TableCell className="text-xs">
                    {due > 0 ? <Badge variant="warning">{formatCurrency(due)}</Badge> : "—"}
                  </TableCell>
                  <TableCell className="text-xs">{formatDate(s.createdAt)}</TableCell>
                  {canPaySale && (
                    <TableCell className="no-print">
                      {due > 0 && (
                        <Button size="sm" variant="outline" onClick={() => onSettleSale(s)}>
                          <CreditCard className="size-3.5 text-emerald-600" />
                          {t("customers.settle")}
                        </Button>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
            {sales.length === 0 && (
              <TableRow><TableCell colSpan={canPaySale ? 6 : 5} className="text-center text-muted-foreground">{t("common.noResults")}</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TabsContent>
      <TabsContent value="tradeins">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("tradeIn.ref")}</TableHead>
              <TableHead>{t("repairs.device")}</TableHead>
              <TableHead>IMEI</TableHead>
              <TableHead>{t("tradeIn.buyPrice")}</TableHead>
              <TableHead>{t("common.date")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tradeIns.map((ti) => (
              <TableRow key={ti.id}>
                <TableCell className="font-mono text-xs">{ti.referenceNumber}</TableCell>
                <TableCell className="text-xs">{ti.brand} {ti.model}</TableCell>
                <TableCell className="font-mono text-xs" dir="ltr">{ti.imei}</TableCell>
                <TableCell className="font-semibold">{formatCurrency(ti.buyPrice)}</TableCell>
                <TableCell className="text-xs">{formatDate(ti.createdAt)}</TableCell>
              </TableRow>
            ))}
            {tradeIns.length === 0 && (
              <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">{t("common.noResults")}</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TabsContent>
    </Tabs>
  );
}
