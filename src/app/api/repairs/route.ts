import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { saveRepairPhotoFromDataUrl } from "@/lib/photo-storage";
import { prisma } from "@/lib/prisma";
import { getUserBranch } from "@/lib/repair-lifecycle";
import { getSetting, getShopSettings } from "@/lib/settings";
import { broadcast } from "@/lib/sse";
import { assertTenantQuota } from "@/lib/tenant";
import { generateTicketNumber } from "@/lib/utils";
import { repairSchema } from "@/lib/validators";

const CLOSED_STATUSES = ["DELIVERED", "CANCELLED", "UNREPAIRABLE"];

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("repairs.view");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const search = (searchParams.get("search") ?? "").trim();
  const status = (searchParams.get("status") ?? "").trim();
  const priority = (searchParams.get("priority") ?? "").trim();
  const assignedToId = (searchParams.get("assignedToId") ?? "").trim();
  const branchParam = (searchParams.get("branch") ?? "").trim();
  const from = (searchParams.get("from") ?? "").trim();
  const to = (searchParams.get("to") ?? "").trim();
  const overdueOnly = searchParams.get("overdue") === "1";
  const openOnly = searchParams.get("open") === "1";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit")) || 20));

  const userBranch = await getUserBranch(auth.userId);
  const effectiveBranch = userBranch ?? (branchParam || null);

  const baseWhere: Record<string, unknown> = { tenantId: auth.tenantId };
  if (effectiveBranch) baseWhere.branch = effectiveBranch;

  const where: Record<string, unknown> = { ...baseWhere };
  if (status) where.status = status;
  if (openOnly) where.status = { notIn: CLOSED_STATUSES };
  if (priority) where.priority = priority;
  if (assignedToId) where.assignedToId = assignedToId;
  if (overdueOnly) {
    where.dueDate = { lt: new Date() };
    where.status = { notIn: CLOSED_STATUSES };
  }
  if (from || to) {
    const range: Record<string, Date> = {};
    if (from) range.gte = new Date(from);
    if (to) {
      const end = new Date(to);
      end.setHours(23, 59, 59, 999);
      range.lte = end;
    }
    where.createdAt = range;
  }
  if (search) {
    where.OR = [
      { ticketNumber: { contains: search } },
      { brand: { contains: search } },
      { model: { contains: search } },
      { serial: { contains: search } },
      { issue: { contains: search } },
      { customer: { name: { contains: search } } },
      { customer: { phone: { contains: search } } },
      { customer: { secondaryPhone: { contains: search } } },
    ];
  }

  const now = new Date();
  const [total, repairs, allForStats] = await Promise.all([
    prisma.repair.count({ where }),
    prisma.repair.findMany({
      where,
      include: {
        customer: { select: { id: true, name: true, phone: true, secondaryPhone: true } },
        assignedTo: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.repair.findMany({
      where: baseWhere,
      select: { status: true, dueDate: true, branch: true, quoteStatus: true },
    }),
  ]);

  const byStatus: Record<string, number> = {};
  const branchSet = new Set<string>();
  let openCount = 0;
  let overdueCount = 0;
  let waitingApprovalCount = 0;
  let waitingPartsCount = 0;
  let readyCount = 0;

  for (const r of allForStats) {
    const st = String(r.status);
    byStatus[st] = (byStatus[st] ?? 0) + 1;
    if (r.branch) branchSet.add(String(r.branch));
    const isClosed = CLOSED_STATUSES.includes(st);
    if (!isClosed) openCount += 1;
    if (!isClosed && r.dueDate && new Date(r.dueDate).getTime() < now.getTime()) overdueCount += 1;
    if (st === "WAITING_APPROVAL" || (!isClosed && r.quoteStatus === "PENDING")) waitingApprovalCount += 1;
    if (st === "WAITING_PARTS") waitingPartsCount += 1;
    if (st === "READY") readyCount += 1;
  }

  return ok({
    data: repairs,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    stats: {
      open: openCount,
      overdue: overdueCount,
      waitingApproval: waitingApprovalCount,
      waitingParts: waitingPartsCount,
      ready: readyCount,
      byStatus,
    },
    branches: Array.from(branchSet).sort(),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("repairs.create");
  if (isAuthResponse(auth)) return auth;

  try {
    const quota = await assertTenantQuota(auth.tenantId, "repair");
    if (!quota.allowed) return fail(quota.message, 403);

    const body = await req.json();
    const parsed = repairSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Invalid input", 422);
    }
    const data = parsed.data;

    // Prevent duplicate submission if clientRequestId was already processed
    if (data.clientRequestId) {
      const existing = await prisma.repair.findFirst({
        where: { tenantId: auth.tenantId, clientRequestId: data.clientRequestId },
        include: { customer: { select: { name: true, phone: true } } },
      });
      if (existing) {
        const shop = await getShopSettings();
        return ok({ repair: existing, shop, duplicate: true }, 200);
      }
    }

    const userBranch = await getUserBranch(auth.userId);
    const defaultBranch = (await getSetting("default_branch")) || "Main";
    const resolvedBranch = userBranch ?? (data.branch?.trim() || defaultBranch);

    const prefix = (await getSetting("ticket_prefix")) || "REP";
    const bill = data.finalCost || data.estimatedCost || 0;
    const paidAmount = data.deposit || 0;
    const paymentStatus =
      paidAmount <= 0 ? "UNPAID" : bill > 0 && paidAmount >= bill ? "PAID" : "PARTIAL";

    const ticketNumber = generateTicketNumber(prefix);

    const repair = await prisma.$transaction(async (tx) => {
      const created = await tx.repair.create({
        data: {
          tenantId: auth.tenantId,
          ticketNumber,
          clientRequestId: data.clientRequestId || null,
          branch: resolvedBranch,
          createdById: auth.userId,
          customerId: data.customerId,
          deviceType: data.deviceType,
          brand: data.brand,
          model: data.model,
          color: data.color || null,
          serial: data.serial || null,
          batteryLevel: data.batteryLevel ?? null,
          // Never require or force device passwords; optional consent flag supported
          passcode: null,
          unlockConsent: Boolean(data.unlockConsent),
          unlockConsentNote: data.unlockConsentNote || null,
          accessories: data.accessories || null,
          deviceCondition: data.deviceCondition || null,
          conditionNotes: data.conditionNotes || null,
          issue: data.issue,
          diagnosis: data.diagnosis || null,
          status: data.status,
          priority: data.priority,
          assignedToId: data.assignedToId || null,
          estimatedCost: data.estimatedCost,
          laborCost: data.laborCost,
          extraServicesCost: data.extraServicesCost,
          discount: data.discount,
          tax: data.tax,
          finalCost: data.finalCost,
          deposit: data.deposit,
          paidAmount,
          paymentStatus,
          warrantyDays: data.warrantyDays ?? 0,
          requiresApproval: data.requiresApproval ?? true,
          dueDate: data.dueDate ? new Date(data.dueDate) : null,
          notes: data.notes || null,
          customValuesJson:
            typeof body.customValuesJson === "string" && body.customValuesJson.trim()
              ? body.customValuesJson.trim()
              : null,
          history: {
            create: {
              toStatus: data.status,
              changedById: auth.userId,
              note: `تم استقبال الجهاز — الفرع: ${resolvedBranch}`,
            },
          },
        },
        include: {
          customer: { select: { id: true, name: true, phone: true, secondaryPhone: true } },
          assignedTo: { select: { id: true, name: true } },
        },
      });

      if (paidAmount > 0) {
        await tx.repairPayment.create({
          data: {
            repairId: created.id,
            referenceNumber: generateTicketNumber("PAY"),
            amount: paidAmount,
            paymentMethod: "cash",
            notes: "عربون عند الاستلام / Deposit at intake",
            receivedById: auth.userId,
          },
        });
      }

      return created;
    });

    // Save optional initial intake photos to disk storage
    const initialPhotos = Array.isArray(body?.photos) ? body.photos.slice(0, 6) : [];
    for (const ph of initialPhotos) {
      if (typeof ph?.dataUrl === "string" && ph.dataUrl.startsWith("data:image/")) {
        try {
          const url = await saveRepairPhotoFromDataUrl(repair.id, ph.dataUrl);
          await prisma.repairPhoto.create({
            data: {
              repairId: repair.id,
              stage: "INTAKE",
              caption: ph.caption ? String(ph.caption).slice(0, 200) : null,
              dataUrl: url,
            },
          });
        } catch {
          // Skip invalid intake photo rather than failing ticket creation
        }
      }
    }

    await logAudit({
      userId: auth.userId,
      action: "repair.created",
      entity: "repair",
      entityId: repair.id,
      details: { ticketNumber: repair.ticketNumber, branch: resolvedBranch, assignedToId: repair.assignedToId },
    });

    await prisma.notification.create({
      data: {
        tenantId: auth.tenantId,
        title: `إصلاح جديد ${repair.ticketNumber}`,
        message: `${repair.customer.name} — ${repair.brand} ${repair.model}`,
        type: "repair",
        link: `/repairs/${repair.id}`,
      },
    });
    broadcast({
      type: "repair.created",
      title: `إصلاح جديد ${repair.ticketNumber}`,
      message: `${repair.customer.name} — ${repair.brand} ${repair.model}`,
      link: `/repairs/${repair.id}`,
      data: { kind: "repair", id: repair.id },
    });

    if (repair.assignedToId) {
      await prisma.notification.create({
        data: {
          tenantId: auth.tenantId,
          userId: repair.assignedToId,
          title: `تم إسناد طلب إصلاح ${repair.ticketNumber}`,
          message: `${repair.brand} ${repair.model} — ${repair.issue.slice(0, 80)}`,
          type: "repair",
          link: `/repairs/${repair.id}`,
        },
      });
    }

    const shop = await getShopSettings();
    return ok({ repair, shop }, 201);
  } catch (e) {
    console.error("create repair error", e);
    return fail("فشل إنشاء ملف الإصلاح", 500);
  }
}
