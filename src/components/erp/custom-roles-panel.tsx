"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { useTranslation } from "@/hooks/use-translation";
import { PERMISSIONS } from "@/lib/rbac";

interface CustomRoleRow {
  id: string;
  name: string;
  description?: string | null;
  permissions: string[];
}

export function CustomRolesPanel() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedPerms, setSelectedPerms] = useState<string[]>(["dashboard.view", "sales.view", "sales.create"]);

  const rolesQ = useQuery({
    queryKey: ["erp-roles"],
    queryFn: async () => {
      const res = await fetch("/api/roles");
      if (!res.ok) return null;
      return (await res.json()) as {
        customRoles: CustomRoleRow[];
        systemRoles: { code: string; permissions: string[] }[];
      };
    },
  });

  const createRole = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, description, permissions: selectedPerms }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Failed");
      return d;
    },
    onSuccess: () => {
      toast.success(t("common.saved"));
      setName("");
      setDescription("");
      qc.invalidateQueries({ queryKey: ["erp-roles"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteRole = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/roles?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed");
    },
    onSuccess: () => {
      toast.success(t("common.deleted"));
      qc.invalidateQueries({ queryKey: ["erp-roles"] });
    },
  });

  function togglePerm(p: string) {
    setSelectedPerms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-5 text-primary" />
          {t("erp.customRolesTitle")}
        </CardTitle>
        <CardDescription>{t("erp.customRolesDesc")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>{t("common.name")} *</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="مثال: مشرف مخزن وصيانة" />
          </div>
          <div className="space-y-1">
            <Label>{t("common.notes")}</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-lg border p-3 bg-muted/20">
          {PERMISSIONS.map((perm) => {
            const active = selectedPerms.includes(perm);
            return (
              <button
                key={perm}
                type="button"
                onClick={() => togglePerm(perm)}
                className={`rounded-md border px-2 py-1 text-[11px] font-mono transition-colors ${
                  active ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:bg-muted"
                }`}
              >
                {perm}
              </button>
            );
          })}
        </div>

        <Button
          type="button"
          onClick={() => createRole.mutate()}
          disabled={!name.trim() || selectedPerms.length === 0 || createRole.isPending}
        >
          <Plus className="size-4 me-1" />
          {t("common.add")}
        </Button>

        {(rolesQ.data?.customRoles ?? []).length > 0 && (
          <div className="divide-y rounded-lg border">
            {(rolesQ.data?.customRoles ?? []).map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-2 p-3">
                <div>
                  <p className="font-semibold text-sm">{r.name}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {r.permissions.slice(0, 8).map((p) => (
                      <Badge key={p} variant="secondary" className="text-[10px] font-mono">
                        {p}
                      </Badge>
                    ))}
                    {r.permissions.length > 8 && (
                      <Badge variant="outline" className="text-[10px]">
                        +{r.permissions.length - 8}
                      </Badge>
                    )}
                  </div>
                </div>
                <Button size="icon" variant="ghost" onClick={() => deleteRole.mutate(r.id)}>
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
