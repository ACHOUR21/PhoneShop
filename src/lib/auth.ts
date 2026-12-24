// ============================================================
// PhoneShop Pro - NextAuth configuration
// Credentials + Encrypted TOTP 2FA + Recovery Codes + Real Session Revocation
// ============================================================

import bcrypt from "bcryptjs";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { logAudit } from "./audit";
import { decryptSecret } from "./crypto";
import { prisma } from "./prisma";
import { checkRateLimit } from "./rate-limit";
import { verifyTOTP } from "./totp";

if (!process.env.NEXTAUTH_URL && process.env.RENDER_EXTERNAL_URL) {
  process.env.NEXTAUTH_URL = process.env.RENDER_EXTERNAL_URL;
}

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt", maxAge: 60 * 60 * 12 },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        totpCode: { label: "2FA code", type: "text" },
      },
      async authorize(credentials, req) {
        if (!credentials?.email || !credentials?.password) return null;
        const email = credentials.email.toLowerCase().trim();

        // Rate limit: max 10 login attempts per 5 minutes per email
        const rl = checkRateLimit(`login:${email}`, 10, 5 * 60 * 1000);
        if (!rl.allowed) {
          throw new Error("TOO_MANY_ATTEMPTS");
        }

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user || !user.active) return null;

        const valid = await bcrypt.compare(credentials.password, user.password);
        if (!valid) return null;

        if (user.twoFactorEnabled) {
          if (!user.twoFactorSecret) return null;
          const provided = (credentials.totpCode ?? "").trim();
          if (!provided) throw new Error("INVALID_2FA");

          const secret = decryptSecret(user.twoFactorSecret);
          let ok2FA = verifyTOTP(provided, secret);

          // Fallback: check one-time recovery codes (format XXXX-XXXX)
          if (!ok2FA && user.twoFactorRecoveryCodes) {
            try {
              const hashes = JSON.parse(user.twoFactorRecoveryCodes) as string[];
              const normalized = provided.toUpperCase();
              for (let i = 0; i < hashes.length; i++) {
                if (await bcrypt.compare(normalized, hashes[i])) {
                  ok2FA = true;
                  hashes.splice(i, 1);
                  await prisma.user.update({
                    where: { id: user.id },
                    data: { twoFactorRecoveryCodes: JSON.stringify(hashes) },
                  });
                  break;
                }
              }
            } catch {
              /* malformed recovery codes */
            }
          }

          if (!ok2FA) {
            throw new Error("INVALID_2FA");
          }
        }

        // Create a real DB session record tied to this JWT so revocation works immediately
        const headers = req?.headers as Record<string, string | undefined> | undefined;
        const userAgent = headers?.["user-agent"]?.slice(0, 255) ?? null;
        const ip = headers?.["x-forwarded-for"]?.split(",")[0]?.trim() ?? headers?.["x-real-ip"] ?? null;

        const dbSession = await prisma.session.create({
          data: { userId: user.id, userAgent, ip },
        });

        await logAudit({
          userId: user.id,
          action: "auth.login",
          entity: "user",
          entityId: user.id,
          ip,
        });

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          tenantId: user.tenantId ?? "default-tenant",
          isSuperAdmin: Boolean(user.isSuperAdmin),
          language: user.language,
          sessionId: dbSession.id,
        } as { id: string; name: string; email: string };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user) {
        const u = user as { id: string; role?: string; tenantId?: string; isSuperAdmin?: boolean; language?: string; sessionId?: string };
        token.id = u.id;
        token.role = u.role ?? "VIEWER";
        token.tenantId = u.tenantId ?? "default-tenant";
        token.isSuperAdmin = Boolean(u.isSuperAdmin);
        token.language = u.language ?? "ar";
        token.sessionId = u.sessionId ?? null;
        token.revoked = false;
      }

      if (trigger === "update" && session) {
        if ((session as { language?: string }).language) token.language = (session as { language: string }).language;
        if ((session as { name?: string }).name) token.name = (session as { name: string }).name;
      }

      // Live verification against DB: check user active + session not revoked + sync role/tenant changes
      if (token.id) {
        try {
          const dbUser = await prisma.user.findUnique({
            where: { id: String(token.id) },
            select: { active: true, role: true, tenantId: true, isSuperAdmin: true },
          });
          if (!dbUser || !dbUser.active) {
            token.revoked = true;
            return token;
          }
          token.role = dbUser.role;
          token.tenantId = dbUser.tenantId ?? "default-tenant";
          token.isSuperAdmin = Boolean(dbUser.isSuperAdmin);

          if (token.sessionId) {
            const dbSession = await prisma.session.findUnique({
              where: { id: String(token.sessionId) },
              select: { revoked: true },
            });
            if (!dbSession || dbSession.revoked) {
              token.revoked = true;
            }
          }
        } catch {
          /* keep existing token on transient DB error */
        }
      }

      return token;
    },
    async session({ session, token }) {
      if (token.revoked) {
        return { ...session, user: undefined } as unknown as typeof session;
      }
      if (session.user) {
        (session.user as { id?: string }).id = token.id as string;
        (session.user as { role?: string }).role = (token.role as string) ?? "VIEWER";
        (session.user as { tenantId?: string }).tenantId = (token.tenantId as string) ?? "default-tenant";
        (session.user as { isSuperAdmin?: boolean }).isSuperAdmin = Boolean(token.isSuperAdmin);
        (session.user as { language?: string }).language = (token.language as string) ?? "ar";
        (session.user as { sessionId?: string | null }).sessionId = (token.sessionId as string | null) ?? null;
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};
