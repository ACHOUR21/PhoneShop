"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Printer,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { RepairStatusBadge } from "@/components/ui/status-badge";
import { useShopSettings } from "@/hooks/use-shop-settings";
import { useTranslation } from "@/hooks/use-translation";
import { DEVICE_TYPES, REPAIR_PRIORITIES } from "@/lib/constants";
import { formatCurrency, formatDate } from "@/lib/utils";

interface ServicePreset {
  id: string;
  name: string;
  deviceType: string;
  defaultPrice: number;
  defaultWarrantyDays: number;
}

interface CustomerItem {
  id: string;
  name: string;
  phone: string;
  secondaryPhone?: string | null;
  city?: string | null;
}

interface IntakeWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customers: CustomerItem[];
  staff: { id: string; name: string; role: string }[];
  services: ServicePreset[];
  branches: string[];
  onCreated?: () => void;
}

const CONDITION_PARTS = ["screen", "body", "cameras", "buttons", "ports"] as const;
const CONDITION_STATES = ["good", "scratched", "damaged", "notTested"] as const;

const INITIAL_CONDITION: Record<(typeof CONDITION_PARTS)[number], string> = {
  screen: "good",
  body: "good",
  cameras: "good",
  buttons: "good",
  ports: "good",
};

async function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read failed"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("decode failed"));
      img.onload = () => {
        const maxDim = 960;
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

function makeClientRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function RepairIntakeWizard({
  open,
  onOpenChange,
  customers,
  staff,
  services,
  branches,
  onCreated,
}: IntakeWizardProps) {
  const { t, dir } = useTranslation();
  const { settings, shopName } = useShopSettings();
  const queryClient = useQueryClient();

  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [clientRequestId, setClientRequestId] = useState(() => makeClientRequestId());

  // Step 1: Customer selection / creation
  const [custSearch, setCustSearch] = useState("");
  const [newCustMode, setNewCustMode] = useState(false);
  const [newCust, setNewCust] = useState({ name: "", phone: "", secondaryPhone: "", city: "" });
  const [creatingCust, setCreatingCust] = useState(false);

  // Main form state
  const [form, setForm] = useState({
    customerId: "",
    branch: "Main",
    deviceType: "phone",
    brand: "",
    model: "",
    color: "",
    serial: "",
    batteryLevel: "",
    priority: "MEDIUM",
    assignedToId: "",
    dueDate: "",
    requiresApproval: true,
    unlockConsent: false,
    unlockConsentNote: "",
    issue: "",
    estimatedCost: "0",
    deposit: "0",
    warrantyDays: "30",
    notes: "",
    accessories: "",
    scratchesNotes: "",
  });

  const [condition, setCondition] = useState<Record<string, string>>({ ...INITIAL_CONDITION });
  const [photos, setPhotos] = useState<{ dataUrl: string; caption: string }[]>([]);
  const [createdResult, setCreatedResult] = useState<{
    id: string;
    ticketNumber: string;
    createdAt: string;
    branch: string;
  } | null>(null);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === form.customerId) ?? null,
    [customers, form.customerId]
  );

  // Fetch previous repairs of selected customer
  const { data: customerDetail } = useQuery({
    queryKey: ["customer-intake-history", form.customerId],
    queryFn: async () => {
      const res = await fetch(`/api/customers/${form.customerId}`);
      return res.ok ? res.json() : null;
    },
    enabled: open && !!form.customerId,
  });

  const previousRepairs: { id: string; ticketNumber: string; brand: string; model: string; status: string; createdAt: string }[] =
    customerDetail?.customer?.repairs ?? [];

  const filteredCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    if (!q) return customers.slice(0, 50);
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.secondaryPhone ?? "").toLowerCase().includes(q)
      )
      .slice(0, 50);
  }, [customers, custSearch]);

  function resetWizard() {
    setStep(1);
    setSubmitting(false);
    submitLockRef.current = false;
    setClientRequestId(makeClientRequestId());
    setCustSearch("");
    setNewCustMode(false);
    setNewCust({ name: "", phone: "", secondaryPhone: "", city: "" });
    setForm({
      customerId: "",
      branch: branches[0] || "Main",
      deviceType: "phone",
      brand: "",
      model: "",
      color: "",
      serial: "",
      batteryLevel: "",
      priority: "MEDIUM",
      assignedToId: "",
      dueDate: "",
      requiresApproval: true,
      unlockConsent: false,
      unlockConsentNote: "",
      issue: "",
      estimatedCost: "0",
      deposit: "0",
      warrantyDays: "30",
      notes: "",
      accessories: "",
      scratchesNotes: "",
    });
    setCondition({ ...INITIAL_CONDITION });
    setPhotos([]);
    setCreatedResult(null);
  }

  function handleClose(nextOpen: boolean) {
    if (!nextOpen) resetWizard();
    onOpenChange(nextOpen);
  }

  async function handleCreateCustomer() {
    if (!newCust.name.trim() || !newCust.phone.trim()) {
      toast.error(t("wizard.customerRequired"));
      return;
    }
    setCreatingCust(true);
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newCust),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["customers-list"] });
      setForm((f) => ({ ...f, customerId: d.customer.id }));
      setNewCust({ name: "", phone: "", secondaryPhone: "", city: "" });
      setNewCustMode(false);
      toast.success(t("common.saved"));
    } finally {
      setCreatingCust(false);
    }
  }

  async function handlePhotoAdd(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []).slice(0, 6 - photos.length);
    for (const file of files) {
      try {
        const dataUrl = await compressImage(file);
        setPhotos((prev) => [...prev, { dataUrl, caption: file.name }].slice(0, 6));
      } catch {
        toast.error(t("common.error"));
      }
    }
    e.target.value = "";
  }

  function validateStep(currentStep: number): boolean {
    if (currentStep === 1 && !form.customerId) {
      toast.error(t("wizard.customerRequired"));
      return false;
    }
    if (currentStep === 2 && (!form.brand.trim() || !form.model.trim())) {
      toast.error(t("wizard.deviceRequired"));
      return false;
    }
    if (currentStep === 3 && form.issue.trim().length < 3) {
      toast.error(t("wizard.issueRequired"));
      return false;
    }
    return true;
  }

  function nextStep() {
    if (!validateStep(step)) return;
    setStep((s) => Math.min(6, s + 1));
  }

  async function handleFinalConfirm() {
    if (submitLockRef.current || submitting || createdResult) return;
    if (!validateStep(1) || !validateStep(2) || !validateStep(3)) return;

    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const conditionObj = { ...condition, scratches: form.scratchesNotes.trim() };
      const res = await fetch("/api/repairs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientRequestId,
          branch: form.branch || "Main",
          customerId: form.customerId,
          deviceType: form.deviceType,
          brand: form.brand.trim(),
          model: form.model.trim(),
          color: form.color.trim() || null,
          serial: form.serial.trim() || null,
          batteryLevel: form.batteryLevel !== "" ? Number(form.batteryLevel) : null,
          priority: form.priority,
          assignedToId: form.assignedToId || null,
          dueDate: form.dueDate || null,
          requiresApproval: form.requiresApproval,
          unlockConsent: form.unlockConsent,
          unlockConsentNote: form.unlockConsent ? form.unlockConsentNote.trim() || null : null,
          issue: form.issue.trim(),
          estimatedCost: Number(form.estimatedCost) || 0,
          deposit: Number(form.deposit) || 0,
          warrantyDays: Number(form.warrantyDays) || 0,
          accessories: form.accessories.trim() || null,
          deviceCondition: JSON.stringify(conditionObj),
          conditionNotes: form.scratchesNotes.trim() || null,
          notes: form.notes.trim() || null,
          photos,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        submitLockRef.current = false;
        return;
      }
      setCreatedResult({
        id: d.repair.id,
        ticketNumber: d.repair.ticketNumber,
        createdAt: d.repair.createdAt,
        branch: d.repair.branch ?? form.branch,
      });
      toast.success(t("wizard.createdSuccess"), { description: d.repair.ticketNumber });
      queryClient.invalidateQueries({ queryKey: ["repairs"] });
      onCreated?.();
    } finally {
      setSubmitting(false);
    }
  }

  const PrevIcon = dir === "rtl" ? ChevronRight : ChevronLeft;
  const NextIcon = dir === "rtl" ? ChevronLeft : ChevronRight;

  const STEP_LABELS = [
    t("wizard.step1"),
    t("wizard.step2"),
    t("wizard.step3"),
    t("wizard.step4"),
    t("wizard.step5"),
    t("wizard.step6"),
  ];

  return (
    <Dialog open={open} onOpenChange={handleClose} className="max-w-3xl">
      <DialogHeader className="no-print">
        <DialogTitle className="flex items-center gap-2">
          <Smartphone className="size-5 text-primary" />
          {t("wizard.title")}
        </DialogTitle>
        <DialogDescription>{STEP_LABELS[step - 1]}</DialogDescription>
      </DialogHeader>

      {/* Stepper bar */}
      <div className="mb-4 grid grid-cols-6 gap-1 no-print">
        {STEP_LABELS.map((label, i) => {
          const n = i + 1;
          const active = step === n;
          const done = step > n || !!createdResult;
          return (
            <button
              key={n}
              type="button"
              disabled={!!createdResult || n > step}
              onClick={() => n < step && setStep(n)}
              className={`rounded-lg border px-2 py-1.5 text-center text-[11px] font-medium transition-colors ${
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : done
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 cursor-pointer"
                    : "bg-muted/40 text-muted-foreground"
              }`}
            >
              <span className="block font-bold">{n}</span>
              <span className="hidden truncate sm:block">{label}</span>
            </button>
          );
        })}
      </div>

      {/* STEP 1: Customer */}
      {step === 1 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label>{t("repairs.selectCustomer")} *</Label>
            <Button
              type="button"
              size="sm"
              variant={newCustMode ? "secondary" : "outline"}
              onClick={() => setNewCustMode((v) => !v)}
            >
              <UserPlus className="size-4" />
              {t("customers.new")}
            </Button>
          </div>

          {newCustMode && (
            <div className="grid gap-2 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{t("common.name")} *</Label>
                <Input
                  value={newCust.name}
                  onChange={(e) => setNewCust((c) => ({ ...c, name: e.target.value }))}
                  placeholder={t("common.name")}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("common.phone")} *</Label>
                <Input
                  value={newCust.phone}
                  onChange={(e) => setNewCust((c) => ({ ...c, phone: e.target.value }))}
                  dir="ltr"
                  placeholder="0550..."
                />
              </div>
              <div className="space-y-1">
                <Label>{t("customers.secondaryPhone")} ({t("common.optional")})</Label>
                <Input
                  value={newCust.secondaryPhone}
                  onChange={(e) => setNewCust((c) => ({ ...c, secondaryPhone: e.target.value }))}
                  dir="ltr"
                />
              </div>
              <div className="space-y-1">
                <Label>{t("common.city")}</Label>
                <Input value={newCust.city} onChange={(e) => setNewCust((c) => ({ ...c, city: e.target.value }))} />
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <Button type="button" size="sm" onClick={handleCreateCustomer} disabled={creatingCust}>
                  {creatingCust ? t("common.loading") : t("common.create")}
                </Button>
              </div>
            </div>
          )}

          <Input
            placeholder={t("common.search")}
            value={custSearch}
            onChange={(e) => setCustSearch(e.target.value)}
          />

          <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border p-2">
            {filteredCustomers.map((c) => {
              const selected = form.customerId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, customerId: c.id }))}
                  className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-start text-xs transition-colors cursor-pointer ${
                    selected ? "border-primary bg-primary/10 font-semibold" : "hover:bg-accent/50"
                  }`}
                >
                  <div>
                    <p className="text-sm">{c.name}</p>
                    <p className="text-muted-foreground" dir="ltr">
                      {c.phone}
                      {c.secondaryPhone ? ` · ${c.secondaryPhone}` : ""}
                    </p>
                  </div>
                  {selected && <CheckCircle2 className="size-4 text-primary" />}
                </button>
              );
            })}
            {filteredCustomers.length === 0 && (
              <p className="py-4 text-center text-xs text-muted-foreground">{t("common.noResults")}</p>
            )}
          </div>

          {selectedCustomer && previousRepairs.length > 0 && (
            <div className="rounded-lg border bg-muted/30 p-3 space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground">
                {t("wizard.previousRepairs")} ({previousRepairs.length})
              </p>
              <div className="max-h-28 space-y-1 overflow-y-auto text-xs">
                {previousRepairs.slice(0, 5).map((pr) => (
                  <div key={pr.id} className="flex items-center justify-between">
                    <span className="font-mono text-primary" dir="ltr">{pr.ticketNumber}</span>
                    <span>{pr.brand} {pr.model}</span>
                    <RepairStatusBadge status={pr.status} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 2: Device Specs */}
      {step === 2 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>{t("repairs.device")}</Label>
            <Select value={form.deviceType} onChange={(e) => setForm((f) => ({ ...f, deviceType: e.target.value }))}>
              {DEVICE_TYPES.map((d) => (
                <option key={d} value={d}>{t(`device.${d}`)}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.branch")}</Label>
            <Input
              value={form.branch}
              onChange={(e) => setForm((f) => ({ ...f, branch: e.target.value }))}
              placeholder="Main"
            />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.brand")} *</Label>
            <Input
              value={form.brand}
              onChange={(e) => setForm((f) => ({ ...f, brand: e.target.value }))}
              placeholder="Apple / Samsung / Xiaomi"
              required
            />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.model")} *</Label>
            <Input
              value={form.model}
              onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
              placeholder="iPhone 14 Pro / Galaxy A55"
              required
            />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.color")}</Label>
            <Input value={form.color} onChange={(e) => setForm((f) => ({ ...f, color: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.serial")} ({t("common.optional")})</Label>
            <Input value={form.serial} onChange={(e) => setForm((f) => ({ ...f, serial: e.target.value }))} dir="ltr" className="font-mono" />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.batteryLevel")} (% — {t("common.optional")})</Label>
            <Input
              type="number"
              min="0"
              max="100"
              value={form.batteryLevel}
              onChange={(e) => setForm((f) => ({ ...f, batteryLevel: e.target.value }))}
              dir="ltr"
            />
          </div>
          <div className="space-y-1">
            <Label>{t("common.priority")}</Label>
            <Select value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}>
              {REPAIR_PRIORITIES.map((p) => (
                <option key={p} value={p}>{t(`priority.${p}`)}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.assigned")}</Label>
            <Select value={form.assignedToId} onChange={(e) => setForm((f) => ({ ...f, assignedToId: e.target.value }))}>
              <option value="">{t("repairs.unassigned")}</option>
              {staff.map((u) => (
                <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.dueDate")}</Label>
            <Input type="date" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
          </div>

          <div className="sm:col-span-2 rounded-lg border bg-muted/30 p-3 space-y-2 text-xs">
            <label className="flex items-center gap-2 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={form.requiresApproval}
                onChange={(e) => setForm((f) => ({ ...f, requiresApproval: e.target.checked }))}
              />
              {t("wizard.requiresApproval")}
            </label>
            <label className="flex items-center gap-2 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={form.unlockConsent}
                onChange={(e) => setForm((f) => ({ ...f, unlockConsent: e.target.checked }))}
              />
              <ShieldCheck className="size-3.5 text-primary" />
              {t("wizard.unlockConsent")}
            </label>
            {form.unlockConsent && (
              <Input
                value={form.unlockConsentNote}
                onChange={(e) => setForm((f) => ({ ...f, unlockConsentNote: e.target.value }))}
                placeholder={t("wizard.unlockConsentHint")}
              />
            )}
          </div>
        </div>
      )}

      {/* STEP 3: Reported Issue & Estimate */}
      {step === 3 && (
        <div className="grid gap-3 sm:grid-cols-2">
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
            <Textarea
              value={form.issue}
              onChange={(e) => setForm((f) => ({ ...f, issue: e.target.value }))}
              rows={3}
              required
            />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.estimatedCost")}</Label>
            <Input type="number" min="0" value={form.estimatedCost} onChange={(e) => setForm((f) => ({ ...f, estimatedCost: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label>{t("repairs.deposit")}</Label>
            <Input type="number" min="0" value={form.deposit} onChange={(e) => setForm((f) => ({ ...f, deposit: e.target.value }))} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>{t("wizard.customerNotes")}</Label>
            <Textarea value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} rows={2} />
          </div>
        </div>
      )}

      {/* STEP 4: Condition, Accessories & Photos */}
      {step === 4 && (
        <div className="space-y-3">
          <div className="space-y-2">
            <Label>{t("wizard.externalCondition")}</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              {CONDITION_PARTS.map((part) => (
                <div key={part} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-xs">
                  <span className="font-medium">{t(`condPart.${part}`)}</span>
                  <Select
                    value={condition[part]}
                    onChange={(e) => setCondition((c) => ({ ...c, [part]: e.target.value }))}
                    className="h-7 w-36 text-xs"
                  >
                    {CONDITION_STATES.map((st) => (
                      <option key={st} value={st}>{t(`condState.${st}`)}</option>
                    ))}
                  </Select>
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("repairs.accessories")}</Label>
              <Input
                value={form.accessories}
                onChange={(e) => setForm((f) => ({ ...f, accessories: e.target.value }))}
                placeholder="SIM, SD, Case, Charger..."
              />
            </div>
            <div className="space-y-1">
              <Label>{t("wizard.preExistingDamage")}</Label>
              <Input
                value={form.scratchesNotes}
                onChange={(e) => setForm((f) => ({ ...f, scratchesNotes: e.target.value }))}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>{t("wizard.beforePhotos")} ({photos.length}/6)</Label>
              {photos.length < 6 && (
                <label className="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium hover:bg-accent cursor-pointer">
                  <Camera className="size-3.5" />
                  {t("repairs.addPhoto")}
                  <input type="file" accept="image/*" multiple className="hidden" onChange={handlePhotoAdd} />
                </label>
              )}
            </div>
            {photos.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {photos.map((ph, idx) => (
                  <div key={idx} className="relative overflow-hidden rounded-lg border">
                    <img src={ph.dataUrl} alt={ph.caption} className="h-24 w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute end-1 top-1 rounded bg-background/80 p-1 text-destructive cursor-pointer"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 5 & STEP 6: Printable Receipt Preview + Final Confirmation */}
      {(step === 5 || step === 6) && (
        <div className="space-y-4 text-sm">
          {createdResult && (
            <div className="flex items-center justify-between rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-emerald-700 dark:text-emerald-400 no-print">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-5" />
                <div>
                  <p className="font-bold">{t("wizard.createdSuccess")}</p>
                  <p className="font-mono text-xs" dir="ltr">{createdResult.ticketNumber}</p>
                </div>
              </div>
              <Link href={`/repairs/${createdResult.id}`} onClick={() => handleClose(false)}>
                <Button size="sm">
                  <ExternalLink className="size-4" />
                  {t("wizard.openFile")}
                </Button>
              </Link>
            </div>
          )}

          {/* Printable Intake Receipt */}
          <div className="rounded-xl border bg-card p-4 space-y-3">
            <div className="flex items-start justify-between border-b pb-3">
              <div>
                <p className="text-base font-bold">{shopName}</p>
                {settings?.shop_address && <p className="text-xs text-muted-foreground">{settings.shop_address}</p>}
                {settings?.shop_phone && <p className="text-xs text-muted-foreground" dir="ltr">{settings.shop_phone}</p>}
              </div>
              <div className="text-end text-xs">
                <p className="font-bold">{t("wizard.intakeReceipt")}</p>
                <p className="font-mono text-sm font-bold text-primary" dir="ltr">
                  {createdResult ? createdResult.ticketNumber : t("wizard.pendingNumber")}
                </p>
                <p className="text-muted-foreground">
                  {formatDate(createdResult ? createdResult.createdAt : new Date().toISOString())} · {form.branch}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-muted-foreground">{t("repairs.customer")}: </span>
                <strong>{selectedCustomer?.name ?? "—"}</strong>
                <span className="block text-muted-foreground" dir="ltr">{selectedCustomer?.phone}</span>
              </div>
              <div>
                <span className="text-muted-foreground">{t("repairs.device")}: </span>
                <strong>{form.brand} {form.model} {form.color}</strong>
                {form.serial && <span className="block font-mono text-muted-foreground" dir="ltr">IMEI: {form.serial}</span>}
              </div>
              <div className="col-span-2">
                <span className="text-muted-foreground">{t("repairs.issue")}: </span>
                <span>{form.issue}</span>
              </div>
              <div className="col-span-2 flex flex-wrap gap-1.5 pt-1">
                {CONDITION_PARTS.map((p) => (
                  <Badge key={p} variant={condition[p] === "damaged" ? "destructive" : "secondary"}>
                    {t(`condPart.${p}`)}: {t(`condState.${condition[p]}`)}
                  </Badge>
                ))}
              </div>
              {form.accessories && (
                <div className="col-span-2">
                  <span className="text-muted-foreground">{t("repairs.accessories")}: </span>
                  <span>{form.accessories}</span>
                </div>
              )}
              {form.scratchesNotes && (
                <div className="col-span-2">
                  <span className="text-muted-foreground">{t("wizard.preExistingDamage")}: </span>
                  <span>{form.scratchesNotes}</span>
                </div>
              )}
              <div>
                <span className="text-muted-foreground">{t("repairs.estimatedCost")}: </span>
                <strong>{formatCurrency(Number(form.estimatedCost) || 0)}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">{t("repairs.deposit")}: </span>
                <strong>{formatCurrency(Number(form.deposit) || 0)}</strong>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-6 pt-5 text-center text-xs">
              <div className="border-t pt-2">{t("wizard.customerSignature")}</div>
              <div className="border-t pt-2">{t("tradeIn.shopSignature")}</div>
            </div>
          </div>
        </div>
      )}

      {/* Footer navigation */}
      <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3 no-print">
        <div>
          {step > 1 && !createdResult && (
            <Button type="button" variant="outline" onClick={() => setStep((s) => s - 1)}>
              <PrevIcon className="size-4" />
              {t("common.back")}
            </Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {(step === 5 || step === 6) && (
            <Button type="button" variant="outline" onClick={() => window.print()}>
              <Printer className="size-4" />
              {t("common.print")}
            </Button>
          )}
          {step < 6 && !createdResult && (
            <Button type="button" onClick={nextStep}>
              {t("common.next")}
              <NextIcon className="size-4" />
            </Button>
          )}
          {step === 6 && !createdResult && (
            <Button type="button" onClick={handleFinalConfirm} disabled={submitting}>
              <CheckCircle2 className="size-4" />
              {submitting ? t("common.loading") : t("wizard.confirmCreate")}
            </Button>
          )}
          {createdResult && (
            <Button type="button" variant="outline" onClick={() => handleClose(false)}>
              {t("common.close")}
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
