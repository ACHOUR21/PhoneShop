import { NextRequest } from "next/server";
import { isAuthResponse, ok, requireAuth } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;
  const sessions = await prisma.session.findMany({
    where: { userId: auth.userId },
    orderBy: { createdAt: "desc" },
    take: 25,
  });
  return ok({ sessions, currentSessionId: auth.sessionId ?? null });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json().catch(() => ({}));
    const session = await prisma.session.create({
      data: {
        userId: auth.userId,
        userAgent: typeof body.userAgent === "string" ? body.userAgent.slice(0, 255) : null,
        ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      },
    });
    return ok({ session }, 201);
  } catch {
    return ok({ session: null });
  }
}

// Revoke all other active sessions for the current user
export async function DELETE() {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  const where = auth.sessionId
    ? { userId: auth.userId, revoked: false, id: { not: auth.sessionId } }
    : { userId: auth.userId, revoked: false };

  const res = await prisma.session.updateMany({ where, data: { revoked: true } });
  await logAudit({
    userId: auth.userId,
    action: "auth.sessions_revoked_all",
    entity: "session",
    details: { count: res.count },
  });
  return ok({ revoked: res.count });
}
