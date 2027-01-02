import { NextRequest } from "next/server";
import QRCode from "qrcode";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertBranchAccess, calculateRepairPricing } from "@/lib/repair-lifecycle";
import { getShopSettings } from "@/lib/settings";
import { broadcast } from "@/lib/sse";
import { assertTenantOwnership } from "@/lib/tenant";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const repair = await prisma.repair.findUnique({
    where: { id },
    include: {
      customer: true,
      createdBy: { select: { id: true, name: true } },
      assignedTo: { select: { id: true, name: true } },
      deliveredBy: { select: { id: true, name: true } },
      parentRepair: { select: { id: true, ticketNumber: true, status: true, createdAt: true } },
      childRepairs: { select: { id: true, ticketNumber: true, status: true, isWarrantyRepair: true, createdAt: true } },
      history: { include: { changedBy: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
      parts: { include: { product: { select: { id: true, sku: true, name: true, quantity: true } } }, orderBy: { createdAt: "asc" } },
      photos: { orderBy: { createdAt: "asc" } },
      diagnoses: { include: { technician: { select: { id: true, name: true } } }, orderBy: { createdAt: "desc" } },
      quotes: {
        include: {
          createdBy: { select: { id: true, name: true } },
          decidedBy: { select: { id: true, name: true } },
        },
        orderBy: { version: "desc" },
      },
      tasks: { include: { technician: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } },
      qualityChecks: { include: { checkedBy: { select: { id: true, name: true } } }, orderBy: { checkedAt: "asc" } },
      payments: { include: { receivedBy: { select: { id: true, name: true } } }, orderBy: { paidAt: "desc" } },
      warranties: { include: { inspectedBy: { select: { id: true, name: true } } }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!repair || !assertTenantOwnership(repair.tenantId, auth.tenantId)) {
    return fail("ملف الإصلاح غير موجود", 404);
  }

  if (!(await assertBranchAccess(auth, repair.branch))) {
    return fail("غير مصرح لك بالوصول إلى طلبات هذا الفرع", 403);
  }

  const customerHistory = await prisma.repair.findMany({
    where: { tenantId: auth.tenantId, customerId: repair.customerId, id: { not: repair.id } },
    select: { id: true, ticketNumber: true, brand: true, model: true, issue: true, status: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 10,
  });

  const pricing = calculateRepairPricing(repair, repair.parts ?? [], repair.payments ?? []);

  const origin = req.nextUrl.origin || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const trackingUrl = `${origin}/tracking?ticket=${encodeURIComponent(repair.ticketNumber)}`;
  const qrCode = await QRCode.toDataURL(trackingUrl, { width: 160, margin: 1 }).catch(() => null);
  const shop = await getShopSettings();

  return ok({ repair, customerHistory, pricing, qrCode, trackingUrl, shop });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.repair.findUnique({
      where: { id },
      include: { parts: true, payments: true },
    });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("ملف الإصلاح غير موجود", 404);
    }

    if (!(await assertBranchAccess(auth, existing.branch))) {
      return fail("غير مصرح لك بتعديل طلبات هذا الفرع", 403);
    }

    const body = await req.json();
    const allowed = [
      "branch",
      "deviceType",
      "brand",
      "model",
      "color",
      "serial",
      "batteryLevel",
      "unlockConsent",
      "unlockConsentNote",
      "accessories",
      "deviceCondition",
      "conditionNotes",
      "issue",
      "diagnosis",
      "priority",
      "assignedToId",
      "estimatedCost",
      "laborCost",
      "extraServicesCost",
      "discount",
      "tax",
      "finalCost",
      "deposit",
      "warrantyDays",
      "requiresApproval",
      "dueDate",
      "notifiedAt",
      "notifyMethod",
      "notes",
      "customValuesJson",
    ] as const;
    const data: Record<string, unknown> = {};
    for (const key of allowed) {
      if (body[key] !== undefined) data[key] = body[key] === "" ? null : body[key];
    }
    if (data.dueDate && typeof data.dueDate === "string") data.dueDate = new Date(data.dueDate);
    if (data.notifiedAt && typeof data.notifiedAt === "string") data.notifiedAt = new Date(data.notifiedAt);

    // Recalculate totals and payment status cleanly
    const pricing = calculateRepairPricing(
      {
        laborCost: Number(data.laborCost ?? existing.laborCost) || 0,
        extraServicesCost: Number(data.extraServicesCost ?? existing.extraServicesCost) || 0,
        discount: Number(data.discount ?? existing.discount) || 0,
        tax: Number(data.tax ?? existing.tax) || 0,
        estimatedCost: Number(data.estimatedCost ?? existing.estimatedCost) || 0,
        finalCost: Number(data.finalCost ?? existing.finalCost) || 0,
        deposit: Number(data.deposit ?? existing.deposit) || 0,
        paidAmount: Number(existing.paidAmount ?? 0),
      },
      existing.parts ?? [],
      existing.payments ?? []
    );

    if (
      data.laborCost !== undefined ||
      data.extraServicesCost !== undefined ||
      data.discount !== undefined ||
      data.tax !== undefined
    ) {
      data.finalCost = pricing.customerTotal;
    }
    data.paidAmount = pricing.paidAmount;
    data.paymentStatus = pricing.paymentStatus;

    const repair = await prisma.repair.update({ where: { id }, data });

    // Notify technician if newly assigned
    if (data.assignedToId && data.assignedToId !== existing.assignedToId) {
      await prisma.notification.create({
        data: {
          tenantId: auth.tenantId,
          userId: String(data.assignedToId),
          title: `تم إسناد طلب إصلاح ${existing.ticketNumber}`,
          message: `${repair.brand} ${repair.model}`,
          type: "repair",
          link: `/repairs/${id}`,
        },
      });
      broadcast({
        type: "repair.updated",
        title: `إسناد طلب ${existing.ticketNumber}`,
        message: `${repair.brand} ${repair.model}`,
        link: `/repairs/${id}`,
        userId: String(data.assignedToId),
        data: { kind: "repair", id },
      });
    }

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "repair.updated",
      entity: "repair",
      entityId: id,
      details: { ticketNumber: existing.ticketNumber, updatedFields: Object.keys(data) },
    });

    return ok({ repair, pricing });
  } catch (e) {
    console.error("patch repair error", e);
    return fail("فشل تحديث بيانات الإصلاح", 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.delete");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.repair.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("ملف الإصلاح غير موجود", 404);
    }
    if (!(await assertBranchAccess(auth, existing.branch))) {
      return fail("غير مصرح لك بحذف طلبات هذا الفرع", 403);
    }
    const deleted = await prisma.repair.delete({ where: { id } });
    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "repair.deleted",
      entity: "repair",
      entityId: id,
      details: { ticketNumber: deleted.ticketNumber },
    });
    return ok({ deleted: true });
  } catch {
    return fail("فشل حذف ملف الإصلاح", 500);
  }
}
