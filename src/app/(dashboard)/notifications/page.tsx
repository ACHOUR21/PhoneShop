"use client";

import { AlertTriangle, Bell, CheckCheck, CheckCircle2, Info } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { useRealtimeNotifications } from "@/hooks/use-realtime-notifications";
import { useTranslation } from "@/hooks/use-translation";
import { formatDateTime } from "@/lib/utils";

type FilterType = "all" | "unread" | "warning" | "success" | "info";

export default function NotificationsPage() {
  const { t } = useTranslation();
  const { notifications, connected, markAllRead, refresh } = useRealtimeNotifications(true);
  const [filter, setFilter] = useState<FilterType>("all");

  const unreadCount = notifications.filter((n) => !n.read).length;
  const warningCount = notifications.filter((n) => n.type === "warning").length;

  const filtered = notifications.filter((n) => {
    if (filter === "unread") return !n.read;
    if (filter === "warning") return n.type === "warning";
    if (filter === "success") return n.type === "success";
    if (filter === "info") return !n.type || n.type === "info";
    return true;
  });

  function typeIcon(type?: string) {
    if (type === "warning") return <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />;
    if (type === "success") return <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />;
    return <Info className="mt-0.5 size-4 shrink-0 text-primary" />;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("notif.title")}
        description={connected ? t("notif.live") : t("notif.offline")}
        action={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={refresh}>
              {t("common.refresh")}
            </Button>
            <Button size="sm" onClick={markAllRead} disabled={unreadCount === 0}>
              <CheckCheck className="size-4" />
              {t("notif.markAllRead")}
            </Button>
          </div>
        }
      />

      {/* Filter bar */}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={filter === "all" ? "default" : "outline"} onClick={() => setFilter("all")}>
          {t("common.all")} ({notifications.length})
        </Button>
        <Button size="sm" variant={filter === "unread" ? "default" : "outline"} onClick={() => setFilter("unread")}>
          {t("notif.unread")} ({unreadCount})
        </Button>
        <Button size="sm" variant={filter === "warning" ? "default" : "outline"} onClick={() => setFilter("warning")}>
          {t("notif.warnings")} ({warningCount})
        </Button>
        <Button size="sm" variant={filter === "success" ? "default" : "outline"} onClick={() => setFilter("success")}>
          {t("common.success")}
        </Button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={<Bell className="size-10" />} title={t("notif.empty")} />
      ) : (
        <Card>
          <CardContent className="divide-y p-0">
            {filtered.map((n) => (
              <Link
                key={n.id}
                href={n.link ?? "#"}
                className={`block p-4 transition-colors hover:bg-accent/40 ${!n.read ? "bg-primary/[0.04]" : ""}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex gap-3">
                    {typeIcon(n.type)}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium">{n.title}</p>
                        {!n.read && <Badge variant="default" className="text-[10px]">{t("notif.unread")}</Badge>}
                      </div>
                      <p className="mt-0.5 text-sm text-muted-foreground">{n.message}</p>
                    </div>
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</span>
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
