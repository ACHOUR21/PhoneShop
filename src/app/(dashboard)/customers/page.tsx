"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Pencil, Plus, Search, Trash2, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { CustomFieldsInputs, parseCustomValues } from "@/components/erp/custom-fields-inputs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { formatCurrency, formatDate } from "@/lib/utils";

const CUSTOMER_SEGMENTS = ["REGULAR", "VIP", "WHOLESALE", "CORPORATE"] as const;
const SEGMENT_LABELS: Record<string, string> = {
  REGULAR: "عادي",
  VIP: "VIP مميز",
  WHOLESALE: "تاجر جملة",
  CORPORATE: "شركة / مؤسسة",
};

interface CustomerRow {
  id: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  city?: string;
  segment?: string;
  notes?: string;
  customValuesJson?: string | null;
  createdAt: string;
  _count: { repairs: number; sales: number };
}

interface DebtRow {
  customerId: string;
  name: string;
  phone: string;
  repairDue: number;
  salesDue: number;
  totalDue: number;
  unpaidRepairs: number;
  unpaidSales: number;
}

const EMPTY = { name: "", phone: "", email: "", address: "", city: "", segment: "REGULAR", notes: "" };

export default function CustomersPage() {
  const { t } = useTranslation();
  const canCreate = usePermission("customers.create");
  const canEdit = usePermission("customers.edit");
  const canDelete = usePermission("customers.delete");
  const queryClient = useQueryClient();

  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [segmentFilter, setSegmentFilter] = useState("");
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [form, setFormState] = useState(EMPTY);
  const [customValues, setCustomValues] = useState<Record<string, string>>({});

  const { data, isLoading } = useQuery({
    queryKey: ["customers", search, segmentFilter, page],
    queryFn: async () => {
      const params = new URLSearchParams({ search, segment: segmentFilter, page: String(page), limit: "20" });
      const res = await fetch(`/api/customers?${params}`);
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
  });

  const { data: debtsData, isLoading: debtsLoading } = useQuery({
    queryKey: ["customer-debts"],
    queryFn: async () => (await fetch("/api/debts")).json(),
    enabled: tab === "debts",
  });

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setFormState((f) => ({ ...f, [k]: e.target.value }));

  function openCreate() {
    setEditingId(null);
    setFormState(EMPTY);
    setCustomValues({});
    setDialogOpen(true);
  }

  function openEdit(c: CustomerRow) {
    setEditingId(c.id);
    setFormState({
      name: c.name,
      phone: c.phone,
      email: c.email ?? "",
      address: c.address ?? "",
      city: c.city ?? "",
      segment: c.segment ?? "REGULAR",
      notes: c.notes ?? "",
    });
    setCustomValues(parseCustomValues(c.customValuesJson));
    setDialogOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const url = editingId ? `/api/customers/${editingId}` : "/api/customers";
    const nonEmptyCustom = Object.fromEntries(
      Object.entries(customValues).filter(([, v]) => String(v ?? "").trim() !== ""),
    );
    const res = await fetch(url, {
      method: editingId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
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
    queryClient.invalidateQueries({ queryKey: ["customers"] });
  }

  async function handleDelete() {
    if (!deleteId) return;
    const res = await fetch(`/api/customers/${deleteId}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.deleted"));
    setDeleteId(null);
    queryClient.invalidateQueries({ queryKey: ["customers"] });
  }

  const customers: CustomerRow[] = data?.data ?? [];
  const debts: DebtRow[] = debtsData?.data ?? [];
  const totalReceivables: number = debtsData?.totalReceivables ?? 0;

  return (
    <div>
      <PageHeader
        title={t("customers.title")}
        description={t("customers.subtitle")}
        action={
          canCreate ? (
            <Button onClick={openCreate}>
              <Plus className="size-4" />
              {t("customers.new")}
            </Button>
          ) : undefined
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="all">{t("customers.title")}</TabsTrigger>
          <TabsTrigger value="debts">
            <Wallet className="size-3.5 me-1" />
            {t("customers.debts")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="all">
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
              value={segmentFilter}
              onChange={(e) => {
                setSegmentFilter(e.target.value);
                setPage(1);
              }}
              className="sm:w-44"
            >
              <option value="">{t("common.all")}</option>
              {CUSTOMER_SEGMENTS.map((seg) => (
                <option key={seg} value={seg}>{SEGMENT_LABELS[seg]}</option>
              ))}
            </Select>
          </div>

          {isLoading ? (
            <Skeleton className="h-64" />
          ) : customers.length === 0 ? (
            <EmptyState icon={<Users className="size-10" />} title={t("customers.noCustomers")} />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("common.name")}</TableHead>
                    <TableHead>{t("common.phone")}</TableHead>
                    <TableHead>{t("common.city")}</TableHead>
                    <TableHead>{t("customers.totalRepairs")}</TableHead>
                    <TableHead>{t("common.date")}</TableHead>
                    {(canEdit || canDelete) && <TableHead>{t("common.actions")}</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customers.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <Link href={`/customers/${c.id}`} className="font-medium text-primary hover:underline">
                            {c.name}
                          </Link>
                          {c.segment && c.segment !== "REGULAR" && (
                            <Badge variant={c.segment === "VIP" ? "success" : "info"} className="text-[10px]">
                              {SEGMENT_LABELS[c.segment] ?? c.segment}
                            </Badge>
                          )}
                        </div>
                        {c.email && <p className="text-xs text-muted-foreground">{c.email}</p>}
                      </TableCell>
                      <TableCell dir="ltr" className="text-start">{c.phone}</TableCell>
                      <TableCell>{c.city ?? "—"}</TableCell>
                      <TableCell>{c._count.repairs}</TableCell>
                      <TableCell className="text-xs">{formatDate(c.createdAt)}</TableCell>
                      {(canEdit || canDelete) && (
                        <TableCell>
                          <div className="flex gap-1">
                            {canEdit && (
                              <Button size="icon-sm" variant="ghost" onClick={() => openEdit(c)}>
                                <Pencil className="size-4" />
                              </Button>
                            )}
                            {canDelete && (
                              <Button size="icon-sm" variant="ghost" onClick={() => setDeleteId(c.id)}>
                                <Trash2 className="size-4 text-destructive" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      )}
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
        </TabsContent>

        <TabsContent value="debts">
          <div className="mb-4 flex items-center justify-between rounded-xl border bg-amber-500/5 p-4">
            <span className="text-sm font-medium">{t("customers.totalReceivables")}</span>
            <span className="text-xl font-bold text-amber-600">{formatCurrency(totalReceivables)}</span>
          </div>
          {debtsLoading ? (
            <Skeleton className="h-48" />
          ) : debts.length === 0 ? (
            <EmptyState icon={<Wallet className="size-10" />} title={t("common.noResults")} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("common.name")}</TableHead>
                  <TableHead>{t("common.phone")}</TableHead>
                  <TableHead>{t("nav.repairs")}</TableHead>
                  <TableHead>{t("nav.sales")}</TableHead>
                  <TableHead>{t("repairs.balance")}</TableHead>
                  <TableHead>{t("common.actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {debts.map((d) => {
                  const cleanPhone = d.phone.replace(/[^\d+]/g, "").replace(/^\+/, "").replace(/^0/, "213");
                  const waMsg = encodeURIComponent(
                    `${d.name} — ${t("repairs.balance")}: ${formatCurrency(d.totalDue)}`
                  );
                  return (
                    <TableRow key={d.customerId}>
                      <TableCell>
                        <Link href={`/customers/${d.customerId}`} className="font-medium text-primary hover:underline">
                          {d.name}
                        </Link>
                      </TableCell>
                      <TableCell dir="ltr" className="text-start text-xs">{d.phone}</TableCell>
                      <TableCell className="text-xs">{formatCurrency(d.repairDue)} ({d.unpaidRepairs})</TableCell>
                      <TableCell className="text-xs">{formatCurrency(d.salesDue)} ({d.unpaidSales})</TableCell>
                      <TableCell>
                        <Badge variant="destructive">{formatCurrency(d.totalDue)}</Badge>
                      </TableCell>
                      <TableCell>
                        {cleanPhone && (
                          <a href={`https://wa.me/${cleanPhone}?text=${waMsg}`} target="_blank" rel="noreferrer">
                            <Button size="sm" variant="outline">
                              <MessageCircle className="size-3.5 text-emerald-600" />
                              WhatsApp
                            </Button>
                          </a>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogHeader>
          <DialogTitle>{editingId ? t("common.edit") : t("customers.new")}</DialogTitle>
          <DialogDescription>{t("customers.subtitle")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("common.name")} *</Label>
              <Input value={form.name} onChange={set("name")} required />
            </div>
            <div className="space-y-1">
              <Label>{t("common.phone")} *</Label>
              <Input value={form.phone} onChange={set("phone")} dir="ltr" required />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("common.email")}</Label>
              <Input type="email" value={form.email} onChange={set("email")} dir="ltr" />
            </div>
            <div className="space-y-1">
              <Label>{t("common.city")}</Label>
              <Input value={form.city} onChange={set("city")} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("common.address")}</Label>
              <Input value={form.address} onChange={set("address")} />
            </div>
            <div className="space-y-1">
              <Label>تصنيف العميل / Segment</Label>
              <Select value={form.segment} onChange={set("segment")}>
                {CUSTOMER_SEGMENTS.map((seg) => (
                  <option key={seg} value={seg}>{SEGMENT_LABELS[seg]}</option>
                ))}
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")}</Label>
            <Textarea value={form.notes} onChange={set("notes")} rows={2} />
          </div>
          <CustomFieldsInputs entityType="customer" values={customValues} onChange={setCustomValues} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{editingId ? t("common.save") : t("common.create")}</Button>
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
