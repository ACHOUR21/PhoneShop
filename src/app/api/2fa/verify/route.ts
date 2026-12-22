import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireAuth } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { decryptSecret, generateRecoveryCodes } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { verifyTOTP } from "@/lib/totp";

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  const { code } = await req.json();
  const user = await prisma.user.findUnique({ where: { id: auth.userId } });
  if (!user?.twoFactorSecret) return fail("2FA not initialized", 400);

  const secret = decryptSecret(user.twoFactorSecret);
  if (!verifyTOTP(String(code ?? ""), secret)) {
    return fail("Invalid code", 422);
  }

  const recoveryCodes = generateRecoveryCodes(8);
  const hashedCodes = await Promise.all(recoveryCodes.map((c) => bcrypt.hash(c, 10)));

  await prisma.user.update({
    where: { id: auth.userId },
    data: {
      twoFactorEnabled: true,
      twoFactorRecoveryCodes: JSON.stringify(hashedCodes),
    },
  });

  await logAudit({
    userId: auth.userId,
    action: "auth.2fa_enabled",
    entity: "user",
    entityId: auth.userId,
  });

  return ok({ enabled: true, recoveryCodes });
}
