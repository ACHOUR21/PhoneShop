import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { calculateShiftMetrics } from "@/lib/cash-shift";
import { prisma } from "@/lib/prisma";

async function enrichActiveShift(shift: Record<string, unknown>) {
  const metrics = await calculateShiftMetrics({
    id: String(shift.id),
    userId: String(shift.userId),
    openingCash: Number(shift.openingCash) || 0,
    openedAt: shift.openedAt as Date | string,
    closedAt: (shift.closedAt as Date | string | null | undefined) ?? null,
  });
  return { ...shift, ...metrics };
}

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("sales.view");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  if (searchParams.get("active") === "1") {
    const open = await prisma.cashShift.findFirst({
      where: { tenantId: auth.tenantId, userId: auth.userId, status: "OPEN" },
      orderBy: { openedAt: "desc" },
    });
    return ok({ activeShift: open ? await enrichActiveShift(open) : null });
  }

  const shifts = await prisma.cashShift.findMany({
    where: { tenantId: auth.tenantId },
    include: { user: { select: { name: true } } },
    orderBy: { openedAt: "desc" },
    take: 30,
  });
  return ok({ data: shifts });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("sales.create");
  if (isAuthResponse(auth)) return auth;

  try {
    const existing = await prisma.cashShift.findFirst({
      where: { tenantId: auth.tenantId, userId: auth.userId, status: "OPEN" },
    });
    if (existing) return fail("You already have an open cash shift", 409);

    const body = await req.json();
    const openingCash = Math.max(0, Number(body?.openingCash) || 0);
    const shift = await prisma.cashShift.create({
      data: {
        tenantId: auth.tenantId,
        userId: auth.userId,
        status: "OPEN",
        openingCash,
        expectedCash: openingCash,
        notes: body?.notes ? String(body.notes) : null,
      },
    });

    await logAudit({
      userId: auth.userId,
      action: "shift.opened",
      entity: "cashShift",
      entityId: shift.id,
      details: { openingCash },
    });

    return ok({ shift }, 201);
  } catch (e) {
    console.error("open shift error", e);
    return fail("Failed to open cash shift", 500);
  }
}
