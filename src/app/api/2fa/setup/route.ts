import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import QRCode from "qrcode";
import { fail, isAuthResponse, ok, requireAuth } from "@/lib/api-helpers";
import { encryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { buildOtpAuthUrl, generateSecret } from "@/lib/totp";

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  const user = await prisma.user.findUnique({ where: { id: auth.userId } });
  if (!user) return fail("User not found", 404);

  // If 2FA is already enabled, require current password before rotating secret
  if (user.twoFactorEnabled) {
    const body = await req.json().catch(() => ({}));
    const currentPassword = String(body?.currentPassword ?? "");
    if (!currentPassword || !(await bcrypt.compare(currentPassword, user.password))) {
      return fail("Current password is required to reconfigure 2FA", 403);
    }
  }

  const secret = generateSecret();
  const encrypted = encryptSecret(secret);
  await prisma.user.update({
    where: { id: auth.userId },
    data: { twoFactorSecret: encrypted, twoFactorEnabled: false },
  });

  const url = buildOtpAuthUrl(secret, auth.email);
  const qr = await QRCode.toDataURL(url, { width: 256, margin: 1 });
  return ok({ qr, secret });
}
