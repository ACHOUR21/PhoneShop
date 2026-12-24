"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Camera,
  ClipboardCheck,
  CreditCard,
  FileCheck2,
  FileText,
  History,
  LayoutDashboard,
  MessageCircle,
  Package,
  Pencil,
  Printer,
  ShieldCheck,
  Smartphone,
  Stethoscope,
  Tag,
  Trash2,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import type { RepairDetailRecord, RepairTabBaseProps } from "@/components/repairs/repair-types";
import { DiagnosisTab, QuoteTab } from "@/components/repairs/tab-diagnosis-quote";
import { DeliveryWarrantyTab, PaymentsTab } from "@/components/repairs/tab-payments-warranty";
import { PartsStockTab, QualityControlTab, WorkTasksTab } from "@/components/repairs/tab-work-parts-qc";
import { Badge } from "@/components/ui/badge";
import { BarcodeSvg } from "@/components/ui/barcode-svg";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/misc";
import { PriorityBadge, RepairStatusBadge } from "@/components/ui/status-badge";
import { useAnyPermission, usePermission, useRole } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { REPAIR_PRIORITIES, STATUS_TRANSITIONS, normalizeStatus, type RepairStatus } from "@/lib/constants";
import type { RepairPricingBreakdown } from "@/lib/repair-pricing";
import { buildWhatsAppUrl, formatCurrency, formatDate, formatDateTime } from "@/lib/utils";

type TabId =
  | "summary"
  | "device"
  | "diagnosis"
  | "quote"
  | "tasks"
  | "parts"
  | "quality"
  | "payments"
  | "warranty"
  | "activity";

const VALID_TABS: TabId[] = [
  "summary",
  "device",
  "diagnosis",
  "quote",
  "tasks",
  "parts",
  "quality",
  "payments",
  "warranty",
  "activity",
];

