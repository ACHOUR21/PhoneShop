// ============================================================
// PhoneShop Pro - Audit logging helper
// Records sensitive operations for security and accountability.
// ============================================================

import { prisma } from "./prisma";

export interface AuditEntry {
  userId?: string | null;
  tenantId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  details?: Record<string, unknown> | string | null;
  ip?: string | null;
}

export async function logAudit(entry: AuditEntry): Promise<void> {
  try {
    let tenantId = entry.tenantId ?? null;
    if (!tenantId && entry.userId) {
      const user = await prisma.user.findUnique({
        where: { id: entry.userId },
        select: { tenantId: true },
      });
      tenantId = (user?.tenantId as string | undefined) ?? "default-tenant";
    }
    await prisma.auditLog.create({
      data: {
        tenantId: tenantId || "default-tenant",
        userId: entry.userId ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        details:
          entry.details == null
            ? null
            : typeof entry.details === "string"
              ? entry.details
              : JSON.stringify(entry.details),
        ip: entry.ip ?? null,
      },
    });
  } catch (e) {
    console.error("[audit] failed to write audit log:", e);
  }
}
