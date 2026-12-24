import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertBranchAccess } from "@/lib/repair-lifecycle";
import { getSetting } from "@/lib/settings";
import { broadcast } from "@/lib/sse";
import { assertTenantOwnership } from "@/lib/tenant";
import { generateTicketNumber } from "@/lib/utils";

const claimSchema = z.object({
  issue: z.string().min(3, "يرجى وصف العطل الجديد").max(1500),
  notes: z.string().max(1500).optional(),
  inspectionResult: z.enum(["APPROVED", "REJECTED", "PENDING"]).optional(),
  inspectionReason: z.string().max(1000).optional(),
});

const inspectSchema = z.object({
  warrantyId: z.string().min(1),
  claimCheckResult: z.enum(["APPROVED", "REJECTED"]),
  claimDecisionReason: z.string().min(3, "يرجى ذكر سبب قرار فحص الضمان").max(1000),
});

// Record warranty inspection result (Approved vs Rejected with explicit reason)
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const repair = await prisma.repair.findUnique({ where: { id } });
    if (!repair || !assertTenantOwnership(repair.tenantId, auth.tenantId)) {
      return fail("ملف الإصلاح غير موجود", 404);
    }
    if (!(await assertBranchAccess(auth, repair.branch))) {
      return fail("غير مصرح لك بالوصول إلى هذا الفرع", 403);
    }

    const body = await req.json();
    const parsed = inspectSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات فحص الضمان غير صالحة", 422);
    }

    const existing = await prisma.repairWarranty.findFirst({
      where: { id: parsed.data.warrantyId, repairId: id },
    });
    if (!existing) return fail("سجل الضمان غير موجود", 404);

    const updated = await prisma.repairWarranty.update({
      where: { id: existing.id },
      data: {
        claimCheckResult: parsed.data.claimCheckResult,
        claimDecisionReason: parsed.data.claimDecisionReason.trim(),
        inspectedById: auth.userId,
        inspectedAt: new Date(),
        status: parsed.data.claimCheckResult === "APPROVED" ? "CLAIMED" : existing.status,
      },
      include: { inspectedBy: { select: { id: true, name: true } } },
    });

    await prisma.repairStatusHistory.create({
      data: {
        repairId: id,
        fromStatus: repair.status,
        toStatus: repair.status,
        changedById: auth.userId,
        note: `فحص الضمان: ${parsed.data.claimCheckResult} — ${parsed.data.claimDecisionReason.trim()}`,
      },
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "repair.warranty_inspected",
      entity: "repair",
      entityId: id,
      details: {
        ticketNumber: repair.ticketNumber,
        warrantyId: existing.id,
        result: parsed.data.claimCheckResult,
        reason: parsed.data.claimDecisionReason.trim(),
      },
    });

    return ok({ warranty: updated });
  } catch (e) {
    console.error("warranty inspect error", e);
    return fail("فشل حفظ قرار فحص الضمان", 500);
  }
}

