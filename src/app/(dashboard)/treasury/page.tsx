"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Landmark, Plus, Printer, Wallet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";
import { PageHeader, Skeleton } from "@/components/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePermission } from "@/hooks/use-permission";
import { useShopSettings } from "@/hooks/use-shop-settings";
import { useTranslation } from "@/hooks/use-translation";
import { amountToWordsAr, amountToWordsFr } from "@/lib/algerian-invoice";
import { formatCurrency, formatDateTime } from "@/lib/utils";

interface RegisterRow {
  id: string;
  name: string;
  type: string;
  branchName: string;
  currentBalance: number;
}

interface CashTxRow {
  id: string;
  type: string;
  direction: string;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  reference?: string | null;
  notes?: string | null;
  createdAt: string;
  register?: { name: string; type: string };
  user?: { name: string };
}

export default function TreasuryPage() {
  const { t, language } = useTranslation();
  const shop = useShopSettings();
  const qc = useQueryClient();
  const canManage = usePermission("treasury.manage");

  const [regOpen, setRegOpen] = useState(false);
  const [txOpen, setTxOpen] = useState(false);
  const [voucherTx, setVoucherTx] = useState<CashTxRow | null>(null);

  const [regForm, setRegForm] = useState({ name: "", type: "SAFE", branchName: "Main", openingBalance: "0" });
  const [txForm, setTxForm] = useState({
    registerId: "",
    toRegisterId: "",
    type: "DEPOSIT",
    amount: "",
    reference: "",
    notes: "",
  });

  const { data, isLoading } = useQuery({
    queryKey: ["treasury"],
    queryFn: async () => {
      const res = await fetch("/api/treasury");
      if (!res.ok) throw new Error("Failed");
      return (await res.json()) as {
        registers: RegisterRow[];
        transactions: CashTxRow[];
        summary: {
          totalLiquidity: number;
          totalBilledRevenue: number;
          totalCashInflow: number;
          totalCashOutflow: number;
          netCashflow: number;
          totalExpenses30d: number;
          totalCogs: number | null;
          accountingNetProfit: number | null;
          canViewProfits: boolean;
        };
      };
    },
  });

  const createRegister = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/treasury", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_register",
          ...regForm,
          openingBalance: Number(regForm.openingBalance) || 0,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Failed");
      return d;
    },
    onSuccess: () => {
      toast.success(t("common.saved"));
      setRegOpen(false);
      setRegForm({ name: "", type: "SAFE", branchName: "Main", openingBalance: "0" });
      qc.invalidateQueries({ queryKey: ["treasury"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const createTx = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/treasury", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "transaction",
          ...txForm,
          registerId: txForm.registerId || data?.registers[0]?.id || "",
          amount: Number(txForm.amount) || 0,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Failed");
      return d;
    },
    onSuccess: () => {
      toast.success(t("common.saved"));
      setTxOpen(false);
      setTxForm({ registerId: "", toRegisterId: "", type: "DEPOSIT", amount: "", reference: "", notes: "" });
      qc.invalidateQueries({ queryKey: ["treasury"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const registers = data?.registers ?? [];
  const transactions = data?.transactions ?? [];
  const summary = data?.summary;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("treasury.title")}
        description={t("treasury.subtitle")}
        action={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setRegOpen(true)}>
                <Plus className="size-4 me-1" />
                {t("treasury.newRegister")}
              </Button>
              <Button onClick={() => setTxOpen(true)}>
                <ArrowLeftRight className="size-4 me-1" />
                {t("treasury.newTransaction")}
              </Button>
            </div>
          ) : undefined
        }
      />

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <>
          {/* Clear Financial Separation KPIs */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">{t("treasury.totalBalance")}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-extrabold text-primary">{formatCurrency(summary?.totalLiquidity ?? 0)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">{t("nav.sales")} (30d)</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-extrabold">{formatCurrency(summary?.totalBilledRevenue ?? 0)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">{t("treasury.netCashflow")} (30d)</CardTitle>
              </CardHeader>
              <CardContent>
                <p className={`text-2xl font-extrabold ${(summary?.netCashflow ?? 0) >= 0 ? "text-emerald-600" : "text-destructive"}`}>
                  {formatCurrency(summary?.netCashflow ?? 0)}
                </p>
              </CardContent>
            </Card>
            {summary?.canViewProfits && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground">{t("treasury.accountingProfit")} (30d)</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className={`text-2xl font-extrabold ${(summary?.accountingNetProfit ?? 0) >= 0 ? "text-emerald-600" : "text-destructive"}`}>
                    {formatCurrency(summary?.accountingNetProfit ?? 0)}
                  </p>
                </CardContent>
              </Card>
            )}
          </div>

          {/* Registers / Safes */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {registers.map((reg) => (
              <Card key={reg.id} className="border-primary/15">
                <CardContent className="flex items-center justify-between p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      {reg.type === "POS" ? <Wallet className="size-5" /> : <Landmark className="size-5" />}
                    </span>
                    <div>
                      <p className="font-bold text-sm">{reg.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {reg.branchName} · <Badge variant="secondary" className="text-[10px]">{reg.type}</Badge>
                      </p>
                    </div>
                  </div>
                  <p className="font-extrabold text-base">{formatCurrency(reg.currentBalance)}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Immutable Cash Ledger */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("treasury.title")}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("common.date")}</TableHead>
                    <TableHead>{t("common.reference")}</TableHead>
                    <TableHead>{t("common.name")}</TableHead>
                    <TableHead>{t("common.type")}</TableHead>
                    <TableHead>{t("common.amount")}</TableHead>
                    <TableHead>{t("common.notes")}</TableHead>
                    <TableHead className="text-end">{t("common.actions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {transactions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                        {t("common.noData")}
                      </TableCell>
                    </TableRow>
                  ) : (
                    transactions.map((tx) => (
                      <TableRow key={tx.id}>
                        <TableCell className="text-xs tabular-nums">{formatDateTime(tx.createdAt)}</TableCell>
                        <TableCell className="font-mono text-xs" dir="ltr">{tx.reference ?? "—"}</TableCell>
                        <TableCell className="text-sm font-medium">{tx.register?.name ?? "—"}</TableCell>
                        <TableCell>
                          <Badge variant={tx.direction === "IN" ? "success" : "warning"} className="gap-1">
                            {tx.direction === "IN" ? <ArrowDownLeft className="size-3" /> : <ArrowUpRight className="size-3" />}
                            {tx.type}
                          </Badge>
                        </TableCell>
                        <TableCell className={`font-bold tabular-nums ${tx.direction === "IN" ? "text-emerald-600" : "text-destructive"}`}>
                          {tx.direction === "IN" ? "+" : "-"}
                          {formatCurrency(tx.amount)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{tx.notes ?? "—"}</TableCell>
                        <TableCell className="text-end">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            title={
                              tx.direction === "IN"
                                ? language === "ar"
                                  ? "طباعة سند قبض"
                                  : "Print Receipt Voucher"
                                : language === "ar"
                                  ? "طباعة سند دفع"
                                  : "Print Payment Voucher"
                            }
                            onClick={() => setVoucherTx(tx)}
                          >
                            <Printer className="size-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}

      {/* New Register Dialog */}
      <Dialog open={regOpen} onOpenChange={setRegOpen}>
        <DialogHeader>
          <DialogTitle>{t("treasury.newRegister")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>{t("common.name")} *</Label>
            <Input value={regForm.name} onChange={(e) => setRegForm((f) => ({ ...f, name: e.target.value }))} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>{t("common.type")}</Label>
              <Select value={regForm.type} onChange={(e) => setRegForm((f) => ({ ...f, type: e.target.value }))}>
                <option value="POS">POS</option>
                <option value="SAFE">SAFE</option>
                <option value="BANK">BANK / CCP</option>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{t("common.amount")}</Label>
              <Input
                type="number"
                min="0"
                value={regForm.openingBalance}
                onChange={(e) => setRegForm((f) => ({ ...f, openingBalance: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRegOpen(false)}>{t("common.cancel")}</Button>
            <Button onClick={() => createRegister.mutate()} disabled={!regForm.name.trim() || createRegister.isPending}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </div>
      </Dialog>

      {/* New Transaction Dialog */}
      <Dialog open={txOpen} onOpenChange={setTxOpen}>
        <DialogHeader>
          <DialogTitle>{t("treasury.newTransaction")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>{t("treasury.title")}</Label>
              <Select
                value={txForm.registerId || registers[0]?.id || ""}
                onChange={(e) => setTxForm((f) => ({ ...f, registerId: e.target.value }))}
              >
                {registers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({formatCurrency(r.currentBalance)})
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{t("common.type")}</Label>
              <Select value={txForm.type} onChange={(e) => setTxForm((f) => ({ ...f, type: e.target.value }))}>
                <option value="DEPOSIT">{t("treasury.inflow")}</option>
                <option value="WITHDRAWAL">{t("treasury.outflow")}</option>
                <option value="TRANSFER">TRANSFER</option>
              </Select>
            </div>
          </div>
          {txForm.type === "TRANSFER" && (
            <div className="space-y-1">
              <Label>{t("transfers.toBranch")}</Label>
              <Select value={txForm.toRegisterId} onChange={(e) => setTxForm((f) => ({ ...f, toRegisterId: e.target.value }))}>
                <option value="">—</option>
                {registers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>{t("common.amount")} *</Label>
              <Input
                type="number"
                min="1"
                value={txForm.amount}
                onChange={(e) => setTxForm((f) => ({ ...f, amount: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <Label>{t("common.reference")}</Label>
              <Input value={txForm.reference} onChange={(e) => setTxForm((f) => ({ ...f, reference: e.target.value }))} />
            </div>
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")}</Label>
            <Input value={txForm.notes} onChange={(e) => setTxForm((f) => ({ ...f, notes: e.target.value }))} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTxOpen(false)}>{t("common.cancel")}</Button>
            <Button onClick={() => createTx.mutate()} disabled={!txForm.amount || createTx.isPending}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </div>
      </Dialog>

      {/* Printable Receipt / Payment Voucher Dialog */}
      <Dialog open={!!voucherTx} onOpenChange={(o) => !o && setVoucherTx(null)} className="max-w-xl">
        {voucherTx && (() => {
          const isTransfer = voucherTx.type === "TRANSFER";
          const isIn = voucherTx.direction === "IN";
          const voucherTitle = isTransfer
            ? language === "ar"
              ? "سند تحويل خزينة"
              : language === "fr"
                ? "BON DE TRANSFERT DE CAISSE"
                : "TREASURY TRANSFER VOUCHER"
            : isIn
              ? language === "ar"
                ? "سند قبض"
                : language === "fr"
                  ? "REÇU D'ENCAISSEMENT"
                  : "CASH RECEIPT VOUCHER"
              : language === "ar"
                ? "سند دفع"
                : language === "fr"
                  ? "BON DE DÉCAISSEMENT"
                  : "CASH PAYMENT VOUCHER";
          const voucherRef = voucherTx.reference?.trim() || `VCH-${voucherTx.id.slice(-8).toUpperCase()}`;
          return (
            <div className="space-y-4">
              <div className="space-y-4 rounded-xl border bg-background p-5 print:border-0 print:p-0">
                <div className="flex items-start justify-between gap-4 border-b pb-4">
                  <div>
                    <h3 className="text-base font-extrabold tracking-tight">{shop.shopName || "PhoneShop Pro"}</h3>
                    {shop.settings?.shop_address && (
                      <p className="text-xs text-muted-foreground">{shop.settings.shop_address}</p>
                    )}
                    {shop.settings?.shop_phone && (
                      <p className="text-xs text-muted-foreground" dir="ltr">
                        {shop.settings.shop_phone}
                      </p>
                    )}
                  </div>
                  <div className="text-end">
                    <p className={`text-sm font-extrabold ${isIn ? "text-emerald-600" : "text-primary"}`}>
                      {voucherTitle}
                    </p>
                    <p className="font-mono text-xs font-bold" dir="ltr">
                      {voucherRef}
                    </p>
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      {formatDateTime(voucherTx.createdAt)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 rounded-lg bg-muted/40 p-3 text-xs">
                  <div>
                    <p className="text-muted-foreground">
                      {language === "ar" ? "الصندوق / الخزينة" : language === "fr" ? "Caisse / Compte" : "Register"}
                    </p>
                    <p className="font-semibold text-foreground">
                      {voucherTx.register?.name ?? "—"} ({voucherTx.register?.type ?? "POS"})
                    </p>
                  </div>
                  <div className="text-end">
                    <p className="text-muted-foreground">
                      {language === "ar" ? "نوع العملية" : language === "fr" ? "Opération" : "Operation"}
                    </p>
                    <p className="font-semibold text-foreground">
                      {voucherTx.type} ({voucherTx.direction})
                    </p>
                  </div>
                </div>

                <div className="rounded-lg border p-4 text-center">
                  <p className="text-xs text-muted-foreground">{t("common.amount")}</p>
                  <p className={`mt-1 text-2xl font-extrabold tabular-nums ${isIn ? "text-emerald-600" : "text-destructive"}`}>
                    {isIn ? "+" : "-"}
                    {formatCurrency(voucherTx.amount)}
                  </p>
                  <p className="mt-2 text-xs font-medium text-foreground">
                    {language === "ar" ? amountToWordsAr(voucherTx.amount) : amountToWordsFr(voucherTx.amount)}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground border-y py-2.5">
                  <div>
                    {language === "ar" ? "الرصيد قبل:" : language === "fr" ? "Solde avant :" : "Balance before:"}{" "}
                    <strong className="text-foreground tabular-nums">{formatCurrency(voucherTx.balanceBefore)}</strong>
                  </div>
                  <div className="text-end">
                    {language === "ar" ? "الرصيد بعد:" : language === "fr" ? "Solde après :" : "Balance after:"}{" "}
                    <strong className="text-foreground tabular-nums">{formatCurrency(voucherTx.balanceAfter)}</strong>
                  </div>
                </div>

                {(voucherTx.notes || voucherTx.user?.name) && (
                  <div className="space-y-1 text-xs">
                    {voucherTx.notes && (
                      <p>
                        <span className="text-muted-foreground">{t("common.notes")}: </span>
                        <span className="font-medium">{voucherTx.notes}</span>
                      </p>
                    )}
                    {voucherTx.user?.name && (
                      <p>
                        <span className="text-muted-foreground">
                          {language === "ar" ? "بواسطة:" : language === "fr" ? "Par :" : "Recorded by:"}{" "}
                        </span>
                        <span className="font-medium">{voucherTx.user.name}</span>
                      </p>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-6 pt-6 text-center text-xs text-muted-foreground">
                  <div className="border-t border-dashed pt-2">
                    {language === "ar" ? "توقيع أمين الصندوق" : language === "fr" ? "Signature caissier" : "Cashier Signature"}
                  </div>
                  <div className="border-t border-dashed pt-2">
                    {language === "ar" ? "توقيع المستلم / المسلم" : language === "fr" ? "Signature bénéficiaire" : "Counterparty Signature"}
                  </div>
                </div>
              </div>

              <DialogFooter className="no-print">
                <Button variant="outline" onClick={() => setVoucherTx(null)}>
                  {t("common.close")}
                </Button>
                <Button onClick={() => window.print()}>
                  <Printer className="size-4" />
                  {t("common.print")}
                </Button>
              </DialogFooter>
            </div>
          );
        })()}
      </Dialog>
    </div>
  );
}
