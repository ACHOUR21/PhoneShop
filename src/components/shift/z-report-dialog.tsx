"use client";

import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTranslation } from "@/hooks/use-translation";
import { formatCurrency, formatDateTime } from "@/lib/utils";

interface ZReportDialogProps {
  shiftId: string | null;
  onClose: () => void;
}

export function ZReportDialog({ shiftId, onClose }: ZReportDialogProps) {
  const { t } = useTranslation();

  const { data, isLoading } = useQuery({
    queryKey: ["cash-shift-zreport", shiftId],
    queryFn: async () => {
      const res = await fetch(`/api/cash-shifts/${shiftId}`);
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
    enabled: !!shiftId,
  });

  const shift = data?.shift;
  const shop = data?.shop;

  return (
    <Dialog open={!!shiftId} onOpenChange={(o) => !o && onClose()}>
      <DialogHeader className="no-print">
        <DialogTitle>{t("shift.zReport")}</DialogTitle>
      </DialogHeader>

      {isLoading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("common.loading")}</p>
      ) : shift ? (
        <div className="space-y-3 text-sm">
          <div className="border-b pb-2 text-center">
            <p className="text-lg font-bold">{shop?.shop_name || "PhoneShop Pro"}</p>
            {shop?.shop_address && <p className="text-xs text-muted-foreground">{shop.shop_address}</p>}
            {shop?.shop_phone && (
              <p className="text-xs text-muted-foreground" dir="ltr">
                {shop.shop_phone}
              </p>
            )}
            <p className="mt-1.5 text-sm font-bold uppercase tracking-wide">{t("shift.zReport")}</p>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-xs">
            <div>
              <span className="text-muted-foreground">{t("common.name")}: </span>
              <strong>{shift.user?.name ?? "—"}</strong>
            </div>
            <div className="text-end">
              <Badge variant={shift.status === "CLOSED" ? "secondary" : "success"}>{shift.status}</Badge>
            </div>
            <div>
              <span className="text-muted-foreground">{t("shift.openedAt")}: </span>
              <span>{formatDateTime(shift.openedAt)}</span>
            </div>
            <div className="text-end">
              {shift.closedAt && (
                <>
                  <span className="text-muted-foreground">{t("shift.closedAt")}: </span>
                  <span>{formatDateTime(shift.closedAt)}</span>
                </>
              )}
            </div>
          </div>

          <div className="space-y-1.5 rounded-lg border p-3 text-xs">
            <div className="flex justify-between">
              <span>{t("shift.opening")}</span>
              <span className="font-semibold">{formatCurrency(shift.openingCash ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span>
                {t("nav.sales")} ({t("payment.cash")})
              </span>
              <span className="font-semibold text-emerald-600">
                +{formatCurrency(shift.totalCashSales ?? 0)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>{t("shift.repairCash")}</span>
              <span className="font-semibold text-emerald-600">
                +{formatCurrency(shift.totalRepairCash ?? 0)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>{t("nav.expenses")}</span>
              <span className="font-semibold text-destructive">
                -{formatCurrency(shift.totalExpenses ?? 0)}
              </span>
            </div>
            {Number(shift.totalTradeInCash ?? 0) > 0 && (
              <div className="flex justify-between">
                <span>{t("shift.tradeInCash")}</span>
                <span className="font-semibold text-destructive">
                  -{formatCurrency(shift.totalTradeInCash ?? 0)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t pt-1.5 font-bold">
              <span>{t("shift.expected")}</span>
              <span>{formatCurrency(shift.expectedCash ?? 0)}</span>
            </div>
            {shift.closingCash != null && (
              <>
                <div className="flex justify-between">
                  <span>{t("shift.closing")}</span>
                  <span className="font-semibold">{formatCurrency(shift.closingCash)}</span>
                </div>
                <div
                  className={`flex justify-between border-t pt-1.5 font-bold ${
                    (shift.difference ?? 0) < 0 ? "text-destructive" : "text-emerald-600"
                  }`}
                >
                  <span>{t("shift.difference")}</span>
                  <span>{formatCurrency(shift.difference ?? 0)}</span>
                </div>
              </>
            )}
          </div>

          <div className="space-y-1 rounded-lg bg-muted/40 p-2.5 text-xs">
            <p className="font-semibold text-muted-foreground">{t("shift.nonCashSummary")}</p>
            <div className="flex justify-between">
              <span>{t("payment.card")}</span>
              <span>{formatCurrency(shift.totalCardSales ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span>{t("payment.transfer")}</span>
              <span>{formatCurrency(shift.totalTransferSales ?? 0)}</span>
            </div>
            <div className="flex justify-between border-t pt-1 text-muted-foreground">
              <span>{t("shift.salesCount")}</span>
              <span>{shift.salesCount ?? 0}</span>
            </div>
          </div>

          {shift.notes && (
            <p className="text-xs text-muted-foreground">
              {t("common.notes")}: {shift.notes}
            </p>
          )}

          <div className="grid grid-cols-2 gap-6 pt-5 text-center text-xs">
            <div className="border-t pt-2">{t("shift.cashierSignature")}</div>
            <div className="border-t pt-2">{t("shift.managerSignature")}</div>
          </div>

          <DialogFooter className="no-print">
            <Button variant="outline" onClick={onClose}>
              {t("common.close")}
            </Button>
            <Button onClick={() => window.print()}>
              <Printer className="size-4" />
              {t("common.print")}
            </Button>
          </DialogFooter>
        </div>
      ) : null}
    </Dialog>
  );
}
