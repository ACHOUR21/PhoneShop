// ============================================================
// PhoneShop Pro - Audit logging helper
// Records sensitive operations for security and accountability.
// ============================================================

import { prisma } from "./prisma";

export interface AuditEntry {
  userId?: string | null;
  tenantId?: string | null;
  branch?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  beforeValue?: unknown;
  afterValue?: unknown;
  details?: Record<string, unknown> | string | null;
  ip?: string | null;
}

export function extractRequestIp(req?: { headers?: { get(name: string): string | null } } | null): string | null {
  if (!req?.headers) return null;
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]?.trim().slice(0, 64) || null;
  const realIp = req.headers.get("x-real-ip");
  return realIp ? realIp.trim().slice(0, 64) : null;
}

function serializeAuditVal(val: unknown): string | null {
  if (val == null) return null;
  return typeof val === "string" ? val : JSON.stringify(val);
}

export async function logAudit(entry: AuditEntry): Promise<void> {
  try {
    let tenantId = entry.tenantId ?? null;
    let branch = entry.branch ?? null;
    if ((!tenantId || !branch) && entry.userId) {
      const user = await prisma.user.findUnique({
        where: { id: entry.userId },
        select: { tenantId: true, branch: true },
      });
      if (!tenantId) tenantId = (user?.tenantId as string | undefined) ?? "default-tenant";
      if (!branch && user?.branch) branch = String(user.branch);
    }
    await prisma.auditLog.create({
      data: {
        tenantId: tenantId || "default-tenant",
        branch,
        userId: entry.userId ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        beforeValue: serializeAuditVal(entry.beforeValue),
        afterValue: serializeAuditVal(entry.afterValue),
        details: serializeAuditVal(entry.details),
        ip: entry.ip ?? null,
      },
    });
  } catch (e) {
    console.error("[audit] failed to write audit log:", e);
  }
}
