"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Camera, CreditCard, FileText, MessageCircle, Package, Plus, Printer, ShieldAlert, ShieldCheck, Tag, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { BarcodeSvg } from "@/components/ui/barcode-svg";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/misc";
import { PriorityBadge, RepairStatusBadge } from "@/components/ui/status-badge";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { PAYMENT_METHODS, REPAIR_PRIORITIES, STATUS_TRANSITIONS, normalizeStatus, type RepairStatus } from "@/lib/constants";
import { buildWhatsAppUrl, formatCurrency, formatDate, formatDateTime } from "@/lib/utils";

export default function RepairDetailPage() {
  const { t, dir } = useTranslation();
  const router = useRouter();
  const canCreate = usePermission("repairs.create");
  const canEdit = usePermission("repairs.edit");
  const canStatus = usePermission("repairs.status");
  const params = useParams();
  const id = params.id as string;
  const queryClient = useQueryClient();

  const [statusOpen, setStatusOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [partOpen, setPartOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const [claimForm, setClaimForm] = useState({ issue: "", notes: "" });
  const [submittingClaim, setSubmittingClaim] = useState(false);

  const [newStatus, setNewStatus] = useState("");
  const [note, setNote] = useState("");
  const [editForm, setEditForm] = useState({
    diagnosis: "",
    estimatedCost: "0",
    finalCost: "0",
    deposit: "0",
    priority: "MEDIUM",
    assignedToId: "",
    warrantyDays: "0",
    passcode: "",
    accessories: "",
    conditionNotes: "",
    notes: "",
  });

  const [partForm, setPartForm] = useState({ productId: "", name: "", quantity: "1", unitCost: "0", unitPrice: "0" });
  const [payForm, setPayForm] = useState({ amount: "", paymentMethod: "cash", note: "" });
  const [photoStage, setPhotoStage] = useState<"INTAKE" | "AFTER">("INTAKE");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  async function compressImage(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("read failed"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("decode failed"));
        img.onload = () => {
          const maxDim = 800;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext("2d");
          if (!ctx) return reject(new Error("canvas failed"));
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.72));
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
      queryClient.invalidateQueries({ queryKey: ["repair", id] });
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
      queryClient.invalidateQueries({ queryKey: ["repair", id] });
    }
  }

  const { data, isLoading } = useQuery({
    queryKey: ["repair", id],
    queryFn: async () => {
      const res = await fetch(`/api/repairs/${id}`);
      if (!res.ok) throw new Error("not found");
      return res.json();
    },
  });

  const { data: productsData } = useQuery({
    queryKey: ["products-repair-parts"],
    queryFn: async () => (await fetch("/api/products?limit=200")).json(),
    enabled: partOpen,
  });

  const { data: staffData } = useQuery({
    queryKey: ["staff-list"],
    queryFn: async () => (await fetch("/api/users?basic=1")).json(),
    enabled: editOpen,
  });

  const repair = data?.repair;
  const qrCode: string | null = data?.qrCode ?? null;
  const trackingUrl: string = data?.trackingUrl ?? "";
  const shop = data?.shop;
  const currentStatus = repair ? normalizeStatus(repair.status) : ("RECEIVED" as RepairStatus);
  const allowedNext: RepairStatus[] = STATUS_TRANSITIONS[currentStatus] ?? [];

  async function handleStatusChange(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/repairs/${id}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus, note }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setStatusOpen(false);
    setNote("");
    queryClient.invalidateQueries({ queryKey: ["repair", id] });
    queryClient.invalidateQueries({ queryKey: ["repairs"] });
  }

  function openEdit() {
    setEditForm({
      diagnosis: repair.diagnosis ?? "",
      estimatedCost: String(repair.estimatedCost ?? 0),
      finalCost: String(repair.finalCost ?? 0),
      deposit: String(repair.deposit ?? 0),
      priority: repair.priority ?? "MEDIUM",
      assignedToId: repair.assignedToId ?? "",
      warrantyDays: String(repair.warrantyDays ?? 0),
      passcode: repair.passcode ?? "",
      accessories: repair.accessories ?? "",
      conditionNotes: repair.conditionNotes ?? "",
      notes: repair.notes ?? "",
    });
    setEditOpen(true);
  }

  async function handleEdit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/repairs/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...editForm,
        estimatedCost: Number(editForm.estimatedCost) || 0,
        finalCost: Number(editForm.finalCost) || 0,
        deposit: Number(editForm.deposit) || 0,
        warrantyDays: Number(editForm.warrantyDays) || 0,
        assignedToId: editForm.assignedToId || null,
      }),
    });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.saved"));
    setEditOpen(false);
    queryClient.invalidateQueries({ queryKey: ["repair", id] });
  }

  async function handleAddPart(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/repairs/${id}/parts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId: partForm.productId || null,
        name: partForm.name,
        quantity: Number(partForm.quantity) || 1,
        unitCost: Number(partForm.unitCost) || 0,
        unitPrice: Number(partForm.unitPrice) || 0,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setPartOpen(false);
    setPartForm({ productId: "", name: "", quantity: "1", unitCost: "0", unitPrice: "0" });
    queryClient.invalidateQueries({ queryKey: ["repair", id] });
    queryClient.invalidateQueries({ queryKey: ["products"] });
  }

  async function handleDeletePart(partId: string) {
    const res = await fetch(`/api/repairs/${id}/parts?partId=${partId}`, { method: "DELETE" });
    if (res.ok) {
      toast.success(t("common.deleted"));
      queryClient.invalidateQueries({ queryKey: ["repair", id] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
    }
  }

  async function handlePayment(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/repairs/${id}/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: Number(payForm.amount) || 0,
        paymentMethod: payForm.paymentMethod,
        note: payForm.note,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setPayOpen(false);
    setPayForm({ amount: "", paymentMethod: "cash", note: "" });
    queryClient.invalidateQueries({ queryKey: ["repair", id] });
  }

  async function handleWarrantyClaim(e: React.FormEvent) {
    e.preventDefault();
    if (!claimForm.issue.trim()) return;
    setSubmittingClaim(true);
    try {
      const res = await fetch(`/api/repairs/${id}/warranty-claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(claimForm),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("repairs.warrantyClaimCreated"), { description: d.repair?.ticketNumber });
      setClaimOpen(false);
      setClaimForm({ issue: "", notes: "" });
      queryClient.invalidateQueries({ queryKey: ["repairs"] });
      if (d.repair?.id) router.push(`/repairs/${d.repair.id}`);
    } finally {
      setSubmittingClaim(false);
    }
  }

  if (isLoading) return <Skeleton className="h-96" />;
  if (!repair) return <p className="text-destructive">{t("errors.404")}</p>;

  const paidTotal = Math.max(Number(repair.paidAmount ?? 0), Number(repair.deposit ?? 0));
  const bill = Number(repair.finalCost) || Number(repair.estimatedCost) || 0;
  const balance = Math.max(0, bill - paidTotal);
  const partsTotal = (repair.parts ?? []).reduce((s: number, p: { total: number }) => s + Number(p.total), 0);
  const BackIcon = dir === "rtl" ? ArrowRight : ArrowLeft;

  const warrantyDays = Number(repair.warrantyDays) || 0;
  const warrantyBase = repair.returnedAt ?? repair.updatedAt ?? repair.createdAt;
  const warrantyExpiry =
    warrantyDays > 0 && repair.status === "DELIVERED"
      ? new Date(new Date(warrantyBase).getTime() + warrantyDays * 86_400_000)
      : null;
  const isWarrantyActive = Boolean(warrantyExpiry && warrantyExpiry.getTime() >= Date.now());

  const waHref = buildWhatsAppUrl(
    repair.customer?.phone,
    `${shop?.shop_name ?? "PhoneShop Pro"}\n${t("repairs.ticket")}: ${repair.ticketNumber}\n${repair.brand} ${repair.model}\n${t("common.status")}: ${t(`status.${repair.status}`)}\n${t("repairs.balance")}: ${formatCurrency(balance)}\n${trackingUrl}`
  );

  const products: { id: string; sku: string; name: string; costPrice: number; sellPrice: number; quantity: number }[] =
    productsData?.data ?? [];

  return (
    <div>
      {/* Print-only shop header */}
      <div className="hidden print:flex items-center justify-between border-b pb-4 mb-4">
        <div>
          <h1 className="text-xl font-bold">{shop?.shop_name || "PhoneShop Pro"}</h1>
          {shop?.shop_address && <p className="text-xs">{shop.shop_address}</p>}
          {shop?.shop_phone && <p className="text-xs" dir="ltr">{shop.shop_phone}</p>}
        </div>
        {qrCode && (
          <div className="text-center">
            <img src={qrCode} alt="Track QR" className="size-24 mx-auto" />
            <p className="text-[10px] font-mono">{repair.ticketNumber}</p>
          </div>
        )}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 no-print">
        <Link href="/repairs">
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
          <Button variant="outline" size="sm" onClick={() => setStickerOpen(true)}>
            <Tag className="size-4" />
            {t("repairs.deviceSticker")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="size-4" />
            {t("common.print")}
          </Button>
          {canCreate && repair.status === "DELIVERED" && (
            <Button variant="outline" size="sm" onClick={() => setClaimOpen(true)}>
              <ShieldAlert className="size-4 text-amber-600" />
              {t("repairs.warrantyClaim")}
            </Button>
          )}
          {canEdit && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setPayForm({ amount: String(balance || ""), paymentMethod: "cash", note: "" });
                  setPayOpen(true);
                }}
              >
                <CreditCard className="size-4" />
                {t("repairs.recordPayment")}
              </Button>
              <Button variant="outline" size="sm" onClick={openEdit}>
                <FileText className="size-4" />
                {t("common.edit")}
              </Button>
            </>
          )}
          {canStatus && allowedNext.length > 0 && (
            <Button size="sm" onClick={() => { setNewStatus(allowedNext[0] ?? ""); setStatusOpen(true); }}>
              {t("repairs.changeStatus")}
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="font-mono" dir="ltr">{repair.ticketNumber}</CardTitle>
                <div className="flex flex-wrap gap-2">
                  <RepairStatusBadge status={repair.status} />
                  <PriorityBadge priority={repair.priority} />
                  <Badge variant={repair.paymentStatus === "PAID" ? "success" : repair.paymentStatus === "PARTIAL" ? "warning" : "secondary"}>
                    {t(`payStatus.${repair.paymentStatus ?? "UNPAID"}`)}
                  </Badge>
                  {repair.quoteStatus && repair.quoteStatus !== "NONE" && (
                    <Badge variant={repair.quoteStatus === "APPROVED" ? "success" : repair.quoteStatus === "REJECTED" ? "destructive" : "warning"}>
                      {t(`quote.${repair.quoteStatus}`)}
                    </Badge>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 text-sm">
                <div>
                  <p className="text-muted-foreground">{t("repairs.customer")}</p>
                  <Link href={`/customers/${repair.customer.id}`} className="font-semibold text-primary hover:underline">
                    {repair.customer.name}
                  </Link>
                  <p className="text-xs text-muted-foreground" dir="ltr">{repair.customer.phone}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t("repairs.device")}</p>
                  <p className="font-semibold">{t(`device.${repair.deviceType}`)} — {repair.brand} {repair.model}</p>
                  {repair.serial && <p className="text-xs text-muted-foreground" dir="ltr">IMEI: {repair.serial}</p>}
                </div>
                <div>
                  <p className="text-muted-foreground">{t("repairs.assigned")}</p>
                  <p className="font-semibold">{repair.assignedTo?.name ?? t("repairs.unassigned")}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t("repairs.createdAt")}</p>
                  <p className="font-semibold">{formatDateTime(repair.createdAt)}</p>
                </div>
                {repair.passcode && (
                  <div className="no-print">
                    <p className="text-muted-foreground">{t("repairs.passcode")}</p>
                    <p className="font-mono font-semibold" dir="ltr">{repair.passcode}</p>
                  </div>
                )}
                {repair.accessories && (
                  <div>
                    <p className="text-muted-foreground">{t("repairs.accessories")}</p>
                    <p className="font-semibold">{repair.accessories}</p>
                  </div>
                )}
                {warrantyDays > 0 && (
                  <div>
                    <p className="text-muted-foreground">{t("repairs.warrantyDays")}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{warrantyDays} {t("common.days")}</span>
                      {warrantyExpiry && (
                        <Badge variant={isWarrantyActive ? "success" : "secondary"}>
                          <ShieldCheck className="me-1 size-3" />
                          {isWarrantyActive ? t("tracking.warrantyActive") : t("tracking.warrantyExpired")} ({formatDate(warrantyExpiry)})
                        </Badge>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {repair.conditionNotes && (
                <div>
                  <p className="text-sm text-muted-foreground">{t("repairs.conditionNotes")}</p>
                  <p className="mt-1 rounded-lg bg-muted/50 p-3 text-sm">{repair.conditionNotes}</p>
                </div>
              )}
              <div>
                <p className="text-sm text-muted-foreground">{t("repairs.issue")}</p>
                <p className="mt-1 rounded-lg bg-muted/50 p-3 text-sm">{repair.issue}</p>
              </div>
              {repair.diagnosis && (
                <div>
                  <p className="text-sm text-muted-foreground">{t("repairs.diagnosis")}</p>
                  <p className="mt-1 rounded-lg bg-muted/50 p-3 text-sm">{repair.diagnosis}</p>
                </div>
              )}
              {repair.notes && (
                <div>
                  <p className="text-sm text-muted-foreground">{t("common.notes")}</p>
                  <p className="mt-1 text-sm">{repair.notes}</p>
                </div>
              )}
              {shop?.warranty_terms && (
                <p className="hidden print:block border-t pt-2 text-[11px] text-muted-foreground">
                  {shop.warranty_terms}
                </p>
              )}
            </CardContent>
          </Card>

          {/* Spare Parts */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                <Package className="size-4" />
                {t("repairs.parts")} ({formatCurrency(partsTotal)})
              </CardTitle>
              {canEdit && (
                <Button size="sm" variant="outline" className="no-print" onClick={() => setPartOpen(true)}>
                  <Plus className="size-4" />
                  {t("repairs.addPart")}
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {(repair.parts ?? []).map((p: { id: string; name: string; quantity: number; unitPrice: number; total: number }) => (
                <div key={p.id} className="flex items-center justify-between rounded-lg border p-2.5">
                  <div>
                    <p className="font-medium">{p.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {p.quantity} × {formatCurrency(p.unitPrice)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{formatCurrency(p.total)}</span>
                    {canEdit && (
                      <Button size="icon-sm" variant="ghost" className="no-print" onClick={() => handleDeletePart(p.id)}>
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
              {(!repair.parts || repair.parts.length === 0) && (
                <p className="text-xs text-muted-foreground">{t("common.noResults")}</p>
              )}
            </CardContent>
          </Card>

          {/* Device Intake / After Photos */}
          <Card className="no-print">
            <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Camera className="size-4" />
                {t("repairs.photos")} ({repair.photos?.length ?? 0})
              </CardTitle>
              {canEdit && (
                <div className="flex items-center gap-2">
                  <Select
                    value={photoStage}
                    onChange={(e) => setPhotoStage(e.target.value as "INTAKE" | "AFTER")}
                    className="h-8 w-28 text-xs"
                  >
                    <option value="INTAKE">{t("repairs.photoIntake")}</option>
                    <option value="AFTER">{t("repairs.photoAfter")}</option>
                  </Select>
                  <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-background px-3 text-xs font-medium hover:bg-accent cursor-pointer">
                    <Plus className="size-3.5" />
                    {uploadingPhoto ? t("common.loading") : t("repairs.addPhoto")}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={handlePhotoUpload}
                      disabled={uploadingPhoto}
                    />
                  </label>
                </div>
              )}
            </CardHeader>
            <CardContent>
              {(repair.photos ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">{t("common.noResults")}</p>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {(repair.photos ?? []).map((ph: { id: string; stage: string; caption?: string; dataUrl: string }) => (
                    <div key={ph.id} className="group relative overflow-hidden rounded-lg border">
                      <img src={ph.dataUrl} alt={ph.caption ?? "Device"} className="h-32 w-full object-cover" />
                      <div className="flex items-center justify-between bg-muted/60 px-2 py-1 text-[11px]">
                        <Badge variant={ph.stage === "AFTER" ? "success" : "secondary"}>
                          {ph.stage === "AFTER" ? t("repairs.photoAfter") : t("repairs.photoIntake")}
                        </Badge>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleDeletePhoto(ph.id)}
                            className="text-destructive hover:underline cursor-pointer"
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

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{t("common.total")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("repairs.estimatedCost")}</span>
                <span className="font-semibold">{formatCurrency(repair.estimatedCost)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("repairs.finalCost")}</span>
                <span className="font-semibold">{formatCurrency(repair.finalCost)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("repairs.paidAmount")}</span>
                <span className="font-semibold text-emerald-600">{formatCurrency(paidTotal)}</span>
              </div>
              <div className="flex justify-between border-t pt-2">
                <span className="text-muted-foreground">{t("repairs.balance")}</span>
                <span className="font-bold text-primary">{formatCurrency(balance)}</span>
              </div>
              {repair.dueDate && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("repairs.dueDate")}</span>
                  <span>{formatDateTime(repair.dueDate)}</span>
                </div>
              )}
              {qrCode && (
                <div className="mt-3 border-t pt-3 text-center no-print">
                  <img src={qrCode} alt="Tracking QR" className="mx-auto size-32 rounded border p-1" />
                  <p className="mt-1 text-xs text-muted-foreground">{t("repairs.scanToTrack")}</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("repairs.timeline")}</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="relative space-y-4 border-s ps-4">
                {(repair.history ?? []).map((h: { id: string; toStatus: string; fromStatus: string; createdAt: string; note?: string; changedBy?: { name: string } }) => (
                  <li key={h.id} className="relative">
                    <span className="absolute -start-[21px] top-1 size-2.5 rounded-full bg-primary" />
                    <RepairStatusBadge status={h.toStatus} />
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatDateTime(h.createdAt)}
                      {h.changedBy ? ` — ${h.changedBy.name}` : ""}
                    </p>
                    {h.note && <p className="mt-0.5 text-xs">{h.note}</p>}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Status dialog */}
      <Dialog open={statusOpen} onOpenChange={setStatusOpen}>
        <DialogHeader>
          <DialogTitle>{t("repairs.changeStatus")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleStatusChange} className="space-y-3">
          <div className="space-y-1">
            <Label>{t("common.status")}</Label>
            <Select value={newStatus} onChange={(e) => setNewStatus(e.target.value)} required>
              <option value="">—</option>
              {allowedNext.map((s) => (
                <option key={s} value={s}>{t(`status.${s}`)}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")} ({t("common.optional")})</Label>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setStatusOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.save")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Full Edit dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("common.edit")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleEdit} className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>{t("common.priority")}</Label>
            <Select value={editForm.priority} onChange={(e) => setEditForm((f) => ({ ...f, priority: e.target.value }))}>
              {REPAIR_PRIORITIES.map((p) => (
                <option key={p} value={p}>{t(`priority.${p}`)}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.assigned")}</Label>
            <Select value={editForm.assignedToId} onChange={(e) => setEditForm((f) => ({ ...f, assignedToId: e.target.value }))}>
              <option value="">{t("repairs.unassigned")}</option>
              {(staffData?.users ?? []).map((u: { id: string; name: string; role: string }) => (
                <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.estimatedCost")}</Label>
            <Input type="number" min="0" value={editForm.estimatedCost} onChange={(e) => setEditForm((f) => ({ ...f, estimatedCost: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.finalCost")}</Label>
            <Input type="number" min="0" value={editForm.finalCost} onChange={(e) => setEditForm((f) => ({ ...f, finalCost: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.warrantyDays")}</Label>
            <Input type="number" min="0" value={editForm.warrantyDays} onChange={(e) => setEditForm((f) => ({ ...f, warrantyDays: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.passcode")}</Label>
            <Input value={editForm.passcode} onChange={(e) => setEditForm((f) => ({ ...f, passcode: e.target.value }))} dir="ltr" />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>{t("repairs.accessories")}</Label>
            <Input value={editForm.accessories} onChange={(e) => setEditForm((f) => ({ ...f, accessories: e.target.value }))} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>{t("repairs.diagnosis")}</Label>
            <Textarea value={editForm.diagnosis} onChange={(e) => setEditForm((f) => ({ ...f, diagnosis: e.target.value }))} rows={2} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>{t("common.notes")}</Label>
            <Textarea value={editForm.notes} onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))} rows={2} />
          </div>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.save")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Add Spare Part dialog */}
      <Dialog open={partOpen} onOpenChange={setPartOpen}>
        <DialogHeader>
          <DialogTitle>{t("repairs.addPart")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleAddPart} className="space-y-3">
          <div className="space-y-1">
            <Label>{t("sales.selectProduct")} ({t("common.optional")})</Label>
            <Select
              value={partForm.productId}
              onChange={(e) => {
                const pid = e.target.value;
                const prod = products.find((p) => p.id === pid);
                setPartForm((f) => ({
                  ...f,
                  productId: pid,
                  name: prod ? prod.name : f.name,
                  unitCost: prod ? String(prod.costPrice) : f.unitCost,
                  unitPrice: prod ? String(prod.sellPrice) : f.unitPrice,
                }));
              }}
            >
              <option value="">—</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} — {p.name} ({p.quantity})
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("common.name")} *</Label>
            <Input value={partForm.name} onChange={(e) => setPartForm((f) => ({ ...f, name: e.target.value }))} required />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label>{t("sales.quantity")}</Label>
              <Input type="number" min="1" value={partForm.quantity} onChange={(e) => setPartForm((f) => ({ ...f, quantity: e.target.value }))} required />
            </div>
            <div className="space-y-1">
              <Label>{t("inventory.costPrice")}</Label>
              <Input type="number" min="0" value={partForm.unitCost} onChange={(e) => setPartForm((f) => ({ ...f, unitCost: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label>{t("inventory.sellPrice")}</Label>
              <Input type="number" min="0" value={partForm.unitPrice} onChange={(e) => setPartForm((f) => ({ ...f, unitPrice: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPartOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.add")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Record Payment dialog */}
      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogHeader>
          <DialogTitle>{t("repairs.recordPayment")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handlePayment} className="space-y-3">
          <div className="space-y-1">
            <Label>{t("expense.amount")} *</Label>
            <Input type="number" min="1" value={payForm.amount} onChange={(e) => setPayForm((f) => ({ ...f, amount: e.target.value }))} required />
          </div>
          <div className="space-y-1">
            <Label>{t("sales.paymentMethod")}</Label>
            <Select value={payForm.paymentMethod} onChange={(e) => setPayForm((f) => ({ ...f, paymentMethod: e.target.value }))}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>{t(`payment.${m}`)}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")}</Label>
            <Input value={payForm.note} onChange={(e) => setPayForm((f) => ({ ...f, note: e.target.value }))} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPayOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.save")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Compact Thermal Device Workshop Sticker Dialog */}
      <Dialog open={stickerOpen} onOpenChange={setStickerOpen}>
        <DialogHeader className="no-print">
          <DialogTitle>{t("repairs.deviceSticker")}</DialogTitle>
        </DialogHeader>
        <div className="mx-auto w-full max-w-[300px] rounded-lg border-2 border-dashed bg-white p-3 text-black">
          <div className="flex items-start justify-between gap-2 border-b border-black/20 pb-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wide">{shop?.shop_name || "PhoneShop Pro"}</p>
              <p className="font-mono text-sm font-black" dir="ltr">{repair.ticketNumber}</p>
            </div>
            {qrCode && <img src={qrCode} alt="QR" className="size-14 shrink-0" />}
          </div>
          <div className="mt-2 space-y-1 text-xs">
            <p className="truncate font-bold">{repair.customer?.name}</p>
            <p className="font-mono text-[11px]" dir="ltr">{repair.customer?.phone}</p>
            <p className="truncate text-[11px]">{repair.brand} {repair.model}</p>
            {repair.passcode && (
              <p className="font-mono text-[11px] font-bold" dir="ltr">PIN: {repair.passcode}</p>
            )}
          </div>
          <div className="mt-2 border-t border-black/20 pt-1">
            <BarcodeSvg value={repair.ticketNumber} height={36} />
          </div>
        </div>
        <DialogFooter className="no-print">
          <Button type="button" variant="outline" onClick={() => setStickerOpen(false)}>{t("common.close")}</Button>
          <Button type="button" onClick={() => window.print()}>
            <Printer className="size-4" />
            {t("common.print")}
          </Button>
        </DialogFooter>
      </Dialog>

      {/* Warranty Claim / Return Ticket Dialog */}
      <Dialog open={claimOpen} onOpenChange={setClaimOpen}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert className="size-5 text-amber-600" />
            {t("repairs.warrantyClaim")} — {repair.ticketNumber}
          </DialogTitle>
          <DialogDescription>
            {warrantyExpiry ? (
              isWarrantyActive
                ? `${t("tracking.warrantyActive")} (${t("tracking.validUntil")} ${formatDate(warrantyExpiry)})`
                : `${t("tracking.warrantyExpired")} (${formatDate(warrantyExpiry)})`
            ) : (
              t("repairs.warrantyClaimDesc")
            )}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleWarrantyClaim} className="space-y-3">
          <div className="space-y-1">
            <Label>{t("repairs.issue")} *</Label>
            <Textarea
              value={claimForm.issue}
              onChange={(e) => setClaimForm((f) => ({ ...f, issue: e.target.value }))}
              rows={3}
              required
            />
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")} ({t("common.optional")})</Label>
            <Textarea
              value={claimForm.notes}
              onChange={(e) => setClaimForm((f) => ({ ...f, notes: e.target.value }))}
              rows={2}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setClaimOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit" disabled={submittingClaim}>
              {submittingClaim ? t("common.loading") : t("repairs.openWarrantyTicket")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
}