// Create a linked re-repair / warranty claim ticket referencing the original repair
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.create");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const orig = await prisma.repair.findUnique({
      where: { id },
      include: {
        customer: { select: { id: true, name: true } },
        warranties: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!orig || !assertTenantOwnership(orig.tenantId, auth.tenantId)) {
      return fail("ملف الإصلاح الأصلي غير موجود", 404);
    }
    if (!(await assertBranchAccess(auth, orig.branch))) {
      return fail("غير مصرح لك بالوصول إلى هذا الفرع", 403);
    }

    const body = await req.json();
    const parsed = claimSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات طلب إعادة الإصلاح غير صالحة", 422);
    }

    const latestWarranty = (orig.warranties ?? [])[0] ?? null;
    const warrantyDays = Number(latestWarranty?.warrantyDays ?? orig.warrantyDays) || 0;
    const baseDate = new Date((latestWarranty?.startsAt ?? orig.returnedAt ?? orig.updatedAt ?? orig.createdAt) as Date | string);
    const expiresAt = latestWarranty?.endsAt
      ? new Date(latestWarranty.endsAt)
      : warrantyDays > 0
        ? new Date(baseDate.getTime() + warrantyDays * 86_400_000)
        : null;
    const withinPeriod = Boolean(expiresAt && expiresAt.getTime() >= Date.now());

    // Coverage is NOT automatic: requires explicit APPROVED inspection result (or records PENDING / REJECTED)
    const inspectionResult = parsed.data.inspectionResult ?? latestWarranty?.claimCheckResult ?? "PENDING";
    const isCovered = withinPeriod && inspectionResult === "APPROVED";

    const prefix = (await getSetting("ticket_prefix")) || "REP";
    const claimTicket = generateTicketNumber(prefix);

    const claim = await prisma.$transaction(async (tx) => {
      if (latestWarranty && parsed.data.inspectionResult && parsed.data.inspectionResult !== "PENDING") {
        await tx.repairWarranty.update({
          where: { id: latestWarranty.id },
          data: {
            claimCheckResult: parsed.data.inspectionResult,
            claimDecisionReason: parsed.data.inspectionReason?.trim() || null,
            inspectedById: auth.userId,
            inspectedAt: new Date(),
            status: isCovered ? "CLAIMED" : latestWarranty.status,
          },
        });
      }

      const created = await tx.repair.create({
        data: {
          tenantId: auth.tenantId,
          ticketNumber: claimTicket,
          branch: orig.branch || "Main",
          createdById: auth.userId,
          parentRepairId: orig.id,
          isWarrantyRepair: isCovered,
          customerId: orig.customerId,
          deviceType: orig.deviceType,
          brand: orig.brand,
          model: orig.model,
          color: orig.color || null,
          serial: orig.serial || null,
          issue: `[${isCovered ? "ضمان" : "إعادة إصلاح"}: ${orig.ticketNumber}] ${parsed.data.issue.trim()}`,
          status: "RECEIVED",
          priority: "HIGH",
          assignedToId: orig.assignedToId || null,
          estimatedCost: 0,
          finalCost: 0,
          deposit: 0,
          paidAmount: 0,
          paymentStatus: "UNPAID",
          warrantyDays: 0,
          requiresApproval: !isCovered,
          notes: [
            `طلب مرتبط بالملف الأصلي ${orig.ticketNumber} (${isCovered ? "مشمول بالضمان بعد الفحص" : `فحص الضمان: ${inspectionResult}`}).`,
            parsed.data.inspectionReason ? `سبب قرار الضمان: ${parsed.data.inspectionReason.trim()}` : "",
            `العطل الأصلي: ${orig.issue}`,
            parsed.data.notes?.trim() || "",
          ]
            .filter(Boolean)
            .join("\n"),
          history: {
            create: {
              toStatus: "RECEIVED",
              changedById: auth.userId,
              note: `تم فتح طلب إعادة إصلاح مرتبط بـ ${orig.ticketNumber} (${isCovered ? "تحت الضمان" : inspectionResult})`,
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
          note: `تم فتح طلب إعادة إصلاح: ${claimTicket} (${isCovered ? "ضمان مقبول" : inspectionResult})`,
        },
      });

      return created;
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "repair.warranty_claim",
      entity: "repair",
      entityId: claim.id,
      details: {
        originalRepairId: orig.id,
        originalTicket: orig.ticketNumber,
        claimTicket: claim.ticketNumber,
        withinPeriod,
        inspectionResult,
        isCovered,
      },
    });

    await prisma.notification.create({
      data: {
        tenantId: auth.tenantId,
        title: `طلب ضمان / إعادة إصلاح ${claim.ticketNumber}`,
        message: `${orig.customer.name} — ${orig.brand} ${orig.model} (${orig.ticketNumber})`,
        type: "warning",
        link: `/repairs/${claim.id}`,
      },
    });
    broadcast({
      type: "repair.created",
      title: `طلب إعادة إصلاح ${claim.ticketNumber}`,
      message: `${orig.customer.name} — ${orig.brand} ${orig.model}`,
      link: `/repairs/${claim.id}`,
      data: { kind: "repair", id: claim.id },
    });

    return ok({ repair: claim, withinPeriod, isCovered, expiresAt }, 201);
  } catch (e) {
    console.error("warranty claim error", e);
    return fail("فشل إنشاء طلب الضمان / إعادة الإصلاح", 500);
  }
}
