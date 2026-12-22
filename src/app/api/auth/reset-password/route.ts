import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { sha256 } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const ip = clientIpFromHeaders(req.headers);
  const rl = checkRateLimit(`reset:${ip}`, 10, 15 * 60 * 1000);
  if (!rl.allowed) {
    return fail("Too many attempts. Please try again later.", 429);
  }

  try {
    const body = await req.json();
    const token = String(body?.token ?? "").trim();
    const password = String(body?.password ?? "");

    if (!token || password.length < 6) {
      return fail("Valid token and password (min 6 characters) are required", 422);
    }

    const tokenHash = sha256(token);
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });

    if (!record || record.usedAt || new Date(record.expiresAt).getTime() < Date.now()) {
      return fail("Reset link is invalid or has expired", 400);
    }

    const hashed = await bcrypt.hash(password, 10);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: record.userId },
        data: { password: hashed },
      });
      await tx.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      });
      // Revoke all active sessions after password reset
      await tx.session.updateMany({
        where: { userId: record.userId, revoked: false },
        data: { revoked: true },
      });
    });

    await logAudit({
      userId: record.userId,
      action: "auth.password_reset",
      entity: "user",
      entityId: record.userId,
      ip,
    });

    return ok({ reset: true });
  } catch (e) {
    console.error("reset-password error", e);
    return fail("Failed to reset password", 500);
  }
}
