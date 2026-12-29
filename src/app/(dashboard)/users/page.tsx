"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, KeyRound, Plus, Search, ShieldOff, Users as UsersIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { CustomRolesPanel } from "@/components/erp/custom-roles-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTranslation } from "@/hooks/use-translation";
import { ALL_VALID_ROLES } from "@/lib/rbac";
import { formatDateTime } from "@/lib/utils";

const TENANT_ROLE_OPTIONS = ALL_VALID_ROLES.filter((r) => r !== "SUPER_ADMIN");

interface CustomRoleOption {
  id: string;
  name: string;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  customRoleId?: string | null;
  branch?: string | null;
  active: boolean;
  twoFactorEnabled: boolean;
  commissionRate?: number;
}

interface AuditLogRow {
  id: string;
  createdAt: string;
  user?: { name: string; email?: string; role?: string } | null;
  action: string;
  entity: string;
  entityId?: string | null;
  details?: string | null;
  ip?: string | null;
}

const AUDIT_ENTITIES = ["repair", "sale", "product", "cashShift", "tradeIn", "supplier", "user", "setting", "treasury", "tenant", "customRole"];

export default function UsersPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState("users");
  const [auditPage, setAuditPage] = useState(1);
  const [auditSearch, setAuditSearch] = useState("");
  const [auditEntity, setAuditEntity] = useState("");
  const [selectedLog, setSelectedLog] = useState<AuditLogRow | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setFormState] = useState({ name: "", email: "", password: "", role: "CASHIER", customRoleId: "", branch: "", commissionRate: "0" });

  const [resetUser, setResetUser] = useState<UserRow | null>(null);
  const [newPassword, setNewPassword] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["users"],
    queryFn: async () => (await fetch("/api/users")).json(),
  });

  const { data: rolesData } = useQuery<{ customRoles: CustomRoleOption[] }>({
    queryKey: ["erp-roles-options"],
    queryFn: async () => {
      const res = await fetch("/api/roles");
      return res.ok ? res.json() : { customRoles: [] };
    },
  });
  const customRoles = rolesData?.customRoles ?? [];

  const { data: auditData } = useQuery({
    queryKey: ["audit-logs", auditPage, auditSearch, auditEntity],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(auditPage),
        limit: "25",
        search: auditSearch,
        entity: auditEntity,
      });
      return (await fetch(`/api/audit-logs?${params}`)).json();
    },
    enabled: tab === "audit",
  });

  async function exportAuditCsv() {
    const params = new URLSearchParams({
      search: auditSearch,
      entity: auditEntity,
      format: "csv",
    });
    const res = await fetch(`/api/audit-logs?${params}`);
    if (!res.ok) {
      toast.error(t("common.error"));
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `phoneshop-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(t("common.success"));
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setFormState((f) => ({ ...f, [k]: e.target.value }));

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        customRoleId: form.customRoleId || null,
        commissionRate: Number(form.commissionRate) || 0,
      }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return;
    }
    toast.success(t("common.saved"));
    setDialogOpen(false);
    setFormState({ name: "", email: "", password: "", role: "CASHIER", customRoleId: "", branch: "", commissionRate: "0" });
    queryClient.invalidateQueries({ queryKey: ["users"] });
  }

  async function patchUser(id: string, body: Record<string, unknown>) {
    const res = await fetch(`/api/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast.error(t("common.error"), { description: d.error ?? "Failed" });
      return false;
    }
    toast.success(t("common.saved"));
    queryClient.invalidateQueries({ queryKey: ["users"] });
    return true;
  }

  async function handleAdminResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetUser) return;
    if (await patchUser(resetUser.id, { newPassword })) {
      setResetUser(null);
      setNewPassword("");
    }
  }

  const users: UserRow[] = data?.users ?? [];

  return (
    <div>
      <PageHeader
        title={t("users.title")}
        description={t("users.subtitle")}
        action={
          <Button onClick={() => setDialogOpen(true)}>
            <Plus className="size-4" />
            {t("users.new")}
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="users">{t("users.title")}</TabsTrigger>
          <TabsTrigger value="roles">{t("erp.rolesTab")}</TabsTrigger>
          <TabsTrigger value="audit">{t("audit.title")}</TabsTrigger>
        </TabsList>

        <TabsContent value="users">
          {isLoading ? (
            <Skeleton className="h-64" />
          ) : users.length === 0 ? (
            <EmptyState icon={<UsersIcon className="size-10" />} title={t("users.noUsers")} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("common.name")}</TableHead>
                  <TableHead>{t("common.email")}</TableHead>
                  <TableHead>{t("common.role")}</TableHead>
                  <TableHead>{t("repairs.branch")}</TableHead>
                  <TableHead>{t("users.commission")}</TableHead>
                  <TableHead>2FA</TableHead>
                  <TableHead>{t("common.status")}</TableHead>
                  <TableHead>{t("common.actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="font-medium">{u.name}</TableCell>
                    <TableCell className="text-xs" dir="ltr">{u.email}</TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <Select value={u.role} onChange={(e) => patchUser(u.id, { role: e.target.value })} className="h-8 w-40 text-xs">
                          {TENANT_ROLE_OPTIONS.map((r) => (
                            <option key={r} value={r}>{t(`role.${r}`)}</option>
                          ))}
                        </Select>
                        {customRoles.length > 0 && (
                          <Select
                            value={u.customRoleId ?? ""}
                            onChange={(e) => patchUser(u.id, { customRoleId: e.target.value || null })}
                            className="h-7 w-40 text-[11px]"
                          >
                            <option value="">— {t("erp.rolesTab")} —</option>
                            {customRoles.map((cr) => (
                              <option key={cr.id} value={cr.id}>{cr.name}</option>
                            ))}
                          </Select>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Input
                        defaultValue={u.branch ?? ""}
                        placeholder={t("repairs.allBranches")}
                        onBlur={(e) => {
                          const val = e.target.value.trim();
                          if (val !== (u.branch ?? "")) {
                            patchUser(u.id, { branch: val || null });
                          }
                        }}
                        className="h-8 w-28 text-xs"
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1" dir="ltr">
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="1"
                          defaultValue={u.commissionRate ?? 0}
                          onBlur={(e) => {
                            const val = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                            if (val !== Number(u.commissionRate ?? 0)) {
                              patchUser(u.id, { commissionRate: val });
                            }
                          }}
                          className="h-8 w-16 text-xs"
                        />
                        <span className="text-xs text-muted-foreground">%</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      {u.twoFactorEnabled ? <Badge variant="success">{t("settings.enabled")}</Badge> : <Badge variant="secondary">{t("settings.disabled")}</Badge>}
                    </TableCell>
                    <TableCell>
                      {u.active ? <Badge variant="success">{t("users.active")}</Badge> : <Badge variant="destructive">{t("users.inactive")}</Badge>}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <Button size="sm" variant="outline" onClick={() => patchUser(u.id, { active: !u.active })}>
                          {u.active ? t("users.deactivate") : t("users.activate")}
                        </Button>
                        <Button size="icon-sm" variant="ghost" title={t("settings.changePassword")} onClick={() => setResetUser(u)}>
                          <KeyRound className="size-4" />
                        </Button>
                        {u.twoFactorEnabled && (
                          <Button size="icon-sm" variant="ghost" title={t("settings.disable2FA")} onClick={() => patchUser(u.id, { reset2FA: true })}>
                            <ShieldOff className="size-4 text-destructive" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>

        <TabsContent value="audit">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={t("common.search")}
                value={auditSearch}
                onChange={(e) => {
                  setAuditSearch(e.target.value);
                  setAuditPage(1);
                }}
                className="ps-9"
              />
            </div>
            <Select
              value={auditEntity}
              onChange={(e) => {
                setAuditEntity(e.target.value);
                setAuditPage(1);
              }}
              className="sm:w-44"
            >
              <option value="">{t("common.all")}</option>
              {AUDIT_ENTITIES.map((ent) => (
                <option key={ent} value={ent}>{ent}</option>
              ))}
            </Select>
            <Button variant="outline" size="sm" onClick={exportAuditCsv}>
              <Download className="size-4" />
              {t("reports.download")}
            </Button>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("common.date")}</TableHead>
                <TableHead>{t("common.name")}</TableHead>
                <TableHead>{t("audit.action")}</TableHead>
                <TableHead>{t("audit.entity")}</TableHead>
                <TableHead>{t("audit.details")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(auditData?.data ?? []).map((log: AuditLogRow) => (
                <TableRow
                  key={log.id}
                  className="cursor-pointer hover:bg-accent/50"
                  onClick={() => setSelectedLog(log)}
                >
                  <TableCell className="text-xs">{formatDateTime(log.createdAt)}</TableCell>
                  <TableCell className="text-xs font-medium">{log.user?.name ?? "System"}</TableCell>
                  <TableCell className="font-mono text-xs">{log.action}</TableCell>
                  <TableCell className="text-xs"><Badge variant="secondary">{log.entity}</Badge></TableCell>
                  <TableCell className="max-w-xs truncate font-mono text-[11px] text-muted-foreground" dir="ltr">
                    {log.details ?? "—"}
                  </TableCell>
                </TableRow>
              ))}
              {(!auditData?.data || auditData.data.length === 0) && (
                <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">{t("common.noResults")}</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
          <Pagination
            page={auditData?.page ?? 1}
            totalPages={auditData?.totalPages ?? 1}
            total={auditData?.total}
            onPageChange={setAuditPage}
          />
        </TabsContent>

        <TabsContent value="roles">
          <CustomRolesPanel />
        </TabsContent>
      </Tabs>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogHeader>
          <DialogTitle>{t("users.new")}</DialogTitle>
          <DialogDescription>{t("users.subtitle")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleCreate} className="grid gap-3">
          <div className="space-y-1">
            <Label>{t("common.name")} *</Label>
            <Input value={form.name} onChange={set("name")} required />
          </div>
          <div className="space-y-1">
            <Label>{t("common.email")} *</Label>
            <Input type="email" dir="ltr" value={form.email} onChange={set("email")} required />
          </div>
          <div className="space-y-1">
            <Label>{t("auth.password")} *</Label>
            <Input type="password" value={form.password} onChange={set("password")} required minLength={6} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("common.role")}</Label>
              <Select value={form.role} onChange={set("role")}>
                {TENANT_ROLE_OPTIONS.map((r) => (
                  <option key={r} value={r}>{t(`role.${r}`)}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{t("users.commission")} (%)</Label>
              <Input type="number" min="0" max="100" value={form.commissionRate} onChange={set("commissionRate")} dir="ltr" />
            </div>
            {customRoles.length > 0 && (
              <div className="space-y-1 sm:col-span-2">
                <Label>{t("erp.rolesTab")} ({t("common.optional")})</Label>
                <Select value={form.customRoleId} onChange={set("customRoleId")}>
                  <option value="">— {t("common.none")} —</option>
                  {customRoles.map((cr) => (
                    <option key={cr.id} value={cr.id}>{cr.name}</option>
                  ))}
                </Select>
              </div>
            )}
            <div className="space-y-1 sm:col-span-2">
              <Label>{t("repairs.branch")} ({t("common.optional")})</Label>
              <Input value={form.branch} onChange={set("branch")} placeholder={t("repairs.allBranches")} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.create")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      <Dialog open={!!resetUser} onOpenChange={(o) => !o && setResetUser(null)}>
        <DialogHeader>
          <DialogTitle>{t("settings.changePassword")} — {resetUser?.name}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleAdminResetPassword} className="space-y-3">
          <div className="space-y-1">
            <Label>{t("settings.newPassword")} *</Label>
            <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={6} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setResetUser(null)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.save")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      <Dialog open={!!selectedLog} onOpenChange={(o) => !o && setSelectedLog(null)}>
        <DialogHeader>
          <DialogTitle className="font-mono text-sm" dir="ltr">{selectedLog?.action}</DialogTitle>
          <DialogDescription>
            {selectedLog ? `${selectedLog.user?.name ?? "System"} · ${formatDateTime(selectedLog.createdAt)}` : ""}
          </DialogDescription>
        </DialogHeader>
        {selectedLog && (
          <div className="space-y-2 text-xs">
            <div className="grid grid-cols-2 gap-2 rounded-lg border p-2.5">
              <div><span className="text-muted-foreground">{t("audit.entity")}: </span><strong>{selectedLog.entity}</strong></div>
              {selectedLog.entityId && (
                <div><span className="text-muted-foreground">ID: </span><span className="font-mono" dir="ltr">{selectedLog.entityId}</span></div>
              )}
              {selectedLog.ip && (
                <div><span className="text-muted-foreground">IP: </span><span className="font-mono" dir="ltr">{selectedLog.ip}</span></div>
              )}
              {selectedLog.user?.email && (
                <div><span className="text-muted-foreground">{t("common.email")}: </span><span dir="ltr">{selectedLog.user.email}</span></div>
              )}
            </div>
            {selectedLog.details && (
              <pre className="max-h-64 overflow-auto rounded-lg bg-muted p-3 font-mono text-[11px]" dir="ltr">
                {(() => {
                  try {
                    return JSON.stringify(JSON.parse(selectedLog.details), null, 2);
                  } catch {
                    return selectedLog.details;
                  }
                })()}
              </pre>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setSelectedLog(null)}>{t("common.close")}</Button>
            </DialogFooter>
          </div>
        )}
      </Dialog>
    </div>
  );
}
