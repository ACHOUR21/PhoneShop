"use client";

import {
  ArrowLeftRight,
  BarChart3,
  Building2,
  CreditCard,
  Crown,
  FileText,
  Landmark,
  LayoutDashboard,
  LogOut,
  Package,
  RefreshCw,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Users,
  Wallet,
  Wrench,
  X,
} from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useShopSettings } from "@/hooks/use-shop-settings";
import { useTenantContext } from "@/hooks/use-tenant-context";
import { useTranslation } from "@/hooks/use-translation";
import type { ErpModuleKey } from "@/lib/business-verticals";
import { hasPermission, type Permission } from "@/lib/rbac";
import { cn } from "@/lib/utils";

const NAV_ITEMS: {
  href: string;
  icon: typeof LayoutDashboard;
  labelKey: string;
  permission: Permission;
  moduleKey?: ErpModuleKey;
}[] = [
  { href: "/dashboard", icon: LayoutDashboard, labelKey: "nav.dashboard", permission: "dashboard.view", moduleKey: "dashboard" },
  { href: "/sales", icon: ShoppingCart, labelKey: "nav.sales", permission: "sales.view", moduleKey: "pos" },
  { href: "/repairs", icon: Wrench, labelKey: "nav.repairs", permission: "repairs.view", moduleKey: "repairs" },
  { href: "/inventory", icon: Package, labelKey: "nav.inventory", permission: "inventory.view", moduleKey: "inventory" },
  { href: "/transfers", icon: ArrowLeftRight, labelKey: "nav.transfers", permission: "inventory.view", moduleKey: "transfers" },
  { href: "/trade-ins", icon: RefreshCw, labelKey: "nav.tradeIns", permission: "inventory.view", moduleKey: "trade_ins" },
  { href: "/purchase-orders", icon: ShoppingBag, labelKey: "nav.purchaseOrders", permission: "purchasing.view", moduleKey: "purchasing" },
  { href: "/suppliers", icon: Building2, labelKey: "nav.suppliers", permission: "purchasing.view", moduleKey: "suppliers" },
  { href: "/customers", icon: Users, labelKey: "nav.customers", permission: "customers.view", moduleKey: "customers" },
  { href: "/treasury", icon: Landmark, labelKey: "nav.treasury", permission: "treasury.view", moduleKey: "treasury" },
  { href: "/expenses", icon: Wallet, labelKey: "nav.expenses", permission: "expenses.view", moduleKey: "expenses" },
  { href: "/reports", icon: BarChart3, labelKey: "nav.reports", permission: "reports.view", moduleKey: "reports" },
  { href: "/ai-assistant", icon: Sparkles, labelKey: "nav.aiAssistant", permission: "ai.use", moduleKey: "ai_assistant" },
  { href: "/users", icon: Users, labelKey: "nav.users", permission: "users.manage" },
  { href: "/billing", icon: CreditCard, labelKey: "nav.billing", permission: "settings.manage" },
  { href: "/settings", icon: Settings, labelKey: "nav.settings", permission: "settings.manage" },
];

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, language } = useTranslation();
  const { shopName } = useShopSettings();
  const { tenant, vertical, hasModule, primaryColor } = useTenantContext();
  const pathname = usePathname();
  const { data: session } = useSession();
  const sessionUser = session?.user as { role?: string; tenantId?: string; isSuperAdmin?: boolean } | undefined;
  const role = sessionUser?.role ?? "VIEWER";
  const canSuperAdmin =
    Boolean(sessionUser?.isSuperAdmin) ||
    ((role === "ADMIN" || role === "SUPER_ADMIN") && (!sessionUser?.tenantId || sessionUser.tenantId === "default-tenant"));

  const displayName = tenant?.name || shopName;
  const verticalLabel = vertical.label[language as "ar" | "fr" | "en"] ?? vertical.label.ar;

  const items = NAV_ITEMS.filter((item) => {
    if (item.moduleKey && !hasModule(item.moduleKey)) return false;
    return item.href === "/settings" || hasPermission(role, item.permission);
  });

  return (
    <>
      {/* Mobile overlay */}
      {open && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden no-print" onClick={onClose} />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 start-0 z-50 flex w-64 shrink-0 flex-col border-e bg-background transition-transform duration-200 lg:static lg:translate-x-0 rtl:lg:translate-x-0 no-print",
          open ? "translate-x-0" : "max-lg:-translate-x-full max-lg:rtl:translate-x-full"
        )}
      >
        <div className="flex h-16 items-center justify-between border-b px-4">
          <Link href="/dashboard" className="flex items-center gap-2.5 min-w-0" onClick={onClose}>
            <span
              className="flex size-9 shrink-0 items-center justify-center rounded-lg text-white shadow-sm"
              style={{ backgroundColor: primaryColor }}
            >
              <Smartphone className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="font-bold text-sm leading-tight truncate">{displayName}</p>
              <p className="text-[11px] text-muted-foreground truncate">{verticalLabel}</p>
            </div>
          </Link>
          <button onClick={onClose} className="rounded-md p-1 hover:bg-accent lg:hidden cursor-pointer" aria-label="Close menu">
            <X className="size-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {items.map((item) => {
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "text-white shadow-sm"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
                style={active ? { backgroundColor: primaryColor } : undefined}
              >
                <Icon className="size-4 shrink-0" />
                {t(item.labelKey)}
              </Link>
            );
          })}
          {canSuperAdmin && (
            <Link
              href="/admin"
              onClick={onClose}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                pathname === "/admin" || pathname.startsWith("/admin/")
                  ? "bg-primary text-primary-foreground shadow"
                  : "text-amber-600 hover:bg-amber-500/10"
              )}
            >
              <Crown className="size-4 shrink-0" />
              {t("nav.saasAdmin")}
            </Link>
          )}
          <Link
            href="/tracking"
            onClick={onClose}
            className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <FileText className="size-4 shrink-0" />
            {t("nav.tracking")}
          </Link>
        </nav>

        <div className="border-t p-3">
          <button
            onClick={() => signOut({ callbackUrl: "/login" })}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-red-600 transition-colors hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
          >
            <LogOut className="size-4" />
            {t("nav.logout")}
          </button>
        </div>
      </aside>
    </>
  );
}
