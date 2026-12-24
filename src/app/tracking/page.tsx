"use client";

import { CheckCircle2, MessageCircle, PackageSearch, ShieldCheck, Smartphone, XCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RepairStatusBadge } from "@/components/ui/status-badge";
import { useTranslation } from "@/hooks/use-translation";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils";

interface TrackResult {
  ticketNumber: string;
  deviceType: string;
  brand: string;
  model: string;
  diagnosis?: string | null;
  status: string;
  priority: string;
  createdAt: string;
  updatedAt?: string;
  returnedAt?: string | null;
  dueDate?: string;
  estimatedCost: number;
  finalCost: number;
  deposit: number;
  paidAmount?: number;
  warrantyDays?: number;
  quoteStatus?: string;
  history: { id: string; toStatus: string; createdAt: string }[];
}

const PROGRESS_STEPS = ["RECEIVED", "DIAGNOSED", "IN_REPAIR", "READY", "DELIVERED"] as const;

function stepIndexFor(status: string): number {
  if (status === "WAITING_APPROVAL" || status === "APPROVED") return 1;
  if (status === "WAITING_PARTS" || status === "PAUSED" || status === "TESTING" || status === "RE_REPAIR") return 2;
  const idx = PROGRESS_STEPS.indexOf(status as (typeof PROGRESS_STEPS)[number]);
  return idx >= 0 ? idx : 0;
}

