import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { getSetting } from "@/lib/settings";
import { broadcast } from "@/lib/sse";
import { generateTicketNumber } from "@/lib/utils";

const claimSchema = z.object({
  issue: z.string().min(3, "Describe the warranty issue").max(1500),
  notes: z.string().max(1500).optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.create");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const orig = await prisma.repair.findUnique({
      where: { id },
      include: { customer: { select: { id: true, name: true } } },
    });
    if (!orig) return fail("Original repair not found", 404);

    const body = await req.json();
    const parsed = claimSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Invalid input", 422);
    }

    const warrantyDays = Number(orig.warrantyDays) || 0;
    const baseDate = new Date((orig.returnedAt ?? orig.updatedAt ?? orig.createdAt) as Date | string);
    const expiresAt = warrantyDays > 0 ? new Date(baseDate.getTime() + warrantyDays * 86_400_000) : null;
    const inWarranty = Boolean(expiresAt && expiresAt.getTime() >= Date.now());

    const prefix = (await getSetting("ticket_prefix")) || "R";
    const claimTicket = generateTicketNumber(prefix);

    const claim = await prisma.$transaction(async (tx) => {
      const created = await tx.repair.create({
        data: {
          ticketNumber: claimTicket,
          customerId: orig.customerId,
          deviceType: orig.deviceType,
          brand: orig.brand,
          model: orig.model,
          serial: orig.serial || null,
          passcode: orig.passcode || null,
          issue: `[WARRANTY: ${orig.ticketNumber}] ${parsed.data.issue.trim()}`,
          status: "RECEIVED",
          priority: "HIGH",
          assignedToId: orig.assignedToId || null,
          estimatedCost: 0,
          finalCost: 0,
          deposit: 0,
          paidAmount: 0,
          paymentStatus: "UNPAID",
          warrantyDays: 0,
          notes: [
            `Warranty claim for ${orig.ticketNumber} (${inWarranty ? "Active Warranty" : "Out of Warranty"}).`,
            `Original issue: ${orig.issue}`,
            parsed.data.notes?.trim() || "",
          ]
            .filter(Boolean)
            .join("\n"),
          history: {
            create: {
              toStatus: "RECEIVED",
              changedById: auth.userId,
              note: `Warranty claim created from ${orig.ticketNumber}`,
            },
          },
        },
        include: { customer: { select: { name: true } } },
      });

      await tx.repairStatusHistory.create({
        data: {
          repairId: orig.id,
          fromStatus: orig.status,
          toStatus: orig.status,
          changedById: auth.userId,
          note: `Warranty claim opened: ${claimTicket}`,
        },
      });

      return created;
    });

    await logAudit({
      userId: auth.userId,
      action: "repair.warranty_claim",
      entity: "repair",
      entityId: claim.id,
      details: {
        originalRepairId: orig.id,
        originalTicket: orig.ticketNumber,
        claimTicket: claim.ticketNumber,
        inWarranty,
      },
    });

    await prisma.notification.create({
      data: {
        title: `Warranty claim ${claim.ticketNumber}`,
        message: `${orig.customer.name} — ${orig.brand} ${orig.model} (${orig.ticketNumber})`,
        type: "warning",
        link: `/repairs/${claim.id}`,
      },
    });
    broadcast({
      type: "repair.created",
      title: `Warranty claim ${claim.ticketNumber}`,
      message: `${orig.customer.name} — ${orig.brand} ${orig.model}`,
      link: `/repairs/${claim.id}`,
      data: { kind: "repair", id: claim.id },
    });

    return ok({ repair: claim, inWarranty, expiresAt }, 201);
  } catch (e) {
    console.error("warranty claim error", e);
    return fail("Failed to create warranty claim", 500);
  }
}
