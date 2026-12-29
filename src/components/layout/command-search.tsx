"use client";

import { ArrowLeftRight, Barcode, Building2, Landmark, Package, Search, ShoppingCart, Sparkles, Users, Warehouse, Wrench } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/hooks/use-translation";
import { formatCurrency } from "@/lib/utils";

interface SearchResults {
  repairs: { id: string; ticketNumber: string; brand: string; model: string; status: string; customer?: { name: string } }[];
  customers: { id: string; name: string; phone: string; city?: string }[];
  products: { id: string; sku: string; name: string; sellPrice: number; quantity: number }[];
  sales: { id: string; invoiceNumber: string; total: number; customer?: { name: string } | null }[];
  serials: { id: string; imei: string; status: string; product?: { name: string } | null; sale?: { invoiceNumber: string } | null }[];
  tradeIns?: { id: string; referenceNumber: string; brand: string; model: string; imei: string; sellerName: string; buyPrice: number }[];
  suppliers?: { id: string; name: string; phone?: string; balance?: number }[];
  warehouses?: { id: string; name: string; code: string; branchName?: string }[];
  cashRegisters?: { id: string; name: string; type: string; currentBalance: number }[];
}

export function CommandSearch() {
  const { t } = useTranslation();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchResults | null>(null);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Debounced search query
  useEffect(() => {
    if (!open) return;
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      const clearTimer = setTimeout(() => setResults(null), 0);
      return () => clearTimeout(clearTimer);
    }
    const timer = setTimeout(() => {
      setLoading(true);
      fetch(`/api/search?q=${encodeURIComponent(trimmed)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d) setResults(d);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 200);
    return () => clearTimeout(timer);
  }, [q, open]);

  function go(href: string) {
    setOpen(false);
    setQ("");
    setResults(null);
    router.push(href);
  }

  const totalHits = results
    ? results.repairs.length +
      results.customers.length +
      results.products.length +
      results.sales.length +
      results.serials.length +
      (results.tradeIns?.length ?? 0) +
      (results.suppliers?.length ?? 0) +
      (results.warehouses?.length ?? 0) +
      (results.cashRegisters?.length ?? 0)
    : 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
      >
        <Search className="size-4" />
        <span className="hidden md:inline">{t("search.placeholder")}</span>
        <kbd className="hidden rounded border bg-background px-1.5 py-0.5 font-mono text-[10px] md:inline" dir="ltr">
          Ctrl+K
        </kbd>
      </button>

      <Dialog open={open} onOpenChange={setOpen} className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("search.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("search.placeholder")}
              className="ps-9"
              autoFocus
            />
          </div>

          {q.trim().length < 2 ? (
            <div className="grid grid-cols-2 gap-2 pt-1 text-sm">
              <button type="button" onClick={() => go("/repairs")} className="flex items-center gap-2 rounded-lg border p-2.5 hover:bg-accent cursor-pointer">
                <Wrench className="size-4 text-primary" /> {t("nav.repairs")}
              </button>
              <button type="button" onClick={() => go("/sales")} className="flex items-center gap-2 rounded-lg border p-2.5 hover:bg-accent cursor-pointer">
                <ShoppingCart className="size-4 text-primary" /> {t("nav.sales")}
              </button>
              <button type="button" onClick={() => go("/customers")} className="flex items-center gap-2 rounded-lg border p-2.5 hover:bg-accent cursor-pointer">
                <Users className="size-4 text-primary" /> {t("nav.customers")}
              </button>
              <button type="button" onClick={() => go("/inventory")} className="flex items-center gap-2 rounded-lg border p-2.5 hover:bg-accent cursor-pointer">
                <Package className="size-4 text-primary" /> {t("nav.inventory")}
              </button>
              <button type="button" onClick={() => go("/trade-ins")} className="flex items-center gap-2 rounded-lg border p-2.5 hover:bg-accent cursor-pointer">
                <ArrowLeftRight className="size-4 text-primary" /> {t("nav.tradeIns")}
              </button>
              <button type="button" onClick={() => go("/suppliers")} className="flex items-center gap-2 rounded-lg border p-2.5 hover:bg-accent cursor-pointer">
                <Building2 className="size-4 text-primary" /> {t("nav.suppliers")}
              </button>
              <button type="button" onClick={() => go("/treasury")} className="flex items-center gap-2 rounded-lg border p-2.5 hover:bg-accent cursor-pointer">
                <Landmark className="size-4 text-primary" /> {t("nav.treasury")}
              </button>
              <button type="button" onClick={() => go("/ai-assistant")} className="flex items-center gap-2 rounded-lg border p-2.5 hover:bg-accent cursor-pointer">
                <Sparkles className="size-4 text-primary" /> {t("nav.aiAssistant")}
              </button>
            </div>
          ) : loading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t("common.loading")}</p>
          ) : totalHits === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t("common.noResults")}</p>
          ) : (
            <div className="max-h-96 space-y-3 overflow-y-auto text-sm">
              {results && results.repairs.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">{t("nav.repairs")}</p>
                  {results.repairs.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => go(`/repairs/${r.id}`)}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start hover:bg-accent cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Wrench className="size-3.5 text-primary" />
                        <span className="font-mono text-xs font-semibold" dir="ltr">{r.ticketNumber}</span>
                        <span className="text-xs">{r.brand} {r.model} — {r.customer?.name}</span>
                      </span>
                      <Badge variant="secondary">{t(`status.${r.status}`)}</Badge>
                    </button>
                  ))}
                </div>
              )}

              {results && results.customers.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">{t("nav.customers")}</p>
                  {results.customers.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => go(`/customers/${c.id}`)}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start hover:bg-accent cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Users className="size-3.5 text-primary" />
                        <span className="font-medium">{c.name}</span>
                      </span>
                      <span className="font-mono text-xs text-muted-foreground" dir="ltr">{c.phone}</span>
                    </button>
                  ))}
                </div>
              )}

              {results && results.products.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">{t("nav.inventory")}</p>
                  {results.products.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => go("/inventory")}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start hover:bg-accent cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Package className="size-3.5 text-primary" />
                        <span className="font-mono text-xs" dir="ltr">{p.sku}</span>
                        <span>{p.name}</span>
                      </span>
                      <span className="text-xs font-semibold">{formatCurrency(p.sellPrice)} ({p.quantity})</span>
                    </button>
                  ))}
                </div>
              )}

              {results && results.serials.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">IMEI</p>
                  {results.serials.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => go("/inventory")}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start hover:bg-accent cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Barcode className="size-3.5 text-primary" />
                        <span className="font-mono text-xs font-semibold" dir="ltr">{s.imei}</span>
                        <span className="text-xs">{s.product?.name}</span>
                      </span>
                      <Badge variant="secondary">{s.status}</Badge>
                    </button>
                  ))}
                </div>
              )}

              {results && (results.tradeIns?.length ?? 0) > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">{t("nav.tradeIns")}</p>
                  {(results.tradeIns ?? []).map((ti) => (
                    <button
                      key={ti.id}
                      type="button"
                      onClick={() => go("/trade-ins")}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start hover:bg-accent cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <ArrowLeftRight className="size-3.5 text-primary" />
                        <span className="font-mono text-xs font-semibold" dir="ltr">{ti.referenceNumber}</span>
                        <span className="text-xs">{ti.brand} {ti.model} — {ti.sellerName}</span>
                      </span>
                      <span className="text-xs font-semibold">{formatCurrency(ti.buyPrice)}</span>
                    </button>
                  ))}
                </div>
              )}

              {results && (results.suppliers?.length ?? 0) > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">{t("nav.suppliers")}</p>
                  {(results.suppliers ?? []).map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => go("/suppliers")}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start hover:bg-accent cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Building2 className="size-3.5 text-primary" />
                        <span className="font-medium">{sp.name}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">{formatCurrency(Number(sp.balance ?? 0))}</span>
                    </button>
                  ))}
                </div>
              )}

              {results && results.sales.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">{t("nav.sales")}</p>
                  {results.sales.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => go("/sales")}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start hover:bg-accent cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <ShoppingCart className="size-3.5 text-primary" />
                        <span className="font-mono text-xs" dir="ltr">{s.invoiceNumber}</span>
                        <span className="text-xs">{s.customer?.name ?? "—"}</span>
                      </span>
                      <span className="text-xs font-semibold">{formatCurrency(s.total)}</span>
                    </button>
                  ))}
                </div>
              )}

              {results && (results.warehouses?.length ?? 0) > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">{t("erp.warehouses")}</p>
                  {(results.warehouses ?? []).map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => go("/inventory")}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start hover:bg-accent cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Warehouse className="size-3.5 text-primary" />
                        <span className="font-medium">{w.name}</span>
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums" dir="ltr">{w.code}</span>
                    </button>
                  ))}
                </div>
              )}

              {results && (results.cashRegisters?.length ?? 0) > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">{t("nav.treasury")}</p>
                  {(results.cashRegisters ?? []).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => go("/treasury")}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start hover:bg-accent cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Landmark className="size-3.5 text-primary" />
                        <span className="font-medium">{r.name}</span>
                      </span>
                      <span className="text-xs font-semibold tabular-nums" dir="ltr">{formatCurrency(r.currentBalance)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}
