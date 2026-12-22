"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { formatDate } from "@/lib/utils";

interface SupplierRow {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  notes?: string;
  createdAt: string;
  _count: { purchaseOrders: number };
}

const EMPTY = { name: "", phone: "", email: "", address: "", city: "", notes: "" };

export default function SuppliersPage() {
  const { t } = useTranslation();
  const canManage = usePermission("purchasing.manage");
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [form, setFormState] = useState(EMPTY);

  const { data, isLoading } = useQuery({
    queryKey: ["suppliers", search, page],
    queryFn: async () => {
      const params = new URLSearchParams({ search, page: String(page), limit: "20" });
      const res = await fetch(`/api/suppliers?${params}`);
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
  });

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setFormState((f) => ({ ...f, [k]: e.target.value }));

  function openCreate() {
    setEditingId(null);
    setFormState(EMPTY);
    setDialogOpen(true);
  }

  function openEdit(s: SupplierRow) {
    setEditingId(s.id);
    setFormState({
      name: s.name,
      phone: s.phone ?? "",
      email: s.email ?? "",
      address: s.address ?? "",
      city: s.city ?? "",
      notes: s.notes ?? "",
    });
    setDialogOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const url = editingId ? `/api/suppliers/${editingId}` : "/api/suppliers";
    const res = await fetch(url, {
      method: editingId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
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
    queryClient.invalidateQueries({ queryKey: ["suppliers"] });
  }

  async function handleDelete() {
    if (!deleteId) return;
    const res = await fetch(`/api/suppliers/${deleteId}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.deleted"));
    setDeleteId(null);
    queryClient.invalidateQueries({ queryKey: ["suppliers"] });
  }

  const suppliers: SupplierRow[] = data?.data ?? [];

  return (
    <div>
      <PageHeader
        title={t("suppliers.title")}
        description={t("suppliers.subtitle")}
        action={
          canManage ? (
            <Button onClick={openCreate}>
              <Plus className="size-4" />
              {t("suppliers.new")}
            </Button>
          ) : undefined
        }
      />

      <div className="relative mb-4">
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

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : suppliers.length === 0 ? (
        <EmptyState icon={<Building2 className="size-10" />} title={t("suppliers.noSuppliers")} />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("common.name")}</TableHead>
                <TableHead>{t("common.phone")}</TableHead>
                <TableHead>{t("common.city")}</TableHead>
                <TableHead>{t("nav.purchaseOrders")}</TableHead>
                <TableHead>{t("common.date")}</TableHead>
                {canManage && <TableHead>{t("common.actions")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {suppliers.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>
                    <p className="font-medium">{s.name}</p>
                    {s.email && <p className="text-xs text-muted-foreground">{s.email}</p>}
                  </TableCell>
                  <TableCell dir="ltr" className="text-start">{s.phone ?? "—"}</TableCell>
                  <TableCell>{s.city ?? "—"}</TableCell>
                  <TableCell>{s._count?.purchaseOrders ?? 0}</TableCell>
                  <TableCell className="text-xs">{formatDate(s.createdAt)}</TableCell>
                  {canManage && (
                    <TableCell>
                      <div className="flex gap-1">
                        <Button size="icon-sm" variant="ghost" onClick={() => openEdit(s)}>
                          <Pencil className="size-4" />
                        </Button>
                        <Button size="icon-sm" variant="ghost" onClick={() => setDeleteId(s.id)}>
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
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

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogHeader>
          <DialogTitle>{editingId ? t("common.edit") : t("suppliers.new")}</DialogTitle>
          <DialogDescription>{t("suppliers.subtitle")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("common.name")} *</Label>
              <Input value={form.name} onChange={set("name")} required />
            </div>
            <div className="space-y-1">
              <Label>{t("common.phone")}</Label>
              <Input value={form.phone} onChange={set("phone")} dir="ltr" />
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
          <div className="space-y-1">
            <Label>{t("common.address")}</Label>
            <Input value={form.address} onChange={set("address")} />
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")}</Label>
            <Textarea value={form.notes} onChange={set("notes")} rows={2} />
          </div>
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
