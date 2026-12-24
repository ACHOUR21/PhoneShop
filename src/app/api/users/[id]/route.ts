import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("users.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const targetUser = await prisma.user.findUnique({ where: { id } });
    if (!targetUser || (!auth.isSuperAdmin && !assertTenantOwnership(targetUser.tenantId, auth.tenantId))) {
      return fail("User not found", 404);
    }
    const body = await req.json();

    if (id === auth.userId && body.role && body.role !== "ADMIN") {
      return fail("You cannot demote your own account", 403);
    }

    const data: Record<string, unknown> = {};
    const auditActions: string[] = [];

    if (typeof body.active === "boolean") {
      if (id === auth.userId && body.active === false) {
        return fail("You cannot deactivate your own account", 403);
      }
      data.active = body.active;
      auditActions.push(body.active ? "activated" : "deactivated");
    }
    if (body.role && ["ADMIN", "MANAGER", "TECHNICIAN", "CASHIER", "VIEWER"].includes(body.role)) {
      data.role = body.role;
      auditActions.push(`role:${body.role}`);
    }
    if (body.name) data.name = String(body.name);
    if (body.branch !== undefined) {
      const b = typeof body.branch === "string" && body.branch.trim() ? body.branch.trim().slice(0, 60) : null;
      data.branch = b;
      auditActions.push(`branch:${b ?? "ALL"}`);
    }
    if (body.commissionRate !== undefined) {
      data.commissionRate = Math.min(100, Math.max(0, Number(body.commissionRate) || 0));
      auditActions.push(`commission:${data.commissionRate}%`);
    }

    if (typeof body.newPassword === "string" && body.newPassword.length >= 6) {
      data.password = await bcrypt.hash(body.newPassword, 10);
      auditActions.push("password_reset");
    }
    if (body.reset2FA === true) {
      data.twoFactorEnabled = false;
      data.twoFactorSecret = null;
      data.twoFactorRecoveryCodes = null;
      auditActions.push("2fa_reset");
    }

    const user = await prisma.user.update({
      where: { id },
      data,
      select: { id: true, name: true, email: true, role: true, branch: true, active: true, twoFactorEnabled: true, commissionRate: true },
    });

    if (body.revokeSessions === true || data.active === false || data.password) {
      await prisma.session.updateMany({ where: { userId: id, revoked: false }, data: { revoked: true } });
      auditActions.push("sessions_revoked");
    }

    await logAudit({
      userId: auth.userId,
      action: "user.updated",
      entity: "user",
      entityId: id,
      details: { actions: auditActions },
    });

    return ok({ user });
  } catch {
    return fail("Failed to update user", 500);
  }
}