function TrackingContent() {
  const { t } = useTranslation();
  const searchParams = useSearchParams();
  const initialTicket = searchParams.get("ticket") ?? "";
  const shopSlug = searchParams.get("shop") ?? "";

  const [ticket, setTicket] = useState(initialTicket);
  const [loading, setLoading] = useState(false);
  const [submittingQuote, setSubmittingQuote] = useState(false);
  const [quoteNote, setQuoteNote] = useState("");
  const [result, setResult] = useState<TrackResult | null>(null);
  const [shop, setShop] = useState<{ name?: string; phone?: string; address?: string } | null>(null);
  const [notFound, setNotFound] = useState(false);

  // White-label shop branding lookup when opened via /tracking?shop=<slug>
  useEffect(() => {
    if (!shopSlug) return;
    let active = true;
    fetch(`/api/tracking/shop/${encodeURIComponent(shopSlug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d?.shop) setShop(d.shop);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [shopSlug]);

  const lookup = useCallback(async (code: string) => {
    const trimmed = code.trim();
    if (!trimmed) return;
    setLoading(true);
    setNotFound(false);
    setResult(null);
    try {
      const res = await fetch(`/api/tracking/${encodeURIComponent(trimmed)}`);
      if (!res.ok) {
        setNotFound(true);
        return;
      }
      const d = await res.json();
      setResult(d.repair);
      setShop(d.shop ?? null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialTicket) return;
    let active = true;
    const trimmed = initialTicket.trim();
    if (!trimmed) return;
    fetch(`/api/tracking/${encodeURIComponent(trimmed)}`)
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setNotFound(true);
          return;
        }
        const d = await res.json();
        if (!active) return;
        setResult(d.repair);
        setShop(d.shop ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [initialTicket]);

  function handleTrack(e: React.FormEvent) {
    e.preventDefault();
    lookup(ticket);
  }

  async function respondToQuote(decision: "APPROVED" | "REJECTED") {
    if (!result) return;
    setSubmittingQuote(true);
    try {
      const res = await fetch(`/api/tracking/${encodeURIComponent(result.ticketNumber)}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note: quoteNote.trim() || undefined }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("common.saved"));
      setQuoteNote("");
      lookup(result.ticketNumber);
    } finally {
      setSubmittingQuote(false);
    }
  }

  const paid = result ? Math.max(result.paidAmount ?? 0, result.deposit ?? 0) : 0;
  const bill = result ? result.finalCost || result.estimatedCost : 0;
  const balance = Math.max(0, bill - paid);
  const canRespondQuote =
    result &&
    bill > 0 &&
    (result.status === "DIAGNOSED" ||
      result.status === "WAITING_APPROVAL" ||
      result.quoteStatus === "PENDING" ||
      result.quoteStatus === "PENDING_APPROVAL") &&
    result.quoteStatus !== "APPROVED" &&
    result.quoteStatus !== "REJECTED";

  const activeStep = result ? stepIndexFor(result.status) : 0;
  const warrantyDays = Number(result?.warrantyDays ?? 0);
  const warrantyEnd =
    result && warrantyDays > 0 && (result.status === "READY" || result.status === "DELIVERED")
      ? new Date(new Date(result.returnedAt ?? result.updatedAt ?? result.createdAt).getTime() + warrantyDays * 24 * 3600 * 1000)
      : null;
  const warrantyActive = warrantyEnd ? warrantyEnd.getTime() >= Date.now() : false;

  const shopPhoneClean = String(shop?.phone ?? "").replace(/[^\d+]/g, "").replace(/^\+/, "").replace(/^0/, "213");
  const shopWaHref =
    shopPhoneClean && result
      ? `https://wa.me/${shopPhoneClean}?text=${encodeURIComponent(`${t("repairs.ticket")}: ${result.ticketNumber}`)}`
      : null;

  return (
    <div className="min-h-screen bg-gradient-to-b from-primary/5 via-background to-background">
      <header className="mx-auto flex max-w-3xl items-center justify-between p-4">
        <Link href="/" className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Smartphone className="size-5" />
          </span>
          <span className="font-bold">{shop?.name || t("app.name")}</span>
        </Link>
        <div className="flex items-center gap-1">
          <LanguageSwitcher />
          <ThemeToggle />
          <Link href="/login">
            <Button size="sm" variant="outline" className="ms-2">{t("landing.login")}</Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-16">
        <div className="py-10 text-center">
          <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <PackageSearch className="size-7" />
          </span>
          <h1 className="mt-4 text-3xl font-extrabold">{t("repairs.trackTitle")}</h1>
          <p className="mt-2 text-muted-foreground">{t("repairs.trackDesc")}</p>
        </div>

        <Card>
          <CardContent className="pt-6">
            <form onSubmit={handleTrack} className="flex gap-2">
              <Input
                value={ticket}
                onChange={(e) => setTicket(e.target.value)}
                placeholder={t("repairs.trackPlaceholder")}
                dir="ltr"
                className="font-mono"
              />
              <Button type="submit" disabled={loading}>
                {loading ? t("common.loading") : t("repairs.trackBtn")}
              </Button>
            </form>
          </CardContent>
        </Card>

        {notFound && (
          <Card className="mt-4 border-destructive/40">
            <CardContent className="pt-6 text-center text-destructive">{t("repairs.notFound")}</CardContent>
          </Card>
        )}

        {result && (
          <Card className="mt-4">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="font-mono" dir="ltr">{result.ticketNumber}</CardTitle>
                <div className="flex flex-wrap items-center gap-2">
                  <RepairStatusBadge status={result.status} />
                  {result.quoteStatus === "APPROVED" && <Badge variant="success">{t("quote.APPROVED")}</Badge>}
                  {result.quoteStatus === "REJECTED" && <Badge variant="destructive">{t("quote.REJECTED")}</Badge>}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              {/* Visual 5-step repair progress stepper */}
              {result.status !== "CANCELLED" && (
                <div className="grid grid-cols-5 gap-1.5">
                  {PROGRESS_STEPS.map((st, idx) => {
                    const done = idx <= activeStep;
                    return (
                      <div key={st} className="flex flex-col items-center gap-1.5 text-center">
                        <div className={`h-2 w-full rounded-full transition-colors ${done ? "bg-primary" : "bg-muted"}`} />
                        <span className={`text-[10px] leading-tight ${done ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                          {t(`status.${st}`)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {canRespondQuote && (
                <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
                  <p className="font-semibold text-sm">{t("quote.pendingTitle")}</p>
                  {result.diagnosis && <p className="text-xs text-muted-foreground">{result.diagnosis}</p>}
                  <p className="text-base font-bold text-primary">
                    {t("repairs.estimatedCost")}: {formatCurrency(bill)}
                  </p>
                  <Input
                    value={quoteNote}
                    onChange={(e) => setQuoteNote(e.target.value)}
                    placeholder={`${t("common.notes")} (${t("common.optional")})`}
                    maxLength={250}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => respondToQuote("APPROVED")} disabled={submittingQuote}>
                      <CheckCircle2 className="size-4" />
                      {t("quote.approveBtn")}
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => respondToQuote("REJECTED")} disabled={submittingQuote}>
                      <XCircle className="size-4" />
                      {t("quote.rejectBtn")}
                    </Button>
                  </div>
                </div>
              )}

              {warrantyEnd && (
                <div className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-sm ${warrantyActive ? "border-emerald-500/40 bg-emerald-500/5" : "border-muted bg-muted/30"}`}>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className={`size-5 ${warrantyActive ? "text-emerald-600" : "text-muted-foreground"}`} />
                    <div>
                      <p className="font-semibold text-xs">{t("tracking.warrantyCertificate")} ({warrantyDays} {t("common.days")})</p>
                      <p className="text-xs text-muted-foreground">
                        {t("tracking.validUntil")}: {formatDate(warrantyEnd.toISOString())}
                      </p>
                    </div>
                  </div>
                  <Badge variant={warrantyActive ? "success" : "secondary"}>
                    {warrantyActive ? t("tracking.warrantyActive") : t("tracking.warrantyExpired")}
                  </Badge>
                </div>
              )}

              <div className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-muted-foreground">{t("repairs.device")}</p>
                  <p className="font-semibold">{t(`device.${result.deviceType}`)} — {result.brand} {result.model}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t("repairs.createdAt")}</p>
                  <p className="font-semibold">{formatDateTime(result.createdAt)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t("common.total")}</p>
                  <p className="font-semibold">{formatCurrency(bill)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t("repairs.balance")}</p>
                  <p className="font-semibold text-primary">{formatCurrency(balance)}</p>
                </div>
                {warrantyDays > 0 && !warrantyEnd && (
                  <div>
                    <p className="text-muted-foreground">{t("repairs.warrantyDays")}</p>
                    <p className="font-semibold">{warrantyDays} {t("common.days")}</p>
                  </div>
                )}
              </div>
              <div>
                <p className="mb-2 text-sm font-medium">{t("repairs.timeline")}</p>
                <ol className="relative space-y-3 border-s ps-4">
                  {result.history.map((h) => (
                    <li key={h.id} className="relative">
                      <span className="absolute -start-[21px] top-1 size-2.5 rounded-full bg-primary" />
                      <RepairStatusBadge status={h.toStatus} />
                      <p className="mt-0.5 text-xs text-muted-foreground">{formatDateTime(h.createdAt)}</p>
                    </li>
                  ))}
                </ol>
              </div>
              {(shop?.phone || shop?.address) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
                  <div>
                    {shop.name && <p className="font-semibold text-foreground">{shop.name}</p>}
                    {shop.address && <p>{shop.address}</p>}
                    {shop.phone && <p dir="ltr">{shop.phone}</p>}
                  </div>
                  {shopWaHref && (
                    <a href={shopWaHref} target="_blank" rel="noreferrer">
                      <Button size="sm" variant="outline">
                        <MessageCircle className="size-4 text-emerald-600" />
                        WhatsApp
                      </Button>
                    </a>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}

export default function TrackingPage() {
  return (
    <Suspense>
      <TrackingContent />
    </Suspense>
  );
}
