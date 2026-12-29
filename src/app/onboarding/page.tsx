"use client";

import { CheckCircle2, Smartphone, Store } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { useTranslation } from "@/hooks/use-translation";
import {
  BUSINESS_VERTICAL_LIST,
  type BusinessTypeCode,
} from "@/lib/business-verticals";
import { SAAS_PLAN_LIST, type PlanCode } from "@/lib/saas-plans";
import { formatCurrency } from "@/lib/utils";

export default function OnboardingPage() {
  const { t, language } = useTranslation();
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<{ slug: string; name: string; trackingPath: string } | null>(null);

  const [form, setForm] = useState({
    ownerName: "",
    email: "",
    password: "",
    shopName: "",
    businessTypeCode: "phone_repair" as BusinessTypeCode,
    phone: "",
    city: "",
    address: "",
    taxId: "",
    planCode: "PRO" as PlanCode,
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(t("saas.onboardingSuccess"));
      setCreated({
        slug: d.tenant.slug,
        name: d.tenant.name,
        trackingPath: d.trackingPath,
      });
    } finally {
      setSubmitting(false);
    }
  }

  const lang = (language as "ar" | "fr" | "en") || "ar";

  return (
    <div className="min-h-screen bg-gradient-to-b from-primary/5 via-background to-background">
      <header className="mx-auto flex max-w-4xl items-center justify-between p-4">
        <Link href="/" className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Smartphone className="size-5" />
          </span>
          <span className="font-bold">{t("app.name")}</span>
        </Link>
        <div className="flex items-center gap-1">
          <LanguageSwitcher />
          <ThemeToggle />
          <Link href="/login">
            <Button size="sm" variant="outline" className="ms-2">
              {t("landing.login")}
            </Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8">
        {created ? (
          <Card className="border-emerald-500/40">
            <CardHeader className="text-center">
              <CheckCircle2 className="mx-auto size-12 text-emerald-600" />
              <CardTitle className="mt-2">{t("saas.onboardingSuccess")}</CardTitle>
              <CardDescription>{created.name}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-center">
              <div className="rounded-lg border bg-muted/30 p-3 text-xs">
                <p className="text-muted-foreground">{t("saas.whiteLabelTracking")}</p>
                <p className="mt-1 font-mono font-semibold text-primary" dir="ltr">
                  {created.trackingPath}
                </p>
              </div>
              <div className="flex justify-center gap-3">
                <Link href="/login">
                  <Button>{t("landing.login")}</Button>
                </Link>
                <Link href={`/shop/${created.slug}`}>
                  <Button variant="outline">{t("saas.storefront")}</Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Store className="size-5 text-primary" />
                {t("saas.onboardingTitle")}
              </CardTitle>
              <CardDescription>{t("saas.onboardingSubtitle")}</CardDescription>
              <div className="mt-3 flex gap-2">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className={`h-1.5 flex-1 rounded-full ${step >= n ? "bg-primary" : "bg-muted"}`}
                  />
                ))}
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-4">
                {step === 1 && (
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <Label>{t("common.name")} *</Label>
                      <Input
                        value={form.ownerName}
                        onChange={(e) => setForm((f) => ({ ...f, ownerName: e.target.value }))}
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>{t("common.email")} *</Label>
                      <Input
                        type="email"
                        dir="ltr"
                        value={form.email}
                        onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>{t("auth.password")} *</Label>
                      <Input
                        type="password"
                        minLength={6}
                        value={form.password}
                        onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                        required
                      />
                    </div>
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        onClick={() => {
                          if (!form.ownerName.trim() || !form.email.includes("@") || form.password.length < 6) {
                            toast.error(t("common.error"));
                            return;
                          }
                          setStep(2);
                        }}
                      >
                        {t("common.next")}
                      </Button>
                    </div>
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <Label>{t("erp.businessType")} *</Label>
                      <div className="grid gap-2 sm:grid-cols-3">
                        {BUSINESS_VERTICAL_LIST.map((v) => {
                          const selected = form.businessTypeCode === v.code;
                          return (
                            <button
                              key={v.code}
                              type="button"
                              onClick={() => setForm((f) => ({ ...f, businessTypeCode: v.code }))}
                              className={`rounded-xl border p-2.5 text-start transition-[border-color,background-color] duration-150 ${
                                selected
                                  ? "border-primary bg-primary/5 ring-1 ring-primary"
                                  : "hover:bg-muted/40"
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className="size-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: v.accentColor }}
                                />
                                <span className="text-xs font-bold leading-snug">
                                  {v.label[lang] ?? v.label.ar}
                                </span>
                              </div>
                              <p className="mt-1 text-[10px] text-muted-foreground line-clamp-2">
                                {v.description[lang] ?? v.description.ar}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label>{t("settings.shopName")} *</Label>
                        <Input
                          value={form.shopName}
                          onChange={(e) => setForm((f) => ({ ...f, shopName: e.target.value }))}
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>{t("common.phone")}</Label>
                        <Input
                          value={form.phone}
                          onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                          dir="ltr"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>{t("common.city")}</Label>
                        <Input value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} />
                      </div>
                      <div className="space-y-1">
                        <Label>{t("settings.taxId")}</Label>
                        <Input
                          value={form.taxId}
                          onChange={(e) => setForm((f) => ({ ...f, taxId: e.target.value }))}
                          dir="ltr"
                          placeholder="RC / NIF / AI"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label>{t("common.address")}</Label>
                      <Input value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
                    </div>
                    <div className="flex justify-between">
                      <Button type="button" variant="outline" onClick={() => setStep(1)}>
                        {t("common.back")}
                      </Button>
                      <Button
                        type="button"
                        onClick={() => {
                          if (!form.shopName.trim()) {
                            toast.error(t("common.error"));
                            return;
                          }
                          setStep(3);
                        }}
                      >
                        {t("common.next")}
                      </Button>
                    </div>
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-3">
                      {SAAS_PLAN_LIST.map((p) => {
                        const selected = form.planCode === p.code;
                        return (
                          <button
                            key={p.code}
                            type="button"
                            onClick={() => setForm((f) => ({ ...f, planCode: p.code }))}
                            className={`rounded-xl border p-3 text-start transition-colors ${
                              selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/40"
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-bold">
                                {p.tier} <span className="text-xs text-muted-foreground">({p.code})</span>
                              </span>
                              {p.code === "PRO" && <Badge variant="info">14d</Badge>}
                            </div>
                            <p className="mt-1 text-sm font-extrabold text-primary">
                              {p.monthlyPriceDzd === 0 ? t("saas.free") : `${formatCurrency(p.monthlyPriceDzd)}/${t("saas.month")}`}
                            </p>
                            <p className="mt-1 text-[11px] text-muted-foreground">
                              {t("saas.branches")}: {p.maxBranches ?? "∞"} · {t("nav.users")}: {p.maxUsers ?? "∞"}
                            </p>
                            {p.aiAssistant && (
                              <Badge variant="success" className="mt-1.5 text-[10px]">
                                AI + Multi-Branch
                              </Badge>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex justify-between">
                      <Button type="button" variant="outline" onClick={() => setStep(2)}>
                        {t("common.back")}
                      </Button>
                      <Button type="submit" disabled={submitting}>
                        {submitting ? t("common.loading") : t("saas.launchShop")}
                      </Button>
                    </div>
                  </div>
                )}
              </form>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}
