"use client";

import { LayoutDashboard, Menu, Package, ShieldAlert, ShoppingCart, Sparkles, Wrench } from "lucide-react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useTenantContext } from "@/hooks/use-tenant-context";
import { useTranslation } from "@/hooks/use-translation";
import { permissionForRoute, hasPermission } from "@/lib/rbac";
import { Header } from "./header";
import { OfflineBanner } from "./offline-banner";
import { Sidebar } from "./sidebar";

export function DashboardShell({ children }: { children: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { t } = useTranslation();
  const { hasModule, primaryColor } = useTenantContext();
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;

  if (status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="size-10 animate-spin rounded-full border-4 border-primary/20 border-t-primary" />
      </div>
    );
  }

  const required = permissionForRoute(pathname);
  // /settings is accessible to all authenticated users (own profile/security)
  if (required && pathname !== "/settings" && !hasPermission(role, required)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-8 text-center">
        <ShieldAlert className="size-12 text-destructive" />
        <h1 className="text-xl font-bold">403</h1>
        <p className="text-muted-foreground">{t("errors.403")}</p>
        <Link href="/dashboard" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
          {t("errors.goHome")}
        </Link>
      </div>
    );
  }

  const mobileLinks = [
    { href: "/dashboard", icon: LayoutDashboard, label: t("nav.dashboard"), show: true },
    { href: "/sales", icon: ShoppingCart, label: t("nav.sales"), show: hasModule("pos") && hasPermission(role, "sales.view") },
    { href: "/repairs", icon: Wrench, label: t("nav.repairs"), show: hasModule("repairs") && hasPermission(role, "repairs.view") },
    { href: "/inventory", icon: Package, label: t("nav.inventory"), show: hasModule("inventory") && hasPermission(role, "inventory.view") },
    { href: "/ai-assistant", icon: Sparkles, label: "AI", show: hasModule("ai_assistant") && hasPermission(role, "ai.use") },
  ].filter((l) => l.show).slice(0, 4);

  return (
    <div className="flex min-h-screen">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineBanner />
        <Header onMenu={() => setSidebarOpen(true)} />
        <main className="flex-1 p-4 pb-20 sm:p-6 lg:pb-6 max-w-7xl w-full mx-auto">{children}</main>
        {/* Mobile Quick Bottom Bar */}
        <nav className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t bg-background/95 backdrop-blur px-2 py-1.5 lg:hidden no-print">
          {mobileLinks.map((item) => {
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] font-medium"
                style={{ color: active ? primaryColor : undefined }}
              >
                <Icon className="size-4" />
                <span className="truncate max-w-16">{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] font-medium text-muted-foreground"
          >
            <Menu className="size-4" />
            <span>{t("common.more")}</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
