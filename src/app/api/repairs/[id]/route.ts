import { NextRequest } from "next/server";
import QRCode from "qrcode";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { getShopSettings } from "@/lib/settings";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const repair = await prisma.repair.findUnique({
    where: { id },
    include: {
      customer: true,
      assignedTo: { select: { id: true, name: true } },
      history: { include: { changedBy: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
      parts: { include: { product: { select: { id: true, sku: true, name: true } } }, orderBy: { createdAt: "asc" } },
      photos: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!repair) return fail("Repair not found", 404);

  const origin = req.nextUrl.origin || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const trackingUrl = `${origin}/tracking?ticket=${encodeURIComponent(repair.ticketNumber)}`;
  const qrCode = await QRCode.toDataURL(trackingUrl, { width: 160, margin: 1 }).catch(() => null);
  const shop = await getShopSettings();

  return ok({ repair, qrCode, trackingUrl, shop });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.repair.findUnique({ where: { id } });
    if (!existing) return fail("Repair not found", 404);

    const body = await req.json();
    const allowed = [
      "deviceType",
      "brand",
      "model",
      "serial",
      "passcode",
      "accessories",
      "conditionNotes",
      "issue",
      "diagnosis",
      "priority",
      "assignedToId",
      "estimatedCost",
      "finalCost",
      "deposit",
      "warrantyDays",
      "dueDate",
      "notes",
    ] as const;
    const data: Record<string, unknown> = {};
    for (const key of allowed) {
      if (body[key] !== undefined) data[key] = body[key] === "" ? null : body[key];
    }
    if (data.dueDate && typeof data.dueDate === "string") data.dueDate = new Date(data.dueDate);

    // Sync paymentStatus if costs or deposit changed
    const nextFinal = Number(data.finalCost ?? existing.finalCost) || 0;
    const nextEst = Number(data.estimatedCost ?? existing.estimatedCost) || 0;
    const nextDeposit = Number(data.deposit ?? existing.deposit) || 0;
    const nextPaid = Math.max(Number(existing.paidAmount ?? 0), nextDeposit);
    const bill = nextFinal || nextEst;
    data.paidAmount = nextPaid;
    data.paymentStatus = nextPaid <= 0 ? "UNPAID" : bill > 0 && nextPaid >= bill ? "PAID" : "PARTIAL";

    const repair = await prisma.repair.update({ where: { id }, data });
    return ok({ repair });
  } catch {
    return fail("Failed to update repair", 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.delete");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const deleted = await prisma.repair.delete({ where: { id } });
    await logAudit({
      userId: auth.userId,
      action: "repair.deleted",
      entity: "repair",
      entityId: id,
      details: { ticketNumber: deleted.ticketNumber },
    });
    return ok({ deleted: true });
  } catch {
    return fail("Failed to delete repair", 500);
  }
}
