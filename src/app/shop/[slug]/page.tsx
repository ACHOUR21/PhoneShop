"use client";

import { MessageCircle, Package, PackageSearch, Search, Smartphone } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/misc";
import { useTranslation } from "@/hooks/use-translation";
import { buildWhatsAppUrl, formatCurrency } from "@/lib/utils";

interface StoreShop {
  slug: string;
  name: string;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
}

interface StoreProduct {
  id: string;
  sku: string;
  name: string;
  category: string;
  brand?: string | null;
  description?: string | null;
  sellPrice: number;
  quantity: number;
}

interface StoreUsedPhone {
  id: string;
  referenceNumber: string;
  brand: string;
  model: string;
  storage?: string | null;
  color?: string | null;
  batteryHealth?: number | null;
  conditionNotes?: string | null;
  resalePrice: number;
}

export default function ShopStorefrontPage() {
  const { t } = useTranslation();
  const params = useParams();
  const slug = String(params.slug ?? "");

  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [shop, setShop] = useState<StoreShop | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [usedPhones, setUsedPhones] = useState<StoreUsedPhone[]>([]);
  const [search, setSearch] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/shop/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setNotFound(true);
          return;
        }
        const d = await res.json();
        setShop(d.shop);
        setProducts(d.products ?? []);
        setUsedPhones(d.usedPhones ?? []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const q = search.trim().toLowerCase();
  const filteredProducts = products.filter(
    (p) => !q || p.name.toLowerCase().includes(q) || (p.brand ?? "").toLowerCase().includes(q) || p.category.toLowerCase().includes(q),
  );
  const filteredUsed = usedPhones.filter(
    (u) => !q || `${u.brand} ${u.model}`.toLowerCase().includes(q) || (u.storage ?? "").toLowerCase().includes(q),
  );

  return (
    <div className="min-h-screen bg-gradient-to-b from-primary/5 via-background to-background">
      <header className="mx-auto flex max-w-6xl items-center justify-between p-4">
        <div className="flex items-center gap-2">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Smartphone className="size-5" />
          </span>
          <div>
            <p className="font-bold leading-tight">{shop?.name ?? t("app.name")}</p>
            {shop?.city && <p className="text-xs text-muted-foreground">{shop.city}</p>}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Link href={`/tracking?shop=${encodeURIComponent(slug)}`}>
            <Button size="sm" variant="outline">
              <PackageSearch className="size-4" />
              {t("nav.tracking")}
            </Button>
          </Link>
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 pb-16 pt-4">
        {loading ? (
          <Skeleton className="h-72" />
        ) : notFound || !shop ? (
          <Card>
            <CardContent className="py-12 text-center text-muted-foreground">{t("common.noData")}</CardContent>
          </Card>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-5">
              <div>
                <h1 className="text-2xl font-extrabold">{shop.name}</h1>
                <p className="text-sm text-muted-foreground">
                  {[shop.address, shop.city, shop.phone].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("common.search")}
                  className="ps-9"
                />
              </div>
            </div>

            {filteredUsed.length > 0 && (
              <section className="space-y-3">
                <h2 className="flex items-center gap-2 text-lg font-bold">
                  <Smartphone className="size-5 text-primary" />
                  {t("nav.tradeIns")} ({filteredUsed.length})
                </h2>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredUsed.map((u) => {
                    const waUrl = buildWhatsAppUrl(
                      shop.phone,
                      `${shop.name}: ${u.brand} ${u.model} ${u.storage ?? ""} (${formatCurrency(u.resalePrice)}) [${u.referenceNumber}]`,
                    );
                    return (
                      <Card key={u.id}>
                        <CardHeader className="pb-2">
                          <div className="flex items-center justify-between">
                            <CardTitle className="text-base">
                              {u.brand} {u.model}
                            </CardTitle>
                            {u.batteryHealth != null && <Badge variant="success">{u.batteryHealth}%</Badge>}
                          </div>
                        </CardHeader>
                        <CardContent className="space-y-2 text-xs">
                          <p className="text-muted-foreground">
                            {[u.storage, u.color].filter(Boolean).join(" · ") || "—"}
                          </p>
                          {u.conditionNotes && <p className="text-muted-foreground">{u.conditionNotes}</p>}
                          <div className="flex items-center justify-between pt-2">
                            <span className="text-base font-extrabold text-primary">{formatCurrency(u.resalePrice)}</span>
                            {waUrl && (
                              <a href={waUrl} target="_blank" rel="noreferrer">
                                <Button size="sm" variant="outline">
                                  <MessageCircle className="size-4 text-emerald-600" />
                                  WhatsApp
                                </Button>
                              </a>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </section>
            )}

            <section className="space-y-3">
              <h2 className="flex items-center gap-2 text-lg font-bold">
                <Package className="size-5 text-primary" />
                {t("nav.inventory")} ({filteredProducts.length})
              </h2>
              {filteredProducts.length === 0 ? (
                <Card>
                  <CardContent className="py-10 text-center text-sm text-muted-foreground">{t("common.noData")}</CardContent>
                </Card>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredProducts.map((p) => {
                    const waUrl = buildWhatsAppUrl(
                      shop.phone,
                      `${shop.name}: ${p.name} (${formatCurrency(p.sellPrice)}) [SKU: ${p.sku}]`,
                    );
                    return (
                      <Card key={p.id}>
                        <CardHeader className="pb-2">
                          <div className="flex items-center justify-between gap-2">
                            <CardTitle className="truncate text-base">{p.name}</CardTitle>
                            <Badge variant="secondary">{p.category}</Badge>
                          </div>
                        </CardHeader>
                        <CardContent className="space-y-2 text-xs">
                          {p.brand && <p className="text-muted-foreground">{p.brand}</p>}
                          {p.description && <p className="line-clamp-2 text-muted-foreground">{p.description}</p>}
                          <div className="flex items-center justify-between pt-2">
                            <span className="text-base font-extrabold text-primary">{formatCurrency(p.sellPrice)}</span>
                            {waUrl && (
                              <a href={waUrl} target="_blank" rel="noreferrer">
                                <Button size="sm" variant="outline">
                                  <MessageCircle className="size-4 text-emerald-600" />
                                  WhatsApp
                                </Button>
                              </a>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