function parseCondition(raw?: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function RepairDetailWorkspace() {
  const { t, dir } = useTranslation();
  const params = useParams();
  const searchParams = useSearchParams();
  const id = params.id as string;
  const queryClient = useQueryClient();

  const role = useRole();
  const isManagerOrAdmin = role === "ADMIN" || role === "MANAGER";
  const canCreate = usePermission("repairs.create");
  const canEdit = usePermission("repairs.edit");
  const canStatus = usePermission("repairs.status");
  const canPay = useAnyPermission(["repairs.edit", "sales.create"]);

  const tabParam = searchParams.get("tab") as TabId | null;
  const urlTab: TabId = tabParam && VALID_TABS.includes(tabParam) ? tabParam : "summary";
  const [selectedTab, setSelectedTab] = useState<TabId | null>(null);
  const activeTab: TabId = selectedTab ?? urlTab;
  const setActiveTab = (tab: TabId) => setSelectedTab(tab);

  const [statusOpen, setStatusOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);

  const [newStatus, setNewStatus] = useState("");
  const [statusNote, setStatusNote] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [submittingStatus, setSubmittingStatus] = useState(false);

  const [editForm, setEditForm] = useState({
    branch: "Main",
    color: "",
    batteryLevel: "",
    priority: "MEDIUM",
    assignedToId: "",
    dueDate: "",
    laborCost: "0",
    extraServicesCost: "0",
    discount: "0",
    tax: "0",
    warrantyDays: "30",
    requiresApproval: true,
    unlockConsent: false,
    unlockConsentNote: "",
    accessories: "",
    conditionNotes: "",
    notes: "",
  });

  const [photoStage, setPhotoStage] = useState<"INTAKE" | "DIAGNOSIS" | "WORK" | "AFTER">("INTAKE");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["repair", id],
    queryFn: async () => {
      const res = await fetch(`/api/repairs/${id}`);
      if (!res.ok) throw new Error("not found");
      return res.json();
    },
  });

  const { data: staffData } = useQuery({
    queryKey: ["staff-list"],
    queryFn: async () => (await fetch("/api/users?basic=1")).json(),
  });

  const refreshRepair = () => {
    queryClient.invalidateQueries({ queryKey: ["repair", id] });
    queryClient.invalidateQueries({ queryKey: ["repairs"] });
  };

  async function compressImage(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("read failed"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("decode failed"));
        img.onload = () => {
          const maxDim = 900;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext("2d");
          if (!ctx) return reject(new Error("canvas failed"));
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.78));
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const dataUrl = await compressImage(file);
      const res = await fetch(`/api/repairs/${id}/photos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: photoStage, caption: file.name, dataUrl }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Upload failed" });
        return;
      }
      toast.success(t("common.saved"));
      refreshRepair();
    } catch {
      toast.error(t("common.error"));
    } finally {
      setUploadingPhoto(false);
      e.target.value = "";
    }
  }

  async function handleDeletePhoto(photoId: string) {
    const res = await fetch(`/api/repairs/${id}/photos?photoId=${photoId}`, { method: "DELETE" });
    if (res.ok) {
      toast.success(t("common.deleted"));
      refreshRepair();
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  const repair: RepairDetailRecord | undefined = data?.repair;
  if (!repair) {
    return (
      <div className="py-12 text-center">
        <p className="text-muted-foreground">{t("common.noData")}</p>
        <Link href="/repairs" className="mt-4 inline-block text-primary underline">
          {t("common.back")}
        </Link>
      </div>
    );
  }

  const pricing: RepairPricingBreakdown = data.pricing ?? {
    partsCost: 0,
    partsBillable: 0,
    plannedPartsTotal: 0,
    laborCost: repair.laborCost ?? 0,
    extraServicesCost: repair.extraServicesCost ?? 0,
    discount: repair.discount ?? 0,
    tax: repair.tax ?? 0,
    subtotal: repair.finalCost || repair.estimatedCost || 0,
    customerTotal: repair.finalCost || repair.estimatedCost || 0,
    paidAmount: repair.paidAmount || repair.deposit || 0,
    remainingBalance: Math.max(0, (repair.finalCost || repair.estimatedCost || 0) - (repair.paidAmount || repair.deposit || 0)),
    paymentStatus: "UNPAID",
    estimatedProfit: 0,
  };
  const customerHistory: { id: string; ticketNumber: string; brand: string; model: string; status: string; createdAt: string }[] =
    data.customerHistory ?? [];
  const qrCode: string | null = data.qrCode ?? null;
  const trackingUrl: string = data.trackingUrl ?? "";
  const shop: Record<string, string> = data.shop ?? {};
  const staff: { id: string; name: string; role: string }[] = staffData?.users ?? [];

  const currentStatus = normalizeStatus(repair.status);
  const allowedNext: RepairStatus[] = STATUS_TRANSITIONS[currentStatus] ?? [];
  const conditionMap = parseCondition(repair.deviceCondition);

  const tabBaseProps: RepairTabBaseProps = {
    repair,
    pricing,
    shop,
    canEdit,
    canCreate,
    canPay,
    isManagerOrAdmin,
    onRefresh: refreshRepair,
  };

  function openEditDialog() {
    if (!repair) return;
    setEditForm({
      branch: repair.branch ?? "Main",
      color: repair.color ?? "",
      batteryLevel: repair.batteryLevel !== null && repair.batteryLevel !== undefined ? String(repair.batteryLevel) : "",
      priority: repair.priority ?? "MEDIUM",
      assignedToId: repair.assignedToId ?? "",
      dueDate: repair.dueDate ? new Date(repair.dueDate).toISOString().slice(0, 16) : "",
      laborCost: String(repair.laborCost ?? 0),
      extraServicesCost: String(repair.extraServicesCost ?? 0),
      discount: String(repair.discount ?? 0),
      tax: String(repair.tax ?? 0),
      warrantyDays: String(repair.warrantyDays ?? 30),
      requiresApproval: repair.requiresApproval !== false,
      unlockConsent: Boolean(repair.unlockConsent),
      unlockConsentNote: repair.unlockConsentNote ?? "",
      accessories: repair.accessories ?? "",
      conditionNotes: repair.conditionNotes ?? "",
      notes: repair.notes ?? "",
    });
    setEditOpen(true);
  }

  async function handleEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/repairs/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        branch: editForm.branch,
        color: editForm.color || null,
        batteryLevel: editForm.batteryLevel === "" ? null : Number(editForm.batteryLevel),
        priority: editForm.priority,
        assignedToId: editForm.assignedToId || null,
        dueDate: editForm.dueDate || null,
        laborCost: Number(editForm.laborCost) || 0,
        extraServicesCost: Number(editForm.extraServicesCost) || 0,
        discount: Number(editForm.discount) || 0,
        tax: Number(editForm.tax) || 0,
        warrantyDays: Number(editForm.warrantyDays) || 0,
        requiresApproval: editForm.requiresApproval,
        unlockConsent: editForm.unlockConsent,
        unlockConsentNote: editForm.unlockConsent ? editForm.unlockConsentNote : "",
        accessories: editForm.accessories,
        conditionNotes: editForm.conditionNotes,
        notes: editForm.notes,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setEditOpen(false);
    refreshRepair();
  }

  async function handleStatusSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!newStatus) return;
    setSubmittingStatus(true);
    try {
      const res = await fetch(`/api/repairs/${id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: newStatus,
          note: statusNote,
          overrideReason: overrideReason.trim() || undefined,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("common.saved"));
      setStatusOpen(false);
      setStatusNote("");
      setOverrideReason("");
      refreshRepair();
    } finally {
      setSubmittingStatus(false);
    }
  }

  const tabs: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }[] = [
    { id: "summary", label: t("repairTab.summary"), icon: LayoutDashboard },
    { id: "device", label: t("repairTab.device"), icon: Smartphone, count: repair.photos.length || undefined },
    { id: "diagnosis", label: t("repairTab.diagnosis"), icon: Stethoscope, count: repair.diagnoses.length || undefined },
    { id: "quote", label: t("repairTab.quote"), icon: FileCheck2, count: repair.quotes.length || undefined },
    { id: "tasks", label: t("repairTab.tasks"), icon: Wrench, count: repair.tasks.length || undefined },
    { id: "parts", label: t("repairTab.parts"), icon: Package, count: repair.parts.length || undefined },
    { id: "quality", label: t("repairTab.quality"), icon: ClipboardCheck, count: repair.qualityChecks.length || undefined },
    { id: "payments", label: t("repairTab.payments"), icon: CreditCard, count: repair.payments.length || undefined },
    { id: "warranty", label: t("repairTab.warranty"), icon: ShieldCheck, count: repair.warranties.length || undefined },
    { id: "activity", label: t("repairTab.activity"), icon: Activity, count: repair.history.length || undefined },
  ];

  const whatsappUrl = repair.customer?.phone
    ? buildWhatsAppUrl(
        repair.customer.phone,
        `${shop.shop_name || "PhoneShop Pro"} — ${repair.ticketNumber} (${repair.brand} ${repair.model}): ${t(`status.${currentStatus}`)}.${trackingUrl ? `\n${trackingUrl}` : ""}`,
      )
    : "";

  const BackIcon = dir === "rtl" ? ArrowRight : ArrowLeft;

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3 no-print">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/repairs">
              <Button variant="ghost" size="sm">
                <BackIcon className="size-4" />
                {t("common.back")}
              </Button>
            </Link>
            <h1 className="font-mono text-xl font-bold" dir="ltr">
              {repair.ticketNumber}
            </h1>
            <RepairStatusBadge status={currentStatus} />
            <PriorityBadge priority={repair.priority} />
            {repair.isWarrantyRepair && (
              <Badge variant="warning">{t("repairs.warrantyBadge")}</Badge>
            )}
            {repair.branch && <Badge variant="outline">{repair.branch}</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">
            {repair.customer?.name} · <span dir="ltr" className="font-mono">{repair.customer?.phone}</span> · {repair.brand} {repair.model}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canStatus && allowedNext.length > 0 && (
            <Button
              size="sm"
              onClick={() => {
                setNewStatus(allowedNext[0] ?? "");
                setStatusNote("");
                setOverrideReason("");
                setStatusOpen(true);
              }}
            >
              {t("repairs.changeStatus")}
            </Button>
          )}
          {canEdit && (
            <Button variant="outline" size="sm" onClick={openEditDialog}>
              <Pencil className="size-4" />
              {t("common.edit")}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setStickerOpen(true)}>
            <Tag className="size-4" />
            {t("repairs.deviceSticker")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="size-4" />
            {t("common.print")}
          </Button>
          {whatsappUrl && (
            <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm">
                <MessageCircle className="size-4 text-emerald-600" />
                WhatsApp
              </Button>
            </a>
          )}
        </div>
      </div>

      {/* 10-Tab Horizontal Navigation Bar */}
      <div className="no-print overflow-x-auto pb-1">
        <div className="inline-flex min-w-full gap-1 rounded-xl border bg-muted/40 p-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                  active
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-background/60 hover:text-foreground"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                      active ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: SUMMARY */}
      {activeTab === "summary" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            {/* Core Summary Card */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between text-base">
                  <span>{t("repairTab.summary")}</span>
                  <span className="font-mono text-xs text-muted-foreground" dir="ltr">
                    {formatDateTime(repair.createdAt)}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-muted-foreground">{t("repairs.customer")}</p>
                    <p className="font-semibold">{repair.customer?.name}</p>
                    <p className="font-mono text-xs text-muted-foreground" dir="ltr">
                      {repair.customer?.phone}
                      {repair.customer?.secondaryPhone ? ` / ${repair.customer.secondaryPhone}` : ""}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{t("repairs.device")}</p>
                    <p className="font-semibold">
                      {repair.brand} {repair.model} {repair.color ? `(${repair.color})` : ""}
                    </p>
                    {repair.serial && (
                      <p className="font-mono text-xs text-muted-foreground" dir="ltr">
                        IMEI/SN: {repair.serial}
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{t("repairs.assigned")}</p>
                    <p className="font-medium">{repair.assignedTo?.name ?? t("repairs.unassigned")}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{t("repairs.branch")}</p>
                    <p className="font-medium">
                      {repair.branch ?? "Main"}
                      {repair.createdBy ? ` — ${repair.createdBy.name}` : ""}
                    </p>
                  </div>
                </div>

                <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                  <div>
                    <p className="text-xs text-muted-foreground">{t("repairs.issue")}</p>
                    <p className="font-medium">{repair.issue}</p>
                  </div>
                  {repair.diagnosis && (
                    <div className="border-t pt-2">
                      <p className="text-xs text-muted-foreground">{t("repairs.diagnosis")}</p>
                      <p>{repair.diagnosis}</p>
                    </div>
                  )}
                  {repair.notes && (
                    <div className="border-t pt-2">
                      <p className="text-xs text-muted-foreground">{t("common.notes")}</p>
                      <p className="text-xs">{repair.notes}</p>
                    </div>
                  )}
                </div>

                {/* Parent / Child Re-repair links */}
                {(repair.parentRepair || (repair.childRepairs && repair.childRepairs.length > 0)) && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs space-y-2">
                    {repair.parentRepair && (
                      <div className="flex items-center justify-between">
                        <span>{t("repairs.warrantyClaim")}:</span>
                        <Link
                          href={`/repairs/${repair.parentRepair.id}`}
                          className="font-mono font-semibold text-primary underline"
                          dir="ltr"
                        >
                          {repair.parentRepair.ticketNumber}
                        </Link>
                      </div>
                    )}
                    {repair.childRepairs && repair.childRepairs.length > 0 && (
                      <div className="space-y-1">
                        <p className="font-semibold">{t("warranty.linkedReRepairs")}:</p>
                        <div className="flex flex-wrap gap-2">
                          {repair.childRepairs.map((ch) => (
                            <Link
                              key={ch.id}
                              href={`/repairs/${ch.id}`}
                              className="inline-flex items-center gap-1 rounded border bg-background px-2 py-0.5 font-mono text-primary hover:underline"
                              dir="ltr"
                            >
                              {ch.ticketNumber}
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Customer Previous Repairs History */}
            {customerHistory.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <History className="size-4 text-primary" />
                    {t("wizard.previousRepairs")} ({customerHistory.length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {customerHistory.map((hr) => (
                    <Link
                      key={hr.id}
                      href={`/repairs/${hr.id}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 text-xs hover:bg-muted/40"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-primary" dir="ltr">
                          {hr.ticketNumber}
                        </span>
                        <span>
                          {hr.brand} {hr.model}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <RepairStatusBadge status={hr.status} />
                        <span className="text-muted-foreground">{formatDate(hr.createdAt)}</span>
                      </div>
                    </Link>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>

          {/* Right Summary Sidebar: Pricing + Milestones + QR */}
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <FileText className="size-4 text-primary" />
                  {t("repairTab.payments")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("repairs.estimatedCost")}</span>
                  <span>{formatCurrency(repair.estimatedCost)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("pricing.customerTotal")}</span>
                  <span className="font-semibold">{formatCurrency(pricing.customerTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("repairs.paidAmount")}</span>
                  <span className="font-semibold text-emerald-600">{formatCurrency(pricing.paidAmount)}</span>
                </div>
                <div className="flex justify-between border-t pt-2">
                  <span className="text-muted-foreground">{t("repairs.balance")}</span>
                  <span className="font-bold text-primary">{formatCurrency(pricing.remainingBalance)}</span>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{t("pricing.estimatedProfit")}</span>
                  <span>{formatCurrency(pricing.estimatedProfit)}</span>
                </div>
                <div className="pt-2 space-y-1 border-t text-xs">
                  {repair.dueDate && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t("repairs.dueDate")}</span>
                      <span>{formatDateTime(repair.dueDate)}</span>
                    </div>
                  )}
                  {repair.startedAt && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t("tasks.startedAt")}</span>
                      <span>{formatDateTime(repair.startedAt)}</span>
                    </div>
                  )}
                  {repair.returnedAt && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t("delivery.deliveredAt")}</span>
                      <span>{formatDateTime(repair.returnedAt)}</span>
                    </div>
                  )}
                </div>
                {qrCode && (
                  <div className="mt-3 border-t pt-3 text-center no-print">
                    <img src={qrCode} alt="Tracking QR" className="mx-auto size-28 rounded border p-1" />
                    <p className="mt-1 text-xs text-muted-foreground">{t("repairs.scanToTrack")}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: DEVICE & PHOTOS */}
      {activeTab === "device" && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Smartphone className="size-4 text-primary" />
                {t("repairTab.device")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-muted-foreground">{t("repairs.brand")} / {t("repairs.model")}</p>
                  <p className="font-semibold">{repair.brand} {repair.model}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("repairs.color")}</p>
                  <p className="font-medium">{repair.color || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("repairs.serial")}</p>
                  <p className="font-mono font-medium" dir="ltr">{repair.serial || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("repairs.batteryLevel")}</p>
                  <p className="font-medium">
                    {repair.batteryLevel !== null && repair.batteryLevel !== undefined ? `${repair.batteryLevel}%` : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("repairs.accessories")}</p>
                  <p className="font-medium">{repair.accessories || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("wizard.unlockConsent")}</p>
                  <Badge variant={repair.unlockConsent ? "warning" : "outline"}>
                    {repair.unlockConsent ? t("common.yes") : t("common.no")}
                  </Badge>
                  {repair.unlockConsent && repair.unlockConsentNote && (
                    <p className="mt-1 text-xs text-muted-foreground">{repair.unlockConsentNote}</p>
                  )}
                </div>
              </div>

              {/* External Condition Matrix */}
              {Object.keys(conditionMap).length > 0 && (
                <div className="space-y-2 border-t pt-3">
                  <p className="text-xs font-semibold text-muted-foreground">{t("wizard.externalCondition")}</p>
                  <div className="grid gap-2 sm:grid-cols-5">
                    {(["screen", "body", "cameras", "buttons", "ports"] as const).map((partKey) => {
                      const val = conditionMap[partKey] || "good";
                      return (
                        <div key={partKey} className="rounded-lg border bg-muted/20 p-2 text-center">
                          <p className="text-[11px] text-muted-foreground">{t(`condPart.${partKey}`)}</p>
                          <Badge
                            variant={val === "damaged" ? "destructive" : val === "scratched" ? "warning" : "secondary"}
                            className="mt-1"
                          >
                            {t(`condState.${val}`)}
                          </Badge>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {repair.conditionNotes && (
                <div className="rounded-lg border bg-amber-500/5 p-3">
                  <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">{t("wizard.preExistingDamage")}</p>
                  <p className="mt-1 text-xs">{repair.conditionNotes}</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Disk-stored Photo Gallery */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Camera className="size-4 text-primary" />
                  {t("repairs.photos")} ({repair.photos.length})
                </CardTitle>
                {canEdit && (
                  <div className="flex items-center gap-2 no-print">
                    <Select
                      value={photoStage}
                      onChange={(e) => setPhotoStage(e.target.value as "INTAKE" | "DIAGNOSIS" | "WORK" | "AFTER")}
                      className="h-8 w-36 text-xs"
                    >
                      <option value="INTAKE">{t("repairs.photoIntake")}</option>
                      <option value="DIAGNOSIS">{t("repairTab.diagnosis")}</option>
                      <option value="WORK">{t("repairTab.tasks")}</option>
                      <option value="AFTER">{t("repairs.photoAfter")}</option>
                    </Select>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted">
                      <Camera className="size-3.5" />
                      {uploadingPhoto ? t("common.loading") : t("repairs.uploadPhoto")}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={uploadingPhoto}
                        onChange={handlePhotoUpload}
                      />
                    </label>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {repair.photos.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t("common.noData")}</p>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {repair.photos.map((ph) => (
                    <div key={ph.id} className="group relative overflow-hidden rounded-lg border bg-muted/20">
                      <img src={ph.dataUrl} alt={ph.caption ?? ph.stage} className="aspect-square w-full object-cover" />
                      <div className="flex items-center justify-between gap-1 px-2 py-1 text-[10px]">
                        <Badge variant="outline" className="text-[10px]">
                          {ph.stage}
                        </Badge>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleDeletePhoto(ph.id)}
                            className="text-destructive hover:underline no-print"
                            aria-label="Delete photo"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: DIAGNOSIS */}
      {activeTab === "diagnosis" && <DiagnosisTab {...tabBaseProps} />}

      {/* TAB 4: QUOTE */}
      {activeTab === "quote" && <QuoteTab {...tabBaseProps} />}

      {/* TAB 5: TECHNICAL WORK / TASKS */}
      {activeTab === "tasks" && <WorkTasksTab {...tabBaseProps} staff={staff} />}

      {/* TAB 6: SPARE PARTS & STOCK */}
      {activeTab === "parts" && <PartsStockTab {...tabBaseProps} />}

      {/* TAB 7: QUALITY CONTROL */}
      {activeTab === "quality" && <QualityControlTab {...tabBaseProps} />}

      {/* TAB 8: PAYMENTS */}
      {activeTab === "payments" && <PaymentsTab {...tabBaseProps} />}

      {/* TAB 9: DELIVERY & WARRANTY */}
      {activeTab === "warranty" && <DeliveryWarrantyTab {...tabBaseProps} />}

      {/* TAB 10: ACTIVITY TIMELINE */}
      {activeTab === "activity" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="size-4 text-primary" />
              {t("repairTab.activity")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {repair.history.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("common.noData")}</p>
            ) : (
              <ol className="relative space-y-4 border-s ps-5">
                {repair.history.map((h) => (
                  <li key={h.id} className="relative">
                    <span className="absolute -start-[25px] top-1 size-2.5 rounded-full bg-primary" />
                    <div className="flex flex-wrap items-center gap-2">
                      {h.fromStatus && (
                        <>
                          <RepairStatusBadge status={h.fromStatus} />
                          <span className="text-xs text-muted-foreground">→</span>
                        </>
                      )}
                      <RepairStatusBadge status={h.toStatus} />
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatDateTime(h.createdAt)}
                      {h.changedBy ? ` — ${h.changedBy.name}` : ""}
                    </p>
                    {h.note && <p className="mt-0.5 text-xs">{h.note}</p>}
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      )}

      {/* Status Transition Dialog */}
      <Dialog open={statusOpen} onOpenChange={setStatusOpen}>
        <DialogHeader>
          <DialogTitle>{t("repairs.changeStatus")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleStatusSubmit} className="space-y-3">
          <div className="space-y-1">
            <Label>{t("common.status")}</Label>
            <Select value={newStatus} onChange={(e) => setNewStatus(e.target.value)} required>
              <option value="">—</option>
              {allowedNext.map((s) => (
                <option key={s} value={s}>
                  {t(`status.${s}`)}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>
              {t("common.notes")} ({t("common.optional")})
            </Label>
            <Textarea value={statusNote} onChange={(e) => setStatusNote(e.target.value)} rows={2} />
          </div>
          {isManagerOrAdmin && newStatus === "READY" && (
            <div className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5">
              <Label>{t("qc.managerOverride")} ({t("common.optional")})</Label>
              <Input
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder={t("qc.managerOverrideHint")}
              />
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setStatusOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={submittingStatus}>
              {submittingStatus ? t("common.loading") : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Edit Repair Details Dialog (No password/PIN fields by design) */}
      <Dialog open={editOpen} onOpenChange={setEditOpen} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("common.edit")} — {repair.ticketNumber}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleEditSubmit} className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>{t("common.priority")}</Label>
            <Select value={editForm.priority} onChange={(e) => setEditForm((f) => ({ ...f, priority: e.target.value }))}>
              {REPAIR_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(`priority.${p}`)}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.assigned")}</Label>
            <Select value={editForm.assignedToId} onChange={(e) => setEditForm((f) => ({ ...f, assignedToId: e.target.value }))}>
              <option value="">{t("repairs.unassigned")}</option>
              {staff.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role})
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.branch")}</Label>
            <Input value={editForm.branch} onChange={(e) => setEditForm((f) => ({ ...f, branch: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.dueDate")}</Label>
            <Input type="datetime-local" value={editForm.dueDate} onChange={(e) => setEditForm((f) => ({ ...f, dueDate: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.color")}</Label>
            <Input value={editForm.color} onChange={(e) => setEditForm((f) => ({ ...f, color: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.batteryLevel")} (%)</Label>
            <Input
              type="number"
              min="0"
              max="100"
              value={editForm.batteryLevel}
              onChange={(e) => setEditForm((f) => ({ ...f, batteryLevel: e.target.value }))}
            />
          </div>
          <div className="space-y-1">
            <Label>{t("pricing.laborCost")}</Label>
            <Input type="number" min="0" value={editForm.laborCost} onChange={(e) => setEditForm((f) => ({ ...f, laborCost: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label>{t("pricing.extraServices")}</Label>
            <Input
              type="number"
              min="0"
              value={editForm.extraServicesCost}
              onChange={(e) => setEditForm((f) => ({ ...f, extraServicesCost: e.target.value }))}
            />
          </div>
          <div className="space-y-1">
            <Label>{t("sales.discount")}</Label>
            <Input type="number" min="0" value={editForm.discount} onChange={(e) => setEditForm((f) => ({ ...f, discount: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label>{t("sales.tax")}</Label>
            <Input type="number" min="0" value={editForm.tax} onChange={(e) => setEditForm((f) => ({ ...f, tax: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.warrantyDays")}</Label>
            <Input type="number" min="0" value={editForm.warrantyDays} onChange={(e) => setEditForm((f) => ({ ...f, warrantyDays: e.target.value }))} />
          </div>
          <div className="flex flex-col justify-center gap-2 pt-2 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={editForm.requiresApproval}
                onChange={(e) => setEditForm((f) => ({ ...f, requiresApproval: e.target.checked }))}
              />
              {t("wizard.requiresApproval")}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={editForm.unlockConsent}
                onChange={(e) => setEditForm((f) => ({ ...f, unlockConsent: e.target.checked }))}
              />
              {t("wizard.unlockConsent")}
            </label>
          </div>
          {editForm.unlockConsent && (
            <div className="space-y-1 sm:col-span-2">
              <Label>{t("wizard.unlockConsentHint")}</Label>
              <Input
                value={editForm.unlockConsentNote}
                onChange={(e) => setEditForm((f) => ({ ...f, unlockConsentNote: e.target.value }))}
              />
            </div>
          )}
          <div className="space-y-1 sm:col-span-2">
            <Label>{t("repairs.accessories")}</Label>
            <Input value={editForm.accessories} onChange={(e) => setEditForm((f) => ({ ...f, accessories: e.target.value }))} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>{t("wizard.preExistingDamage")}</Label>
            <Textarea
              value={editForm.conditionNotes}
              onChange={(e) => setEditForm((f) => ({ ...f, conditionNotes: e.target.value }))}
              rows={2}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>{t("common.notes")}</Label>
            <Textarea value={editForm.notes} onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))} rows={2} />
          </div>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit">{t("common.save")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Thermal Workshop Device Sticker (No PINs/passwords displayed) */}
      <Dialog open={stickerOpen} onOpenChange={setStickerOpen}>
        <DialogHeader className="no-print">
          <DialogTitle>{t("repairs.deviceSticker")}</DialogTitle>
        </DialogHeader>
        <div className="mx-auto w-full max-w-[300px] rounded-lg border-2 border-dashed bg-white p-3 text-black">
          <div className="flex items-start justify-between gap-2 border-b border-black/20 pb-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wide">{shop.shop_name || "PhoneShop Pro"}</p>
              <p className="font-mono text-sm font-black" dir="ltr">
                {repair.ticketNumber}
              </p>
              {repair.branch && <p className="text-[10px]">{repair.branch}</p>}
            </div>
            {qrCode && <img src={qrCode} alt="QR" className="size-14 shrink-0" />}
          </div>
          <div className="mt-2 space-y-1 text-xs">
            <p className="truncate font-bold">{repair.customer?.name}</p>
            <p className="font-mono text-[11px]" dir="ltr">
              {repair.customer?.phone}
            </p>
            <p className="truncate text-[11px]">
              {repair.brand} {repair.model} {repair.color ? `(${repair.color})` : ""}
            </p>
            <p className="truncate text-[10px] text-neutral-600">{formatDateTime(repair.createdAt)}</p>
          </div>
          <div className="mt-2 border-t border-black/20 pt-1">
            <BarcodeSvg value={repair.ticketNumber} height={36} />
          </div>
        </div>
        <DialogFooter className="no-print">
          <Button type="button" variant="outline" onClick={() => setStickerOpen(false)}>
            {t("common.close")}
          </Button>
          <Button type="button" onClick={() => window.print()}>
            <Printer className="size-4" />
            {t("common.print")}
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}

export default function RepairDetailPage() {
  return (
    <Suspense fallback={<Skeleton className="h-72 w-full" />}>
      <RepairDetailWorkspace />
    </Suspense>
  );
}
