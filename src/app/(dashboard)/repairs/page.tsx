"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRightCircle,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  LayoutGrid,
  List,
  Package,
  Plus,
  Search,
  Stethoscope,
  Tag,
  Trash2,
  UserCheck,
  Wrench,
} from "lucide-react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { RepairIntakeWizard } from "@/components/repairs/intake-wizard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { PriorityBadge, RepairStatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { REPAIR_PRIORITIES, REPAIR_STATUSES, STATUS_TRANSITIONS, normalizeStatus, type RepairStatus } from "@/lib/constants";
import { formatCurrency, formatDate } from "@/lib/utils";

const KANBAN_COLUMNS: RepairStatus[] = [
  "RECEIVED",
  "DIAGNOSED",
  "WAITING_APPROVAL",
  "IN_REPAIR",
  "WAITING_PARTS",
  "TESTING",
  "READY",
];

interface RepairRow {
  id: string;
  ticketNumber: string;
  branch?: string;
  brand: string;
  model: string;
  deviceType: string;
  issue: string;
  status: string;
  priority: string;
  estimatedCost: number;
  finalCost: number;
  paidAmount: number;
  deposit: number;
  dueDate?: string | null;
  isWarrantyRepair?: boolean;
  createdAt: string;
  customer: { id: string; name: string; phone: string; secondaryPhone?: string | null };
  assignedTo: { id: string; name: string } | null;
}

interface ServicePreset {
  id: string;
  name: string;
  deviceType: string;
  defaultPrice: number;
  defaultWarrantyDays: number;
}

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
  const [branchFilter, setBranchFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [quickFilter, setQuickFilter] = useState<"" | "open" | "overdue">("");
  const [page, setPage] = useState(1);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [servicesOpen, setServicesOpen] = useState(false);
  const [newService, setNewService] = useState({ name: "", deviceType: "phone", defaultPrice: "0", defaultWarrantyDays: "30" });
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: [
      "repairs",
      search,
      status,
      priority,
      assignedFilter,
      branchFilter,
      fromDate,
      toDate,
      quickFilter,
      page,
      viewMode,
    ],
    queryFn: async () => {
      const params = new URLSearchParams({
        search,
        status: viewMode === "kanban" ? "" : status,
        priority,
        assignedToId: assignedFilter,
        branch: branchFilter,
        from: fromDate,
        to: toDate,
        open: quickFilter === "open" ? "1" : "0",
        overdue: quickFilter === "overdue" ? "1" : "0",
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
  const repairs: RepairRow[] = data?.data ?? [];
  const stats = data?.stats ?? { open: 0, overdue: 0, waitingApproval: 0, waitingParts: 0, ready: 0, byStatus: {} };
  const branches: string[] = data?.branches ?? ["Main"];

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

  async function handleQuickAdvance(r: RepairRow) {
    const next = STATUS_TRANSITIONS[normalizeStatus(r.status)]?.find((s) => s !== "CANCELLED" && s !== "UNREPAIRABLE");
    if (!next) return;
    const res = await fetch(`/api/repairs/${r.id}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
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

  function applyStatCard(kind: "open" | "overdue" | "WAITING_APPROVAL" | "WAITING_PARTS" | "READY") {
    setPage(1);
    setViewMode("table");
    if (kind === "open" || kind === "overdue") {
      setStatus("");
      setQuickFilter((prev) => (prev === kind ? "" : kind));
    } else {
      setQuickFilter("");
      setStatus((prev) => (prev === kind ? "" : kind));
    }
  }

  const nowMs = Date.now();

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("repairs.title")}
        description={t("repairs.subtitle")}
        action={
          <div className="flex flex-wrap items-center gap-2">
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
              <Button onClick={() => setWizardOpen(true)}>
                <Plus className="size-4" />
                {t("wizard.receiveNewPhone")}
              </Button>
            )}
          </div>
        }
      />

      {/* Interactive KPI Summary Cards */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => applyStatCard("open")}
          className={`flex items-center justify-between rounded-xl border p-3.5 text-start transition-colors cursor-pointer ${
            quickFilter === "open" ? "border-primary bg-primary/10" : "bg-card hover:bg-accent/50"
          }`}
        >
          <div>
            <p className="text-xs text-muted-foreground">{t("repairs.kpiOpen")}</p>
            <p className="mt-1 text-2xl font-bold">{stats.open}</p>
          </div>
          <Wrench className="size-5 text-primary" />
        </button>

        <button
          type="button"
          onClick={() => applyStatCard("overdue")}
          className={`flex items-center justify-between rounded-xl border p-3.5 text-start transition-colors cursor-pointer ${
            quickFilter === "overdue" ? "border-destructive bg-destructive/10" : "bg-card hover:bg-accent/50"
          }`}
        >
          <div>
            <p className="text-xs text-muted-foreground">{t("dashboard.overdueRepairs")}</p>
            <p className="mt-1 text-2xl font-bold text-destructive">{stats.overdue}</p>
          </div>
          <AlertTriangle className="size-5 text-destructive" />
        </button>

        <button
          type="button"
          onClick={() => applyStatCard("WAITING_APPROVAL")}
          className={`flex items-center justify-between rounded-xl border p-3.5 text-start transition-colors cursor-pointer ${
            status === "WAITING_APPROVAL" ? "border-amber-500 bg-amber-500/10" : "bg-card hover:bg-accent/50"
          }`}
        >
          <div>
            <p className="text-xs text-muted-foreground">{t("status.WAITING_APPROVAL")}</p>
            <p className="mt-1 text-2xl font-bold text-amber-600">{stats.waitingApproval}</p>
          </div>
          <Clock className="size-5 text-amber-500" />
        </button>

        <button
          type="button"
          onClick={() => applyStatCard("WAITING_PARTS")}
          className={`flex items-center justify-between rounded-xl border p-3.5 text-start transition-colors cursor-pointer ${
            status === "WAITING_PARTS" ? "border-purple-500 bg-purple-500/10" : "bg-card hover:bg-accent/50"
          }`}
        >
          <div>
            <p className="text-xs text-muted-foreground">{t("status.WAITING_PARTS")}</p>
            <p className="mt-1 text-2xl font-bold">{stats.waitingParts}</p>
          </div>
          <Package className="size-5 text-muted-foreground" />
        </button>

        <button
          type="button"
          onClick={() => applyStatCard("READY")}
          className={`flex items-center justify-between rounded-xl border p-3.5 text-start transition-colors cursor-pointer col-span-2 lg:col-span-1 ${
            status === "READY" ? "border-emerald-500 bg-emerald-500/10" : "bg-card hover:bg-accent/50"
          }`}
        >
          <div>
            <p className="text-xs text-muted-foreground">{t("status.READY")}</p>
            <p className="mt-1 text-2xl font-bold text-emerald-600">{stats.ready}</p>
          </div>
          <CheckCircle2 className="size-5 text-emerald-600" />
        </button>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative sm:col-span-2">
          <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t("repairs.searchPlaceholder")}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="ps-9"
          />
        </div>
        {viewMode === "table" && (
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setQuickFilter("");
              setPage(1);
            }}
          >
            <option value="">{t("common.all")}</option>
            {REPAIR_STATUSES.map((s) => (
              <option key={s} value={s}>{t(`status.${s}`)}</option>
            ))}
          </Select>
        )}
        <Select value={assignedFilter} onChange={(e) => { setAssignedFilter(e.target.value); setPage(1); }}>
          <option value="">{t("repairs.allTechnicians")}</option>
          {(staffData?.users ?? []).map((u: { id: string; name: string }) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </Select>
        <Select value={branchFilter} onChange={(e) => { setBranchFilter(e.target.value); setPage(1); }}>
          <option value="">{t("repairs.allBranches")}</option>
          {branches.map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </Select>
        <div className="flex gap-1.5">
          <Select value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1); }} className="flex-1">
            <option value="">{t("common.priority")}</option>
            {REPAIR_PRIORITIES.map((p) => (
              <option key={p} value={p}>{t(`priority.${p}`)}</option>
            ))}
          </Select>
          {currentUserId && (
            <Button
              type="button"
              variant={assignedFilter === currentUserId ? "default" : "outline"}
              size="icon"
              title={t("repairs.myRepairs")}
              onClick={() => {
                setAssignedFilter((prev) => (prev === currentUserId ? "" : currentUserId));
                setPage(1);
              }}
            >
              <UserCheck className="size-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Date range secondary filter */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Input
          type="date"
          value={fromDate}
          onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
          className="h-8 w-36 text-xs"
        />
        <span className="text-muted-foreground">→</span>
        <Input
          type="date"
          value={toDate}
          onChange={(e) => { setToDate(e.target.value); setPage(1); }}
          className="h-8 w-36 text-xs"
        />
        {(status || priority || assignedFilter || branchFilter || fromDate || toDate || quickFilter || search) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch("");
              setStatus("");
              setPriority("");
              setAssignedFilter("");
              setBranchFilter("");
              setFromDate("");
              setToDate("");
              setQuickFilter("");
              setPage(1);
            }}
          >
            {t("common.reset")}
          </Button>
        )}
      </div>

      {/* Main List / Kanban */}
      {isLoading ? (
        <Skeleton className="h-64" />
      ) : repairs.length === 0 ? (
        <EmptyState icon={<FileText className="size-10" />} title={t("repairs.noRepairs")} />
      ) : viewMode === "kanban" ? (
        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-4">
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
                    const nextStatus = STATUS_TRANSITIONS[normalizeStatus(r.status)]?.find(
                      (s) => s !== "CANCELLED" && s !== "UNREPAIRABLE"
                    );
                    return (
                      <div key={r.id} className="rounded-lg border bg-card p-3 shadow-xs space-y-1.5">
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
                <TableHead>{t("repairs.assigned")}</TableHead>
                <TableHead>{t("common.total")}</TableHead>
                <TableHead>{t("repairs.dueDate")}</TableHead>
                <TableHead>{t("common.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {repairs.map((r) => {
                const cost = r.finalCost || r.estimatedCost || 0;
                const isOverdue =
                  r.dueDate &&
                  new Date(r.dueDate).getTime() < nowMs &&
                  !["DELIVERED", "CANCELLED", "UNREPAIRABLE"].includes(r.status);
                return (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link href={`/repairs/${r.id}`} className="font-mono text-xs font-bold text-primary hover:underline" dir="ltr">
                        {r.ticketNumber}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        <PriorityBadge priority={r.priority} />
                        {r.isWarrantyRepair && <Badge variant="success">{t("repairs.warrantyBadge")}</Badge>}
                      </div>
                    </TableCell>
                    <TableCell>
                      <p className="font-medium text-xs">{r.customer.name}</p>
                      <p className="text-[11px] text-muted-foreground" dir="ltr">{r.customer.phone}</p>
                    </TableCell>
                    <TableCell>
                      <p className="text-xs font-medium">{r.brand} {r.model}</p>
                      <p className="max-w-[200px] truncate text-[11px] text-muted-foreground">{r.issue}</p>
                    </TableCell>
                    <TableCell>
                      <RepairStatusBadge status={r.status} />
                    </TableCell>
                    <TableCell className="text-xs">
                      <p>{r.assignedTo?.name ?? t("repairs.unassigned")}</p>
                      {r.branch && <p className="text-[10px] text-muted-foreground">{r.branch}</p>}
                    </TableCell>
                    <TableCell className="text-xs font-semibold">{formatCurrency(cost)}</TableCell>
                    <TableCell className="text-xs">
                      {r.dueDate ? (
                        <span className={isOverdue ? "font-bold text-destructive" : ""}>
                          {formatDate(r.dueDate)}
                        </span>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Link href={`/repairs/${r.id}`} title={t("common.view")}>
                          <Button size="icon-sm" variant="ghost">
                            <Eye className="size-4 text-primary" />
                          </Button>
                        </Link>
                        <Link href={`/repairs/${r.id}?tab=diagnosis`} title={t("repairTab.diagnosis")}>
                          <Button size="icon-sm" variant="ghost">
                            <Stethoscope className="size-4" />
                          </Button>
                        </Link>
                        {canDelete && (
                          <Button size="icon-sm" variant="ghost" onClick={() => setDeleteId(r.id)}>
                            <Trash2 className="size-4 text-destructive" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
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

      {/* 6-Step Interactive Phone Intake Wizard */}
      <RepairIntakeWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        customers={customersData?.data ?? []}
        staff={staffData?.users ?? []}
        services={services}
        branches={branches}
      />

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
