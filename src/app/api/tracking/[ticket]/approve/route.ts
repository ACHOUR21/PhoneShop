import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { broadcast } from "@/lib/sse";

// Public rate-limited customer endpoint to approve or reject a repair quote
export async function POST(req: NextRequest, { params }: { params: Promise<{ ticket: string }> }) {
  const ip = clientIpFromHeaders(req.headers);
  const rl = checkRateLimit(`quote-approve:${ip}`, 20, 15 * 60 * 1000);
  if (!rl.allowed) return fail("Too many requests", 429);

  try {
    const { ticket } = await params;
    const body = await req.json();
    const decision = body?.decision === "APPROVED" ? "APPROVED" : body?.decision === "REJECTED" ? "REJECTED" : null;
    if (!decision) return fail("decision must be APPROVED or REJECTED", 422);

    const repair = await prisma.repair.findUnique({
      where: { ticketNumber: decodeURIComponent(ticket).trim() },
      include: { customer: { select: { name: true } } },
    });
    if (!repair) return fail("Ticket not found", 404);

    if (repair.quoteStatus === "APPROVED" || repair.quoteStatus === "REJECTED") {
      return fail("Quote decision has already been recorded", 400);
    }
    const pendingStatuses = ["DIAGNOSED", "WAITING_APPROVAL"];
    const pendingQuoteStates = ["PENDING", "PENDING_APPROVAL"];
    if (!pendingStatuses.includes(repair.status) && !pendingQuoteStates.includes(repair.quoteStatus)) {
      return fail("No pending quote to approve for this ticket", 400);
    }

    const note = body?.note ? String(body.note).slice(0, 300) : null;
    const nextStatus =
      decision === "APPROVED"
        ? repair.status === "DIAGNOSED"
          ? "IN_REPAIR"
          : "APPROVED"
        : "REJECTED";

    // Also sync latest pending RepairQuote version if one exists
    const latestPendingQuote = await prisma.repairQuote.findFirst({
      where: { repairId: repair.id, status: "PENDING_APPROVAL" },
      orderBy: { version: "desc" },
    });
    if (latestPendingQuote) {
      await prisma.repairQuote.update({
        where: { id: latestPendingQuote.id },
        data: {
          status: decision,
          decidedAt: new Date(),
          decisionNotes: note ?? "Customer decision via public tracking",
        },
      });
    }

    const updated = await prisma.repair.update({
      where: { id: repair.id },
      data: {
        quoteStatus: decision,
        quoteRespondedAt: new Date(),
        status: nextStatus,
        history: {
          create: {
            fromStatus: repair.status,
            toStatus: nextStatus,
            note: `Customer ${decision} quote${note ? `: ${note}` : ""}`,
          },
        },
      },
    });

    const title = `Quote ${decision}: ${repair.ticketNumber}`;
    const message = `${repair.customer?.name ?? "Customer"} — ${repair.brand} ${repair.model}`;

    await prisma.notification.create({
      data: {
        tenantId: repair.tenantId ?? "default-tenant",
        title,
        message,
        type: decision === "APPROVED" ? "success" : "warning",
        link: `/repairs/${repair.id}`,
      },
    });

    broadcast({
      type: "repair.updated",
      title,
      message,
      link: `/repairs/${repair.id}`,
      data: { kind: "repair", id: repair.id, quoteStatus: decision, status: nextStatus },
    });

    return ok({ repair: updated });
  } catch (e) {
    console.error("quote approve error", e);
    return fail("Failed to record decision", 500);
  }
}
