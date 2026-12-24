import { NextRequest } from "next/server";
import { isAuthResponse, ok, requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const limit = Math.min(50, Math.max(1, Number(searchParams.get("limit")) || 20));

  const where = { tenantId: auth.tenantId, OR: [{ userId: null }, { userId: auth.userId }] };
  const [rawNotifications, userReads] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: limit }),
    prisma.notificationRead.findMany({
      where: { userId: auth.userId },
      select: { notificationId: true },
    }),
  ]);

  const readSet = new Set(userReads.map((r) => String(r.notificationId)));
  const notifications = rawNotifications.map((n) => ({
    ...n,
    read: n.userId ? Boolean(n.read) || readSet.has(String(n.id)) : readSet.has(String(n.id)),
  }));
  const unread = notifications.filter((n) => !n.read).length;

  return ok({ notifications, unread });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  const body = await req.json().catch(() => ({}));
  const singleId = typeof body?.id === "string" ? body.id : null;

  if (singleId) {
    const notif = await prisma.notification.findUnique({ where: { id: singleId } });
    if (notif && assertTenantOwnership(notif.tenantId, auth.tenantId)) {
      if (notif.userId === auth.userId) {
        await prisma.notification.update({ where: { id: singleId }, data: { read: true } });
      }
      const existing = await prisma.notificationRead.findFirst({
        where: { notificationId: singleId, userId: auth.userId },
      });
      if (!existing) {
        await prisma.notificationRead.create({
          data: { notificationId: singleId, userId: auth.userId },
        });
      }
    }
    return ok({ marked: true });
  }

  // Mark all visible notifications as read ONLY for this user in their tenant
  const visible = await prisma.notification.findMany({
    where: { tenantId: auth.tenantId, OR: [{ userId: null }, { userId: auth.userId }] },
    select: { id: true, userId: true },
    take: 200,
  });

  await prisma.notification.updateMany({
    where: { tenantId: auth.tenantId, userId: auth.userId, read: false },
    data: { read: true },
  });

  const existingReads = await prisma.notificationRead.findMany({
    where: { userId: auth.userId },
    select: { notificationId: true },
  });
  const already = new Set(existingReads.map((r) => String(r.notificationId)));

  for (const n of visible) {
    if (!already.has(String(n.id))) {
      await prisma.notificationRead.create({
        data: { notificationId: n.id, userId: auth.userId },
      });
    }
  }

  return ok({ marked: true });
}
