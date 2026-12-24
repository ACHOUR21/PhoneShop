import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertBranchAccess } from "@/lib/repair-lifecycle";
import { assertTenantOwnership } from "@/lib/tenant";
import { repairDiagnosisSchema } from "@/lib/validators";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const repair = await prisma.repair.findUnique({ where: { id } });
    if (!repair || !assertTenantOwnership(repair.tenantId, auth.tenantId)) {
      return fail("ملف الإصلاح غير موجود", 404);
    }
    if (!(await assertBranchAccess(auth, repair.branch))) {
      return fail("غير مصرح لك بتشخيص طلبات هذا الفرع", 403);
    }

    const body = await req.json();
    const parsed = repairDiagnosisSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات التشخيص غير مكتملة", 422);
    }

    const d = parsed.data;
    const totalEstimate = d.partsCostEstimate + d.laborCostEstimate;

    const result = await prisma.$transaction(async (tx) => {
      const diagnosis = await tx.repairDiagnosis.create({
        data: {
          repairId: id,
          technicianId: auth.userId,
          reportedIssue: d.reportedIssue,
          observedSymptoms: d.observedSymptoms || null,
          discoveredFault: d.discoveredFault,
          testMeasurements: d.testMeasurements || null,
          probableCause: d.probableCause || null,
          proposedRepair: d.proposedRepair,
          requiredParts: d.requiredParts || null,
          partsCostEstimate: d.partsCostEstimate,
          laborCostEstimate: d.laborCostEstimate,
          totalEstimate,
          estimatedMinutes: d.estimatedMinutes,
          notes: d.notes || null,
        },
        include: { technician: { select: { id: true, name: true } } },
      });

      const nextStatus = repair.status === "RECEIVED" ? "DIAGNOSED" : repair.status;
      await tx.repair.update({
        where: { id },
        data: {
          diagnosis: d.discoveredFault,
          estimatedCost: totalEstimate > 0 ? totalEstimate : repair.estimatedCost,
          laborCost: d.laborCostEstimate > 0 ? d.laborCostEstimate : repair.laborCost,
          status: nextStatus,
          history: {
            create: {
              fromStatus: repair.status,
              toStatus: nextStatus,
              changedById: auth.userId,
              note: `تشخيص فني جديد: ${d.discoveredFault} (تقدير: ${totalEstimate})`,
            },
          },
        },
      });

      return diagnosis;
    });

    await logAudit({
      userId: auth.userId,
      action: "repair.diagnosed",
      entity: "repair",
      entityId: id,
      details: { ticketNumber: repair.ticketNumber, diagnosisId: result.id, totalEstimate },
    });

    return ok({ diagnosis: result }, 201);
  } catch (e) {
    console.error("create diagnosis error", e);
    return fail("فشل حفظ التشخيص الفني", 500);
  }
}
