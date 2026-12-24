"use client";

import { WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "@/hooks/use-translation";

export function OfflineBanner() {
  const { t } = useTranslation();
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const sync = () => setOffline(typeof navigator !== "undefined" && !navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="alert"
      className="no-print flex items-center justify-center gap-2 bg-amber-500 px-4 py-1.5 text-xs font-semibold text-black"
    >
      <WifiOff className="size-4 shrink-0" />
      <span>{t("common.offlineBanner")}</span>
    </div>
  );
}
