import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { generateSecureToken, sha256 } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const ip = clientIpFromHeaders(req.headers);
  const rl = checkRateLimit(`forgot:${ip}`, 5, 15 * 60 * 1000);
  if (!rl.allowed) {
    return fail("Too many requests. Please try again later.", 429);
  }

  try {
    const { email } = await req.json();
    if (typeof email === "string" && email.includes("@")) {
      const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
      if (user && user.active) {
        const rawToken = generateSecureToken(32);
        const tokenHash = sha256(rawToken);
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

        await prisma.passwordResetToken.create({
          data: { userId: user.id, tokenHash, expiresAt },
        });

        const baseUrl = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
        const resetUrl = `${baseUrl.replace(/\/$/, "")}/reset-password?token=${rawToken}`;

        // Send via Resend if configured; otherwise log link in server console for self-hosted admins
        if (process.env.RESEND_API_KEY) {
          const from = process.env.EMAIL_FROM || "PhoneShop Pro <noreply@phoneshop.local>";
          await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from,
              to: [user.email],
              subject: "Password Reset — PhoneShop Pro",
              html: `<p>Click the link below to reset your password (valid for 1 hour):</p><p><a href="${resetUrl}">${resetUrl}</a></p>`,
            }),
          }).catch((e) => console.error("[forgot-password] email send failed:", e));
        } else if (process.env.NODE_ENV !== "production") {
          console.log(`[forgot-password] reset link for ${user.email}: ${resetUrl}`);
        }

        await logAudit({
          userId: user.id,
          action: "auth.forgot_password_requested",
          entity: "user",
          entityId: user.id,
          ip,
        });
      }
    }
  } catch (e) {
    console.error("[forgot-password] error:", e);
  }
  // Always return ok without leaking whether the email exists
  return ok({ sent: true });
}
