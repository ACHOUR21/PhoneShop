import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertBranchAccess } from "@/lib/repair-lifecycle";
import { assertTenantOwnership } from "@/lib/tenant";
import { repairTaskSchema } from "@/lib/validators";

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
      return fail("غير مصرح لك بالوصول إلى هذا الفرع", 403);
    }

    const body = await req.json();
    const parsed = repairTaskSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات العمل الفني غير صالحة", 422);
    }

    const d = parsed.data;
    const now = new Date();
    const task = await prisma.$transaction(async (tx) => {
      const created = await tx.repairTask.create({
        data: {
          repairId: id,
          title: d.title,
          type: d.type,
          status: d.type === "PAUSE" ? "PAUSED" : d.status,
          technicianId: d.technicianId || auth.userId,
          durationMinutes: d.durationMinutes,
          notes: d.notes || null,
          requiresApproval: d.type === "EXTRA_FAULT" ? true : d.requiresApproval,
          approved: false,
          startedAt: d.status === "IN_PROGRESS" || d.status === "DONE" ? now : null,
          completedAt: d.status === "DONE" ? now : null,
        },
        include: { technician: { select: { id: true, name: true } } },
      });

      // Automatically sync repair status for PAUSE or EXTRA_FAULT requiring approval
      let nextStatus = repair.status;
      if (d.type === "PAUSE" && !["DELIVERED", "CANCELLED"].includes(repair.status)) {
        nextStatus = "PAUSED";
      } else if (d.type === "EXTRA_FAULT" && !["DELIVERED", "CANCELLED"].includes(repair.status)) {
        nextStatus = "WAITING_APPROVAL";
      }

      if (nextStatus !== repair.status || !repair.startedAt) {
        await tx.repair.update({
          where: { id },
          data: {
            status: nextStatus,
            startedAt: repair.startedAt ?? (d.type === "STEP" ? now : null),
            history: {
              create: {
                fromStatus: repair.status,
                toStatus: nextStatus,
                changedById: auth.userId,
                note: `[${d.type}] ${d.title}${d.notes ? ` — ${d.notes}` : ""}`,
              },
            },
          },
        });
      }

      return created;
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "repair.task_added",
      entity: "repair",
      entityId: id,
      details: { ticketNumber: repair.ticketNumber, taskId: task.id, type: d.type, title: d.title },
    });

    return ok({ task }, 201);
  } catch (e) {
    console.error("create repair task error", e);
    return fail("فشل تسجيل الخطوة الفنية", 500);
  }
}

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
    const taskId = String(body?.taskId ?? "");
    if (!taskId) return fail("taskId required", 422);

    const existing = await prisma.repairTask.findFirst({ where: { id: taskId, repairId: id } });
    if (!existing) return fail("الخطوة الفنية غير موجودة", 404);

    const data: Record<string, unknown> = {};
    if (body.status && ["PENDING", "IN_PROGRESS", "PAUSED", "DONE", "REJECTED"].includes(body.status)) {
      data.status = body.status;
      if (body.status === "IN_PROGRESS" && !existing.startedAt) data.startedAt = new Date();
      if (body.status === "DONE") data.completedAt = new Date();
    }
    if (body.durationMinutes !== undefined) data.durationMinutes = Math.max(0, Number(body.durationMinutes) || 0);
    if (body.notes !== undefined) data.notes = body.notes ? String(body.notes) : null;
    if (body.approved !== undefined) data.approved = Boolean(body.approved);
    if (body.technicianId !== undefined) data.technicianId = body.technicianId || null;

    const task = await prisma.repairTask.update({
      where: { id: taskId },
      data,
      include: { technician: { select: { id: true, name: true } } },
    });

    return ok({ task });
  } catch (e) {
    console.error("update repair task error", e);
    return fail("فشل تحديث الخطوة الفنية", 500);
  }
}
