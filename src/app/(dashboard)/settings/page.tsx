"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Database, MonitorSmartphone, ShieldCheck, Store, Upload, UserRound } from "lucide-react";
import { useSession } from "next-auth/react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BusinessConfigPanel } from "@/components/erp/business-config-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/misc";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { LANGUAGES } from "@/lib/constants";
import { formatDateTime } from "@/lib/utils";

export default function SettingsPage() {
  const { t, language, setLanguage } = useTranslation();
  const canManageShop = usePermission("settings.manage");
  const { data: session, update } = useSession();
  const { theme, setTheme } = useTheme();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState("profile");

  const [name, setName] = useState(session?.user?.name ?? "");
  const [phone, setPhone] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const [twoFA, setTwoFA] = useState<{ enabled: boolean } | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  const [disablePassword, setDisablePassword] = useState("");
  const [qr, setQr] = useState("");
  const [manualSecret, setManualSecret] = useState("");
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  const [shopForm, setShopForm] = useState({
    shop_name: "",
    shop_phone: "",
    shop_address: "",
    shop_email: "",
    shop_tax_id: "",
    currency: "DZD",
    default_tax_rate: "0",
    ticket_prefix: "REP",
    invoice_prefix: "INV",
    default_branch: "Main",
    allow_credit_delivery: "false",
    warranty_terms: "",
    receipt_footer: "",
    allow_public_registration: "false",
  });

  // Load current user profile (name + phone + 2FA status)
  useEffect(() => {
    fetch("/api/users/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user) {
          setName(d.user.name ?? "");
          setPhone(d.user.phone ?? "");
          setTwoFA({ enabled: Boolean(d.user.twoFactorEnabled) });
        }
      })
      .catch(() => {});
  }, []);

  // Load shop settings for admin
  useEffect(() => {
    if (!canManageShop) return;
    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.settings) setShopForm((prev) => ({ ...prev, ...d.settings }));
      })
      .catch(() => {});
  }, [canManageShop]);

  const { data: sessionsData } = useQuery({
    queryKey: ["sessions"],
    queryFn: async () => (await fetch("/api/sessions")).json(),
    enabled: tab === "sessions",
  });

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/users/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, phone }),
    });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    await update?.({ name });
    toast.success(t("common.saved"));
  }

  async function saveShop(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(shopForm),
    });
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    toast.success(t("common.saved"));
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/users/me/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    setCurrentPassword("");
    setNewPassword("");
    toast.success(t("common.saved"));
  }

  async function start2FASetup() {
    const res = await fetch("/api/2fa/setup", { method: "POST" });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    setQr(d.qr);
    setManualSecret(d.secret ?? "");
    setRecoveryCodes([]);
    setSetupOpen(true);
  }

  async function confirm2FA(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/2fa/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Invalid code" });
      return;
    }
    setCode("");
    setTwoFA({ enabled: true });
    if (Array.isArray(d.recoveryCodes)) {
      setRecoveryCodes(d.recoveryCodes);
    } else {
      setSetupOpen(false);
    }
    toast.success(t("common.saved"));
  }

  async function disable2FA(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/2fa/disable", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: disablePassword }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    setDisablePassword("");
    setDisableOpen(false);
    setTwoFA({ enabled: false });
    toast.success(t("common.saved"));
  }

  async function revokeSession(id: string) {
    const res = await fetch(`/api/sessions/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success(t("common.deleted"));
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
    }
  }

  async function revokeOtherSessions() {
    const res = await fetch("/api/sessions", { method: "DELETE" });
    if (res.ok) {
      toast.success(t("common.saved"));
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
    }
  }

  async function downloadBackup() {
    const res = await fetch("/api/backup");
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `phoneshop-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(t("common.success"));
  }

  const [restorePreview, setRestorePreview] = useState<{
    raw: Record<string, unknown>;
    exportedAt?: string;
    version?: string;
    counts: Record<string, number>;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);

  async function handleBackupFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as { exportedAt?: string; version?: string; data?: Record<string, unknown[]> };
      if (!parsed?.data || typeof parsed.data !== "object") {
        toast.error(t("common.error"), { description: "Invalid JSON backup file" });
        return;
      }
      const keys = ["settings", "customers", "suppliers", "products", "repairServices", "expenses", "tradeIns"];
      const counts: Record<string, number> = {};
      for (const k of keys) {
        counts[k] = Array.isArray(parsed.data[k]) ? parsed.data[k].length : 0;
      }
      setRestorePreview({ raw: parsed, exportedAt: parsed.exportedAt, version: parsed.version, counts });
    } catch {
      toast.error(t("common.error"), { description: "Invalid JSON file" });
    } finally {
      e.target.value = "";
    }
  }

  async function confirmRestore() {
    if (!restorePreview) return;
    setRestoring(true);
    try {
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(restorePreview.raw),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Restore failed" });
        return;
      }
      toast.success(t("settings.restoreSuccess"));
      setRestorePreview(null);
      queryClient.invalidateQueries();
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div>
      <PageHeader title={t("settings.title")} />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="profile">{t("settings.profile")}</TabsTrigger>
          <TabsTrigger value="security">{t("settings.security")}</TabsTrigger>
          <TabsTrigger value="sessions">{t("settings.sessions")}</TabsTrigger>
          <TabsTrigger value="preferences">{t("settings.preferences")}</TabsTrigger>
          {canManageShop && <TabsTrigger value="shop">{t("settings.shop")}</TabsTrigger>}
          {canManageShop && <TabsTrigger value="erp">{t("erp.tabTitle")}</TabsTrigger>}
        </TabsList>

        <TabsContent value="profile">
          <Card className="max-w-xl">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><UserRound className="size-4" />{t("settings.profile")}</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={saveProfile} className="space-y-3">
                <div className="space-y-1">
                  <Label>{t("common.email")}</Label>
                  <Input value={session?.user?.email ?? ""} disabled dir="ltr" />
                </div>
                <div className="space-y-1">
                  <Label>{t("common.name")}</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={session?.user?.name ?? ""} />
                </div>
                <div className="space-y-1">
                  <Label>{t("common.phone")}</Label>
                  <Input value={phone} onChange={(e) => setPhone(e.target.value)} dir="ltr" />
                </div>
                <Button type="submit">{t("settings.saveProfile")}</Button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="security">
          <div className="grid gap-4 max-w-xl">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4" />{t("settings.twoFactor")}</CardTitle>
                <CardDescription>{t("settings.twoFactorDesc")}</CardDescription>
              </CardHeader>
              <CardContent>
                {twoFA?.enabled ? (
                  <Button variant="destructive" onClick={() => setDisableOpen(true)}>{t("settings.disable2FA")}</Button>
                ) : (
                  <Button onClick={start2FASetup}>{t("settings.enable2FA")}</Button>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{t("settings.changePassword")}</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={changePassword} className="space-y-3">
                  <div className="space-y-1">
                    <Label>{t("settings.currentPassword")}</Label>
                    <Input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("settings.newPassword")}</Label>
                    <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={6} />
                  </div>
                  <Button type="submit">{t("common.save")}</Button>
                </form>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="sessions">
          <Card className="max-w-2xl">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2"><MonitorSmartphone className="size-4" />{t("settings.currentSessions")}</CardTitle>
              <Button size="sm" variant="outline" onClick={revokeOtherSessions}>{t("settings.revokeOthers")}</Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {(sessionsData?.sessions ?? []).map((s: { id: string; userAgent?: string; ip?: string; createdAt: string; revoked: boolean }) => {
                const isCurrent = s.id === sessionsData?.currentSessionId;
                return (
                  <div key={s.id} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate font-medium" dir="ltr">{s.userAgent ?? "Unknown device"}</p>
                        {isCurrent && <Badge variant="success">{t("settings.thisDevice")}</Badge>}
                        {s.revoked && <Badge variant="secondary">{t("settings.revoked")}</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground">{s.ip ?? ""} — {formatDateTime(s.createdAt)}</p>
                    </div>
                    {!s.revoked && !isCurrent && (
                      <Button size="sm" variant="outline" onClick={() => revokeSession(s.id)}>{t("settings.revoke")}</Button>
                    )}
                  </div>
                );
              })}
              {(!sessionsData?.sessions || sessionsData.sessions.length === 0) && (
                <p className="text-sm text-muted-foreground">{t("common.noResults")}</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="preferences">
          <Card className="max-w-xl">
            <CardHeader>
              <CardTitle>{t("settings.preferences")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1">
                <Label>{t("common.language")}</Label>
                <Select value={language} onChange={(e) => setLanguage(e.target.value)}>
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>{l.name}</option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("settings.theme")}</Label>
                <Select value={theme ?? "system"} onChange={(e) => setTheme(e.target.value)}>
                  <option value="light">{t("settings.themeLight")}</option>
                  <option value="dark">{t("settings.themeDark")}</option>
                  <option value="system">{t("settings.themeSystem")}</option>
                </Select>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {canManageShop && (
          <TabsContent value="shop">
            <div className="grid gap-4 max-w-2xl">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Store className="size-4" />{t("settings.shop")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <form onSubmit={saveShop} className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label>{t("settings.shopName")}</Label>
                      <Input value={shopForm.shop_name} onChange={(e) => setShopForm((f) => ({ ...f, shop_name: e.target.value }))} />
                    </div>
                    <div className="space-y-1">
                      <Label>{t("common.phone")}</Label>
                      <Input value={shopForm.shop_phone} onChange={(e) => setShopForm((f) => ({ ...f, shop_phone: e.target.value }))} dir="ltr" />
                    </div>
                    <div className="space-y-1">
                      <Label>{t("common.email")}</Label>
                      <Input value={shopForm.shop_email} onChange={(e) => setShopForm((f) => ({ ...f, shop_email: e.target.value }))} dir="ltr" />
                    </div>
                    <div className="space-y-1">
                      <Label>{t("settings.taxId")}</Label>
                      <Input value={shopForm.shop_tax_id} onChange={(e) => setShopForm((f) => ({ ...f, shop_tax_id: e.target.value }))} dir="ltr" placeholder="NIF / RC / AI" />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label>{t("common.address")}</Label>
                      <Input value={shopForm.shop_address} onChange={(e) => setShopForm((f) => ({ ...f, shop_address: e.target.value }))} />
                    </div>
                    <div className="space-y-1">
                      <Label>{t("settings.ticketPrefix")}</Label>
                      <Input value={shopForm.ticket_prefix} onChange={(e) => setShopForm((f) => ({ ...f, ticket_prefix: e.target.value }))} dir="ltr" />
                    </div>
                    <div className="space-y-1">
                      <Label>{t("settings.invoicePrefix")}</Label>
                      <Input value={shopForm.invoice_prefix} onChange={(e) => setShopForm((f) => ({ ...f, invoice_prefix: e.target.value }))} dir="ltr" />
                    </div>
                    <div className="space-y-1">
                      <Label>{t("common.tax")} (%)</Label>
                      <Input type="number" min="0" max="100" value={shopForm.default_tax_rate} onChange={(e) => setShopForm((f) => ({ ...f, default_tax_rate: e.target.value }))} />
                    </div>
                    <div className="space-y-1">
                      <Label>{t("settings.publicRegister")}</Label>
                      <Select
                        value={shopForm.allow_public_registration}
                        onChange={(e) => setShopForm((f) => ({ ...f, allow_public_registration: e.target.value }))}
                      >
                        <option value="false">{t("settings.disabled")}</option>
                        <option value="true">{t("settings.enabled")}</option>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>{t("repairs.branch")}</Label>
                      <Input
                        value={shopForm.default_branch}
                        onChange={(e) => setShopForm((f) => ({ ...f, default_branch: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>{t("delivery.allowUnpaidOverride")}</Label>
                      <Select
                        value={shopForm.allow_credit_delivery}
                        onChange={(e) => setShopForm((f) => ({ ...f, allow_credit_delivery: e.target.value }))}
                      >
                        <option value="false">{t("settings.disabled")}</option>
                        <option value="true">{t("settings.enabled")}</option>
                      </Select>
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label>{t("settings.warrantyTerms")}</Label>
                      <Textarea value={shopForm.warranty_terms} onChange={(e) => setShopForm((f) => ({ ...f, warranty_terms: e.target.value }))} rows={2} />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label>{t("settings.receiptFooter")}</Label>
                      <Input value={shopForm.receipt_footer} onChange={(e) => setShopForm((f) => ({ ...f, receipt_footer: e.target.value }))} />
                    </div>
                    <div className="sm:col-span-2">
                      <Button type="submit">{t("common.save")}</Button>
                    </div>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Database className="size-4" />{t("settings.backup")}</CardTitle>
                  <CardDescription>{t("settings.backupDesc")}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={downloadBackup}>
                    <Database className="size-4" />
                    {t("settings.downloadBackup")}
                  </Button>
                  <label className="inline-flex h-10 items-center gap-2 rounded-lg border bg-background px-4 text-sm font-medium hover:bg-accent cursor-pointer">
                    <Upload className="size-4" />
                    {t("settings.restoreBackup")}
                    <input type="file" accept=".json,application/json" className="hidden" onChange={handleBackupFile} />
                  </label>
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        )}
        {canManageShop && (
          <TabsContent value="erp">
            <BusinessConfigPanel />
          </TabsContent>
        )}
      </Tabs>

      {/* Restore Backup confirmation dialog */}
      <Dialog open={!!restorePreview} onOpenChange={(o) => !o && setRestorePreview(null)}>
        <DialogHeader>
          <DialogTitle>{t("settings.restoreBackup")}</DialogTitle>
        </DialogHeader>
        {restorePreview && (
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">{t("settings.restoreDesc")}</p>
            <div className="rounded-lg bg-muted/50 p-3 text-xs space-y-1">
              {restorePreview.exportedAt && (
                <p>{t("common.date")}: <strong>{formatDateTime(restorePreview.exportedAt)}</strong></p>
              )}
              {restorePreview.version && <p>Version: <strong>{restorePreview.version}</strong></p>}
              <div className="grid grid-cols-2 gap-1 pt-2 border-t">
                {Object.entries(restorePreview.counts).map(([k, v]) => (
                  <div key={k} className="flex justify-between">
                    <span className="text-muted-foreground">{k}</span>
                    <span className="font-mono font-bold">{v}</span>
                  </div>
                ))}
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRestorePreview(null)}>{t("common.cancel")}</Button>
              <Button type="button" onClick={confirmRestore} disabled={restoring}>
                {restoring ? t("common.loading") : t("settings.restoreBackup")}
              </Button>
            </DialogFooter>
          </div>
        )}
      </Dialog>

      {/* 2FA Setup + Recovery codes dialog */}
      <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
        <DialogHeader>
          <DialogTitle>{t("settings.enable2FA")}</DialogTitle>
        </DialogHeader>
        {recoveryCodes.length > 0 ? (
          <div className="space-y-3">
            <p className="text-sm font-medium text-amber-600">{t("settings.saveRecoveryCodes")}</p>
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-3 font-mono text-sm" dir="ltr">
              {recoveryCodes.map((c) => (
                <div key={c} className="rounded bg-background px-2 py-1 text-center">{c}</div>
              ))}
            </div>
            <DialogFooter>
              <Button onClick={() => setSetupOpen(false)}>{t("common.close")}</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{t("settings.scanQR")}</p>
            {qr && <img src={qr} alt="2FA QR" className="mx-auto size-48 rounded-lg border" />}
            {manualSecret && (
              <p className="rounded bg-muted p-2 text-center font-mono text-xs break-all" dir="ltr">{manualSecret}</p>
            )}
            <form onSubmit={confirm2FA} className="space-y-3">
              <div className="space-y-1">
                <Label>{t("settings.enterCode")}</Label>
                <Input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={8} dir="ltr" className="text-center font-mono text-lg tracking-widest" required />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setSetupOpen(false)}>{t("common.cancel")}</Button>
                <Button type="submit">{t("settings.confirm")}</Button>
              </DialogFooter>
            </form>
          </div>
        )}
      </Dialog>

      {/* Disable 2FA password confirmation dialog */}
      <Dialog open={disableOpen} onOpenChange={setDisableOpen}>
        <DialogHeader>
          <DialogTitle>{t("settings.disable2FA")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={disable2FA} className="space-y-3">
          <div className="space-y-1">
            <Label>{t("settings.currentPassword")} *</Label>
            <Input type="password" value={disablePassword} onChange={(e) => setDisablePassword(e.target.value)} required />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDisableOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit" variant="destructive">{t("settings.disable2FA")}</Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
}
