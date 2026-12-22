import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireAuth } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json().catch(() => ({}));
    const password = String(body?.password ?? "");
    const user = await prisma.user.findUnique({ where: { id: auth.userId } });
    if (!user) return fail("User not found", 404);

    if (!password || !(await bcrypt.compare(password, user.password))) {
      return fail("Current password is required to disable 2FA", 403);
    }

    await prisma.user.update({
      where: { id: auth.userId },
      data: {
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorRecoveryCodes: null,
      },
    });

    await logAudit({
      userId: auth.userId,
      action: "auth.2fa_disabled",
      entity: "user",
      entityId: auth.userId,
    });

    return ok({ enabled: false });
  } catch {
    return fail("Failed to disable 2FA", 500);
  }
}
