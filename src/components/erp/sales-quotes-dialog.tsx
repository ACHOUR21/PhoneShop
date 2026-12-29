"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, ArrowRight, FileText, Printer } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useShopSettings } from "@/hooks/use-shop-settings";
import { useTranslation } from "@/hooks/use-translation";
import { amountToWordsAr, amountToWordsFr } from "@/lib/algerian-invoice";
import { formatCurrency, formatDate } from "@/lib/utils";

interface QuoteItemRow {
  productId?: string | null;
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface SalesQuoteRow {
  id: string;
  quoteNumber: string;
  saleType: string;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  status: string;
  validUntil?: string | null;
  convertedSaleId?: string | null;
  notes?: string | null;
  createdAt: string;
  items: QuoteItemRow[];
  customer?: { id: string; name: string; phone?: string } | null;
  createdBy?: { name: string } | null;
}

interface SalesQuotesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canCreate: boolean;
  onConverted?: (saleId: string) => void;
}

export function SalesQuotesDialog({ open, onOpenChange, canCreate, onConverted }: SalesQuotesDialogProps) {
  const { t, language } = useTranslation();
  const shop = useShopSettings();
  const queryClient = useQueryClient();
  const [selectedQuote, setSelectedQuote] = useState<SalesQuoteRow | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["sales-quotes"],
    queryFn: async () => {
      const res = await fetch("/api/sales/quotes");
      if (!res.ok) throw new Error("failed");
      return (await res.json()) as { data: SalesQuoteRow[] };
    },
    enabled: open,
  });

  const quotes = data?.data ?? [];

  async function handleConvert(q: SalesQuoteRow) {
    if (convertingId) return;
    setConvertingId(q.id);
    try {
      const res = await fetch(`/api/sales/quotes/${q.id}/convert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentMethod: "cash" }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t("common.error"), { description: d.error ?? "Failed" });
        return;
      }
      toast.success(
        language === "ar"
          ? `تم التحويل إلى فاتورة ${d.sale?.invoiceNumber ?? ""}`
          : language === "fr"
            ? `Converti en facture ${d.sale?.invoiceNumber ?? ""}`
            : `Converted to invoice ${d.sale?.invoiceNumber ?? ""}`
      );
      setSelectedQuote(null);
      refetch();
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["products-pos"] });
      queryClient.invalidateQueries({ queryKey: ["cash-shift-active"] });
      if (d.sale?.id && onConverted) {
        onOpenChange(false);
        onConverted(d.sale.id);
      }
    } finally {
      setConvertingId(null);
    }
  }

  function statusBadgeVariant(status: string): "success" | "secondary" | "warning" | "destructive" {
    if (status === "CONVERTED") return "success";
    if (status === "EXPIRED") return "destructive";
    if (status === "ACCEPTED") return "warning";
    return "secondary";
  }

  function statusLabel(status: string): string {
    if (language === "ar") {
      if (status === "CONVERTED") return "تم التحويل لفاتورة";
      if (status === "EXPIRED") return "منتهي";
      if (status === "ACCEPTED") return "مقبول";
      if (status === "SENT") return "مُرسل";
      return "مسودة / عرض سعر";
    }
    if (language === "fr") {
      if (status === "CONVERTED") return "Facturé";
      if (status === "EXPIRED") return "Expiré";
      if (status === "ACCEPTED") return "Accepté";
      if (status === "SENT") return "Envoyé";
      return "Devis";
    }
    return status;
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setSelectedQuote(null);
        onOpenChange(next);
      }}
      className="max-w-3xl"
    >
      {selectedQuote ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b pb-3 no-print">
            <Button size="sm" variant="ghost" onClick={() => setSelectedQuote(null)}>
              <ArrowRight className="size-4 ltr:rotate-180" />
              {language === "ar" ? "العودة لقائمة العروض" : language === "fr" ? "Retour aux devis" : "Back to quotes"}
            </Button>
            <div className="flex items-center gap-2">
              {canCreate && selectedQuote.status !== "CONVERTED" && (
                <Button
                  size="sm"
                  onClick={() => handleConvert(selectedQuote)}
                  disabled={convertingId === selectedQuote.id}
                >
                  <ArrowRightLeft className="size-4" />
                  {language === "ar" ? "تحويل لفاتورة بيع" : language === "fr" ? "Convertir en facture" : "Convert to Sale"}
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => window.print()}>
                <Printer className="size-4" />
                {t("common.print")}
              </Button>
            </div>
          </div>

          {/* Printable Proforma / Devis document */}
          <div className="space-y-4 rounded-xl border bg-background p-5 print:border-0 print:p-0">
            <div className="flex items-start justify-between gap-4 border-b pb-4">
              <div>
                <h3 className="text-lg font-extrabold tracking-tight">{shop.shopName || "PhoneShop Pro"}</h3>
                {shop.settings?.shop_address && <p className="text-xs text-muted-foreground">{shop.settings.shop_address}</p>}
                {shop.settings?.shop_phone && (
                  <p className="text-xs text-muted-foreground" dir="ltr">
                    {shop.settings.shop_phone}
                  </p>
                )}
              </div>
              <div className="text-end">
                <p className="text-sm font-bold text-primary">
                  {language === "ar"
                    ? "عرض سعر / فاتورة شكلية"
                    : language === "fr"
                      ? "DEVIS / FACTURE PROFORMA"
                      : "PROFORMA QUOTATION"}
                </p>
                <p className="font-mono text-sm font-bold" dir="ltr">
                  {selectedQuote.quoteNumber}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">{formatDate(selectedQuote.createdAt)}</p>
                {selectedQuote.validUntil && (
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {language === "ar" ? "صالح إلى:" : language === "fr" ? "Valable jusqu'au :" : "Valid until:"}{" "}
                    {formatDate(selectedQuote.validUntil)}
                  </p>
                )}
              </div>
            </div>

            {selectedQuote.customer && (
              <div className="rounded-lg bg-muted/40 px-3 py-2 text-xs">
                <span className="text-muted-foreground">
                  {language === "ar" ? "العميل:" : language === "fr" ? "Client :" : "Customer:"}{" "}
                </span>
                <strong className="text-foreground">{selectedQuote.customer.name}</strong>
                {selectedQuote.customer.phone && (
                  <span className="ms-2 font-mono text-muted-foreground" dir="ltr">
                    {selectedQuote.customer.phone}
                  </span>
                )}
              </div>
            )}

            <div className="overflow-hidden rounded-lg border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-start">{t("common.name")}</th>
                    <th className="px-3 py-2 text-center">{t("common.quantity")}</th>
                    <th className="px-3 py-2 text-end">{language === "ar" ? "سعر الوحدة" : "P.U."}</th>
                    <th className="px-3 py-2 text-end">{t("common.total")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {selectedQuote.items.map((item, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2 font-medium">{item.name}</td>
                      <td className="px-3 py-2 text-center tabular-nums">{item.quantity}</td>
                      <td className="px-3 py-2 text-end tabular-nums">{formatCurrency(item.unitPrice)}</td>
                      <td className="px-3 py-2 text-end font-semibold tabular-nums">
                        {formatCurrency(item.total ?? item.quantity * item.unitPrice)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="ms-auto max-w-xs space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("common.subtotal")}</span>
                <span className="tabular-nums">{formatCurrency(selectedQuote.subtotal)}</span>
              </div>
              {selectedQuote.discount > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("common.discount")}</span>
                  <span className="tabular-nums">-{formatCurrency(selectedQuote.discount)}</span>
                </div>
              )}
              {selectedQuote.tax > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("common.tax")}</span>
                  <span className="tabular-nums">{formatCurrency(selectedQuote.tax)}</span>
                </div>
              )}
              <div className="flex justify-between border-t pt-1.5 text-sm font-extrabold">
                <span>{t("common.total")}</span>
                <span className="text-primary tabular-nums">{formatCurrency(selectedQuote.total)}</span>
              </div>
            </div>

            <div className="rounded-lg border bg-muted/20 px-3 py-2 text-xs">
              <p className="font-semibold">
                {language === "ar"
                  ? `أُوقف عرض السعر هذا عند مبلغ: ${amountToWordsAr(selectedQuote.total)}`
                  : `Arrêté le présent devis à la somme de : ${amountToWordsFr(selectedQuote.total)}`}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {language === "ar"
                  ? "ملاحظة: عرض السعر لا يخصم المخزون إلا عند التحويل إلى فاتورة بيع رسمية."
                  : language === "fr"
                    ? "Note : Ce devis ne déduit pas le stock tant qu'il n'est pas converti en facture."
                    : "Note: Stock is not deducted until this quote is converted to an official sale invoice."}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="size-4 text-primary" />
              {language === "ar"
                ? "عروض الأسعار والفواتير الشكلية"
                : language === "fr"
                  ? "Devis & Factures Proforma"
                  : "Sales Quotations & Proforma"}
            </DialogTitle>
            <DialogDescription>
              {language === "ar"
                ? "أصدر عروض أسعار دون خصم المخزون، ثم حوّل أي عرض إلى فاتورة بيع رسمية بنقرة واحدة."
                : language === "fr"
                  ? "Créez des devis sans déduire le stock et convertissez-les en facture en un clic."
                  : "Issue commercial quotations without deducting inventory and convert to a sale in one click."}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[60vh] space-y-2 overflow-y-auto py-1">
            {isLoading ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{t("common.loading")}</p>
            ) : quotes.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">{t("common.noResults")}</p>
            ) : (
              quotes.map((q) => (
                <div
                  key={q.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 transition-colors hover:bg-muted/30"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold" dir="ltr">
                        {q.quoteNumber}
                      </span>
                      <Badge variant={statusBadgeVariant(q.status)}>{statusLabel(q.status)}</Badge>
                      <Badge variant="outline" className="text-[10px]">
                        {q.saleType}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {q.customer?.name ?? (language === "ar" ? "عميل عابر" : "Walk-in")} · {q.items.length}{" "}
                      {t("sales.items")} · {formatDate(q.createdAt)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-bold text-primary tabular-nums">{formatCurrency(q.total)}</span>
                    <Button size="sm" variant="outline" onClick={() => setSelectedQuote(q)}>
                      <Printer className="size-3.5" />
                      {language === "ar" ? "معاينة" : language === "fr" ? "Voir" : "View"}
                    </Button>
                    {canCreate && q.status !== "CONVERTED" && (
                      <Button
                        size="sm"
                        onClick={() => handleConvert(q)}
                        disabled={convertingId === q.id}
                      >
                        <ArrowRightLeft className="size-3.5" />
                        {language === "ar" ? "تحويل لفاتورة" : language === "fr" ? "Facturer" : "Convert"}
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.close")}
            </Button>
          </DialogFooter>
        </>
      )}
    </Dialog>
  );
}
