"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, MessageCircle, Pencil, Wallet, Wrench } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Skeleton, StatCard } from "@/components/ui/misc";
import { RepairStatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { formatCurrency, formatDate } from "@/lib/utils";

export default function CustomerDetailPage() {
  const { t, dir } = useTranslation();
  const canEdit = usePermission("customers.edit");
  const params = useParams();
  const id = params.id as string;
  const queryClient = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", email: "", address: "", city: "", notes: "" });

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

  const BackIcon = dir === "rtl" ? ArrowRight : ArrowLeft;
  const cleanPhone = String(customer.phone ?? "").replace(/[^\d+]/g, "");
  const waHref = cleanPhone ? `https://wa.me/${cleanPhone.replace(/^\+/, "").replace(/^0/, "213")}` : null;

  function openEdit() {
    setForm({
      name: customer.name ?? "",
      phone: customer.phone ?? "",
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

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href="/customers">
          <Button variant="outline" size="sm">
            <BackIcon className="size-4" />
            {t("common.back")}
          </Button>
        </Link>
        <div className="ms-auto flex gap-2">
          {waHref && (
            <a href={waHref} target="_blank" rel="noreferrer">
              <Button variant="outline" size="sm">
                <MessageCircle className="size-4 text-emerald-600" />
                WhatsApp
              </Button>
            </a>
          )}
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

          <CustomerTabs customer={customer} />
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
              <Label>{t("common.email")}</Label>
              <Input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} dir="ltr" />
            </div>
            <div className="space-y-1">
              <Label>{t("common.city")}</Label>
              <Input value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} />
            </div>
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

function CustomerTabs({ customer }: { customer: { repairs: unknown[]; sales: unknown[] } }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState("repairs");
  const repairs = customer.repairs as { id: string; ticketNumber: string; brand: string; model: string; status: string; createdAt: string }[];
  const sales = customer.sales as { id: string; invoiceNumber: string; total: number; createdAt: string }[];

  return (
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList>
        <TabsTrigger value="repairs">{t("customers.repairHistory")}</TabsTrigger>
        <TabsTrigger value="sales">{t("customers.purchaseHistory")}</TabsTrigger>
      </TabsList>
      <TabsContent value="repairs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("repairs.ticket")}</TableHead>
              <TableHead>{t("repairs.device")}</TableHead>
              <TableHead>{t("common.status")}</TableHead>
              <TableHead>{t("common.date")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {repairs.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Link href={`/repairs/${r.id}`} className="font-mono text-xs text-primary hover:underline">{r.ticketNumber}</Link>
                </TableCell>
                <TableCell className="text-xs">{r.brand} {r.model}</TableCell>
                <TableCell><RepairStatusBadge status={r.status} /></TableCell>
                <TableCell className="text-xs">{formatDate(r.createdAt)}</TableCell>
              </TableRow>
            ))}
            {repairs.length === 0 && (
              <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">{t("common.noResults")}</TableCell></TableRow>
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
              <TableHead>{t("common.date")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sales.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="font-mono text-xs">{s.invoiceNumber}</TableCell>
                <TableCell className="font-semibold">{formatCurrency(s.total)}</TableCell>
                <TableCell className="text-xs">{formatDate(s.createdAt)}</TableCell>
              </TableRow>
            ))}
            {sales.length === 0 && (
              <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">{t("common.noResults")}</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TabsContent>
    </Tabs>
  );
}
