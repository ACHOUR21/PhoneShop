"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightCircle, FileText, LayoutGrid, List, Plus, Search, Tag, Trash2, UserCheck, UserPlus } from "lucide-react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { PriorityBadge, RepairStatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { DEVICE_TYPES, REPAIR_PRIORITIES, REPAIR_STATUSES, STATUS_TRANSITIONS, normalizeStatus, type RepairStatus } from "@/lib/constants";
import { formatCurrency, formatDate } from "@/lib/utils";

const KANBAN_COLUMNS: RepairStatus[] = ["RECEIVED", "DIAGNOSED", "IN_REPAIR", "WAITING_PARTS", "READY"];

const INTAKE_CHECKS = [
  "screenCracked",
  "backCracked",
  "waterDamage",
  "noPower",
  "touchIssue",
  "chargingIssue",
  "cameraOk",
  "biometricsOk",
  "simTrayMissing",
] as const;

interface RepairRow {
  id: string;
  ticketNumber: string;
  brand: string;
  model: string;
  deviceType: string;
  issue: string;
  status: string;
  priority: string;
  createdAt: string;
  customer: { name: string; phone: string };
  assignedTo: { name: string } | null;
}

interface ServicePreset {
  id: string;
  name: string;
  deviceType: string;
  defaultPrice: number;
  defaultWarrantyDays: number;
}

const EMPTY_FORM = {
  customerId: "",
  deviceType: "phone",
  brand: "",
  model: "",
  serial: "",
  passcode: "",
  accessories: "",
  conditionNotes: "",
  issue: "",
  priority: "MEDIUM",
  assignedToId: "",
  estimatedCost: "0",
  deposit: "0",
  warrantyDays: "30",
  dueDate: "",
};

export default function RepairsPage() {
  const { t } = useTranslation();
  const { data: session } = useSession();
  const currentUserId = (session?.user as { id?: string } | undefined)?.id ?? "";
  const canCreate = usePermission("repairs.create");
  const canEdit = usePermission("repairs.edit");
  const canStatus = usePermission("repairs.status");
  const canDelete = usePermission("repairs.delete");
  const queryClient = useQueryClient();

  const [viewMode, setViewMode] = useState<"table" | "kanban">("table");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [assignedFilter, setAssignedFilter] = useState("");
  const [page, setPage] = useState(1);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [servicesOpen, setServicesOpen] = useState(false);
  const [newService, setNewService] = useState({ name: "", deviceType: "phone", defaultPrice: "0", defaultWarrantyDays: "30" });
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [selectedChecks, setSelectedChecks] = useState<string[]>([]);

  // Quick-add customer inside New Repair modal
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [quickCust, setQuickCust] = useState({ name: "", phone: "" });

  const { data, isLoading } = useQuery({
    queryKey: ["repairs", search, status, priority, assignedFilter, page, viewMode],
    queryFn: async () => {
      const params = new URLSearchParams({
        search,
        status: viewMode === "kanban" ? "" : status,
        priority,
        assignedToId: assignedFilter,
        page: viewMode === "kanban" ? "1" : String(page),
        limit: viewMode === "kanban" ? "100" : "20",
      });
      const res = await fetch(`/api/repairs?${params}`);
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
  });

  const { data: customersData } = useQuery({
    queryKey: ["customers-list"],
    queryFn: async () => (await fetch("/api/customers?limit=200")).json(),
  });

  const { data: staffData } = useQuery({
    queryKey: ["staff-list"],
    queryFn: async () => (await fetch("/api/users?basic=1")).json(),
  });

  const { data: servicesData } = useQuery({
    queryKey: ["repair-services"],
    queryFn: async () => (await fetch("/api/services")).json(),
  });
  const services: ServicePreset[] = servicesData?.data ?? [];

  async function handleAddService(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/services", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newService.name,
        deviceType: newService.deviceType,
        defaultPrice: Number(newService.defaultPrice) || 0,
        defaultWarrantyDays: Number(newService.defaultWarrantyDays) || 0,
      }),
    });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.saved"));
    setNewService({ name: "", deviceType: "phone", defaultPrice: "0", defaultWarrantyDays: "30" });
    queryClient.invalidateQueries({ queryKey: ["repair-services"] });
  }

  async function handleDeleteService(id: string) {
    const res = await fetch(`/api/services?id=${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success(t("common.deleted"));
      queryClient.invalidateQueries({ queryKey: ["repair-services"] });
    }
  }

  const set = (k: keyof typeof form) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function handleQuickCustomer() {
    if (!quickCust.name.trim() || !quickCust.phone.trim()) return;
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
    setForm((f) => ({ ...f, customerId: d.customer.id }));
    setQuickCust({ name: "", phone: "" });
    setQuickCustOpen(false);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const checkSummary =
      selectedChecks.length > 0
        ? `[${selectedChecks.map((k) => t(`intake.${k}`)).join(" · ")}]`
        : "";
    const combinedCondition = [checkSummary, form.conditionNotes.trim()].filter(Boolean).join(" ");
    const res = await fetch("/api/repairs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        conditionNotes: combinedCondition,
        estimatedCost: Number(form.estimatedCost) || 0,
        deposit: Number(form.deposit) || 0,
        warrantyDays: Number(form.warrantyDays) || 0,
        assignedToId: form.assignedToId || null,
        dueDate: form.dueDate || null,
      }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setDialogOpen(false);
    setForm(EMPTY_FORM);
    setSelectedChecks([]);
    queryClient.invalidateQueries({ queryKey: ["repairs"] });
  }

  async function handleQuickAdvance(r: RepairRow) {
    const next = STATUS_TRANSITIONS[normalizeStatus(r.status)]?.find((s) => s !== "CANCELLED");
    if (!next) return;
    const res = await fetch(`/api/repairs/${r.id}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(`${r.ticketNumber} → ${t(`status.${next}`)}`);
    queryClient.invalidateQueries({ queryKey: ["repairs"] });
  }

  async function handleDelete() {
    if (!deleteId) return;
    const res = await fetch(`/api/repairs/${deleteId}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.deleted"));
    setDeleteId(null);
    queryClient.invalidateQueries({ queryKey: ["repairs"] });
  }

  const repairs: RepairRow[] = data?.data ?? [];

  return (
    <div>
      <PageHeader
        title={t("repairs.title")}
        description={t("repairs.subtitle")}
        action={
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border p-0.5">
              <Button
                size="sm"
                variant={viewMode === "table" ? "default" : "ghost"}
                onClick={() => setViewMode("table")}
                title={t("repairs.viewTable")}
              >
                <List className="size-4" />
              </Button>
              <Button
                size="sm"
                variant={viewMode === "kanban" ? "default" : "ghost"}
                onClick={() => setViewMode("kanban")}
                title={t("repairs.viewKanban")}
              >
                <LayoutGrid className="size-4" />
              </Button>
            </div>
            {canEdit && (
              <Button variant="outline" size="sm" onClick={() => setServicesOpen(true)}>
                <Tag className="size-4" />
                {t("services.title")}
              </Button>
            )}
            {canCreate && (
              <Button onClick={() => setDialogOpen(true)}>
                <Plus className="size-4" />
                {t("repairs.new")}
              </Button>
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
        {viewMode === "table" && (
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="sm:w-44">
            <option value="">{t("common.all")}</option>
            {REPAIR_STATUSES.map((s) => (
              <option key={s} value={s}>{t(`status.${s}`)}</option>
            ))}
          </Select>
        )}
        <Select value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1); }} className="sm:w-36">
          <option value="">{t("common.priority")}</option>
          {REPAIR_PRIORITIES.map((p) => (
            <option key={p} value={p}>{t(`priority.${p}`)}</option>
          ))}
        </Select>
        <Select
          value={assignedFilter}
          onChange={(e) => { setAssignedFilter(e.target.value); setPage(1); }}
          className="sm:w-44"
        >
          <option value="">{t("repairs.allTechnicians")}</option>
          {(staffData?.users ?? []).map((u: { id: string; name: string }) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </Select>
        {currentUserId && (
          <Button
            type="button"
            variant={assignedFilter === currentUserId ? "default" : "outline"}
            size="sm"
            className="shrink-0"
            onClick={() => {
              setAssignedFilter((prev) => (prev === currentUserId ? "" : currentUserId));
              setPage(1);
            }}
          >
            <UserCheck className="size-4" />
            {t("repairs.myRepairs")}
          </Button>
        )}
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : repairs.length === 0 ? (
        <EmptyState icon={<FileText className="size-10" />} title={t("repairs.noRepairs")} />
      ) : viewMode === "kanban" ? (
        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
          {KANBAN_COLUMNS.map((col) => {
            const colItems = repairs.filter((r) => normalizeStatus(r.status) === col);
            return (
              <div key={col} className="flex flex-col rounded-xl border bg-muted/30 p-3">
                <div className="mb-3 flex items-center justify-between">
                  <RepairStatusBadge status={col} />
                  <span className="text-xs font-bold text-muted-foreground">{colItems.length}</span>
                </div>
                <div className="space-y-2.5">
                  {colItems.map((r) => {
                    const nextStatus = STATUS_TRANSITIONS[normalizeStatus(r.status)]?.find((s) => s !== "CANCELLED");
                    return (
                      <div key={r.id} className="rounded-lg border bg-card p-3 shadow-xs space-y-2">
                        <div className="flex items-center justify-between gap-1">
                          <Link href={`/repairs/${r.id}`} className="font-mono text-xs font-bold text-primary hover:underline" dir="ltr">
                            {r.ticketNumber}
                          </Link>
                          <PriorityBadge priority={r.priority} />
                        </div>
                        <p className="text-xs font-semibold truncate">{r.brand} {r.model}</p>
                        <p className="text-xs text-muted-foreground truncate">{r.customer.name}</p>
                        <p className="line-clamp-2 text-[11px] text-muted-foreground">{r.issue}</p>
                        {canStatus && nextStatus && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="w-full h-7 text-xs"
                            onClick={() => handleQuickAdvance(r)}
                          >
                            <ArrowRightCircle className="size-3.5" />
                            {t(`status.${nextStatus}`)}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                  {colItems.length === 0 && (
                    <p className="py-6 text-center text-xs text-muted-foreground">—</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("repairs.ticket")}</TableHead>
                <TableHead>{t("repairs.customer")}</TableHead>
                <TableHead>{t("repairs.device")}</TableHead>
                <TableHead>{t("common.status")}</TableHead>
                <TableHead>{t("common.priority")}</TableHead>
                <TableHead>{t("repairs.assigned")}</TableHead>
                <TableHead>{t("common.date")}</TableHead>
                {canDelete && <TableHead>{t("common.actions")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {repairs.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link href={`/repairs/${r.id}`} className="font-mono text-xs font-semibold text-primary hover:underline">
                      {r.ticketNumber}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <div className="leading-tight">
                      <p className="font-medium text-xs">{r.customer.name}</p>
                      <p className="text-xs text-muted-foreground" dir="ltr">{r.customer.phone}</p>
                    </div>
                  </TableCell>
                  <TableCell className="text-xs">
                    {t(`device.${r.deviceType}`)} — {r.brand} {r.model}
                  </TableCell>
                  <TableCell>
                    <RepairStatusBadge status={r.status} />
                  </TableCell>
                  <TableCell>
                    <PriorityBadge priority={r.priority} />
                  </TableCell>
                  <TableCell className="text-xs">{r.assignedTo?.name ?? t("repairs.unassigned")}</TableCell>
                  <TableCell className="text-xs">{formatDate(r.createdAt)}</TableCell>
                  {canDelete && (
                    <TableCell>
                      <Button size="icon-sm" variant="ghost" onClick={() => setDeleteId(r.id)}>
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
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

      {/* Create dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("repairs.new")}</DialogTitle>
          <DialogDescription>{t("repairs.subtitle")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2">
            <div className="flex items-center justify-between">
              <Label>{t("repairs.customer")} *</Label>
              <button
                type="button"
                onClick={() => setQuickCustOpen((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                <UserPlus className="size-3.5" />
                {t("customers.new")}
              </button>
            </div>
            {quickCustOpen && (
              <div className="mb-2 grid grid-cols-12 gap-2 rounded-lg border bg-muted/40 p-2">
                <Input
                  className="col-span-5"
                  placeholder={t("common.name")}
                  value={quickCust.name}
                  onChange={(e) => setQuickCust((c) => ({ ...c, name: e.target.value }))}
                />
                <Input
                  className="col-span-5"
                  placeholder={t("common.phone")}
                  dir="ltr"
                  value={quickCust.phone}
                  onChange={(e) => setQuickCust((c) => ({ ...c, phone: e.target.value }))}
                />
                <Button type="button" size="sm" className="col-span-2" onClick={handleQuickCustomer}>
                  {t("common.add")}
                </Button>
              </div>
            )}
            <Select value={form.customerId} onChange={set("customerId")} required>
              <option value="">{t("repairs.selectCustomer")}</option>
              {(customersData?.data ?? []).map((c: { id: string; name: string; phone: string }) => (
                <option key={c.id} value={c.id}>{c.name} — {c.phone}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.device")}</Label>
            <Select value={form.deviceType} onChange={set("deviceType")}>
              {DEVICE_TYPES.map((d) => (
                <option key={d} value={d}>{t(`device.${d}`)}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("common.priority")}</Label>
            <Select value={form.priority} onChange={set("priority")}>
              {REPAIR_PRIORITIES.map((p) => (
                <option key={p} value={p}>{t(`priority.${p}`)}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.brand")}</Label>
            <Input value={form.brand} onChange={set("brand")} placeholder="Samsung" />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.model")}</Label>
            <Input value={form.model} onChange={set("model")} placeholder="Galaxy A55" />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.serial")}</Label>
            <Input value={form.serial} onChange={set("serial")} dir="ltr" />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.passcode")}</Label>
            <Input value={form.passcode} onChange={set("passcode")} dir="ltr" placeholder="PIN / Pattern" />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.accessories")}</Label>
            <Input value={form.accessories} onChange={set("accessories")} placeholder="SIM, SD, Case..." />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.warrantyDays")}</Label>
            <Input type="number" min="0" value={form.warrantyDays} onChange={set("warrantyDays")} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>{t("repairs.intakeChecklist")}</Label>
            <div className="flex flex-wrap gap-1.5">
              {INTAKE_CHECKS.map((key) => {
                const active = selectedChecks.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() =>
                      setSelectedChecks((prev) =>
                        prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]
                      )
                    }
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-muted/40 text-muted-foreground hover:bg-accent"
                    }`}
                  >
                    {t(`intake.${key}`)}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>{t("repairs.conditionNotes")}</Label>
            <Input value={form.conditionNotes} onChange={set("conditionNotes")} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>{t("services.preset")}</Label>
            <Select
              value=""
              onChange={(e) => {
                const svc = services.find((s) => s.id === e.target.value);
                if (!svc) return;
                setForm((f) => ({
                  ...f,
                  deviceType: svc.deviceType,
                  issue: f.issue ? `${f.issue} / ${svc.name}` : svc.name,
                  estimatedCost: String(svc.defaultPrice),
                  warrantyDays: String(svc.defaultWarrantyDays),
                }));
              }}
            >
              <option value="">— {t("services.pickPreset")} —</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({formatCurrency(s.defaultPrice)})
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>{t("repairs.issue")} *</Label>
            <Textarea value={form.issue} onChange={set("issue")} required rows={2} />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.estimatedCost")}</Label>
            <Input type="number" min="0" value={form.estimatedCost} onChange={set("estimatedCost")} />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.deposit")}</Label>
            <Input type="number" min="0" value={form.deposit} onChange={set("deposit")} />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.assigned")}</Label>
            <Select value={form.assignedToId} onChange={set("assignedToId")}>
              <option value="">{t("repairs.unassigned")}</option>
              {(staffData?.users ?? []).map((u: { id: string; name: string; role: string }) => (
                <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.dueDate")}</Label>
            <Input type="date" value={form.dueDate} onChange={set("dueDate")} />
          </div>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.create")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Service Catalog dialog */}
      <Dialog open={servicesOpen} onOpenChange={setServicesOpen} className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("services.title")}</DialogTitle>
          <DialogDescription>{t("services.subtitle")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleAddService} className="grid grid-cols-12 gap-2">
          <Input
            className="col-span-5"
            placeholder={t("common.name")}
            value={newService.name}
            onChange={(e) => setNewService((s) => ({ ...s, name: e.target.value }))}
            required
          />
          <Input
            className="col-span-3"
            type="number"
            min="0"
            placeholder={t("sales.unitPrice")}
            value={newService.defaultPrice}
            onChange={(e) => setNewService((s) => ({ ...s, defaultPrice: e.target.value }))}
          />
          <Input
            className="col-span-2"
            type="number"
            min="0"
            placeholder={t("common.days")}
            value={newService.defaultWarrantyDays}
            onChange={(e) => setNewService((s) => ({ ...s, defaultWarrantyDays: e.target.value }))}
          />
          <Button type="submit" size="sm" className="col-span-2">
            <Plus className="size-4" />
          </Button>
        </form>
        <div className="mt-3 max-h-64 space-y-2 overflow-y-auto text-sm">
          {services.map((s) => (
            <div key={s.id} className="flex items-center justify-between rounded-lg border p-2.5">
              <div>
                <p className="font-medium">{s.name}</p>
                <p className="text-xs text-muted-foreground">
                  {formatCurrency(s.defaultPrice)} · {s.defaultWarrantyDays} {t("common.days")}
                </p>
              </div>
              <Button size="icon-sm" variant="ghost" onClick={() => handleDeleteService(s.id)}>
                <Trash2 className="size-3.5 text-destructive" />
              </Button>
            </div>
          ))}
          {services.length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">{t("common.noResults")}</p>}
        </div>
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
