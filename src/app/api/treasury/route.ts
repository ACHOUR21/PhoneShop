import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/rbac";
import { assertTenantOwnership } from "@/lib/tenant";
import { generateTicketNumber } from "@/lib/utils";

const registerSchema = z.object({
  action: z.literal("create_register"),
  name: z.string().min(2, "اسم الصندوق أو الخزينة مطلوب").max(80),
  type: z.enum(["POS", "SAFE", "BANK"]).default("SAFE"),
  branchName: z.string().min(1).max(60).default("Main"),
  openingBalance: z.coerce.number().min(0).default(0),
});

const txSchema = z.object({
  action: z.literal("transaction"),
  registerId: z.string().min(1),
  toRegisterId: z.string().optional(),
  type: z.enum(["DEPOSIT", "WITHDRAWAL", "TRANSFER", "EXPENSE", "SUPPLIER", "SALE", "REPAIR"]).default("DEPOSIT"),
  direction: z.enum(["IN", "OUT"]).optional(),
  amount: z.coerce.number().min(0.01, "المبلغ يجب أن يكون أكبر من 0"),
  reference: z.string().max(80).optional(),
  notes: z.string().max(400).optional(),
});

export async function GET() {
  const auth = await requirePermissionApi("treasury.view");
  if (isAuthResponse(auth)) return auth;

  const tenantId = auth.tenantId;
  const since30d = new Date(Date.now() - 30 * 86_400_000);
  const canViewProfits = hasPermission(auth.role, "profits.view", auth.customPermissions);

  const [registers, transactions, sales30d, repairs30d, expenses30d] = await Promise.all([
    prisma.cashRegister.findMany({
      where: { tenantId, active: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
    prisma.cashTransaction.findMany({
      where: { tenantId },
      include: {
        register: { select: { id: true, name: true, type: true } },
        user: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 60,
    }),
    prisma.sale.findMany({
      where: { tenantId, status: { in: ["COMPLETED", "PENDING"] }, createdAt: { gte: since30d } },
      include: { items: { include: { product: { select: { costPrice: true } } } } },
    }),
    prisma.repair.findMany({
      where: { tenantId, status: { not: "CANCELLED" }, createdAt: { gte: since30d } },
      include: { parts: true },
    }),
    prisma.expense.findMany({
      where: { tenantId, date: { gte: since30d } },
    }),
  ]);

  const totalLiquidity = registers.reduce((s, r) => s + (Number(r.currentBalance) || 0), 0);

  // Strict financial separation: Billed Sales vs Cash Flow vs Accounting Net Profit
  let grossSalesBilled = 0;
  let cashCollectedFromSales = 0;
  let posCogs = 0;
  for (const s of sales30d) {
    grossSalesBilled += Number(s.total) || 0;
    cashCollectedFromSales += Math.min(Number(s.total) || 0, Number(s.amountPaid) || 0);
    for (const it of (s.items ?? []) as { quantity: number; product?: { costPrice?: number } | null }[]) {
      posCogs += (Number(it.quantity) || 0) * (Number(it.product?.costPrice) || 0);
    }
  }

  let repairBilled = 0;
  let repairCashCollected = 0;
  let repairPartsCost = 0;
  for (const r of repairs30d) {
    repairBilled += Number(r.finalCost || r.estimatedCost || 0);
    repairCashCollected += Math.max(Number(r.paidAmount ?? 0), Number(r.deposit ?? 0));
    for (const p of (r.parts ?? []) as { quantity: number; unitCost: number; status?: string }[]) {
      if (p.status === "PLANNED" || p.status === "RETURNED") continue;
      repairPartsCost += (Number(p.quantity) || 0) * (Number(p.unitCost) || 0);
    }
  }

  const totalExpenses30d = expenses30d.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const manualIn = transactions
    .filter((t) => new Date(t.createdAt).getTime() >= since30d.getTime() && t.direction === "IN" && t.type !== "TRANSFER")
    .reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const manualOut = transactions
    .filter((t) => new Date(t.createdAt).getTime() >= since30d.getTime() && t.direction === "OUT" && t.type !== "TRANSFER")
    .reduce((s, t) => s + (Number(t.amount) || 0), 0);

  const totalBilledRevenue = grossSalesBilled + repairBilled;
  const totalCashInflow = cashCollectedFromSales + repairCashCollected + manualIn;
  const totalCashOutflow = totalExpenses30d + manualOut;
  const netCashflow = totalCashInflow - totalCashOutflow;
  const totalCogs = posCogs + repairPartsCost;
  const accountingNetProfit = totalBilledRevenue - totalCogs - totalExpenses30d;

  return ok({
    registers,
    transactions,
    summary: {
      totalLiquidity,
      totalBilledRevenue,
      totalCashInflow,
      totalCashOutflow,
      netCashflow,
      totalExpenses30d,
      // Strictly gate accounting profit & COGS behind profits.view permission
      totalCogs: canViewProfits ? totalCogs : null,
      accountingNetProfit: canViewProfits ? accountingNetProfit : null,
      canViewProfits,
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("treasury.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();

    if (body?.action === "create_register") {
      const parsed = registerSchema.safeParse(body);
      if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "بيانات الخزينة غير صالحة", 422);

      const register = await prisma.$transaction(async (tx) => {
        const reg = await tx.cashRegister.create({
          data: {
            tenantId: auth.tenantId,
            name: parsed.data.name.trim(),
            type: parsed.data.type,
            branchName: parsed.data.branchName.trim(),
            currentBalance: parsed.data.openingBalance,
            active: true,
          },
        });
        if (parsed.data.openingBalance > 0) {
          await tx.cashTransaction.create({
            data: {
              tenantId: auth.tenantId,
              registerId: reg.id,
              type: "DEPOSIT",
              direction: "IN",
              amount: parsed.data.openingBalance,
              balanceBefore: 0,
              balanceAfter: parsed.data.openingBalance,
              reference: generateTicketNumber("CSH"),
              notes: "رصيد افتتاحي للخزينة",
              userId: auth.userId,
            },
          });
        }
        return reg;
      });

      await logAudit({
        userId: auth.userId,
        tenantId: auth.tenantId,
        action: "treasury.register_created",
        entity: "cashRegister",
        entityId: register.id,
        afterValue: { name: register.name, type: register.type, openingBalance: register.currentBalance },
      });

      return ok({ register }, 201);
    }

    const parsed = txSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "بيانات الحركة النقدية غير صالحة", 422);

    const { registerId, toRegisterId, type, amount, reference, notes } = parsed.data;
    const ref = reference?.trim() || generateTicketNumber("CSH");

    const result = await prisma.$transaction(async (tx) => {
      const src = await tx.cashRegister.findUnique({ where: { id: registerId } });
      if (!src || !assertTenantOwnership(src.tenantId, auth.tenantId)) {
        throw new Error("REGISTER_NOT_FOUND");
      }

      if (type === "TRANSFER") {
        if (!toRegisterId || toRegisterId === registerId) throw new Error("INVALID_TRANSFER_TARGET");
        const dst = await tx.cashRegister.findUnique({ where: { id: toRegisterId } });
        if (!dst || !assertTenantOwnership(dst.tenantId, auth.tenantId)) {
          throw new Error("REGISTER_NOT_FOUND");
        }
        if (Number(src.currentBalance) < amount) throw new Error("INSUFFICIENT_FUNDS");

        const srcBefore = Number(src.currentBalance);
        const srcAfter = srcBefore - amount;
        const dstBefore = Number(dst.currentBalance);
        const dstAfter = dstBefore + amount;

        await tx.cashRegister.update({ where: { id: src.id }, data: { currentBalance: srcAfter } });
        await tx.cashRegister.update({ where: { id: dst.id }, data: { currentBalance: dstAfter } });

        const outTx = await tx.cashTransaction.create({
          data: {
            tenantId: auth.tenantId,
            registerId: src.id,
            type: "TRANSFER",
            direction: "OUT",
            amount,
            balanceBefore: srcBefore,
            balanceAfter: srcAfter,
            reference: ref,
            notes: notes || `تحويل إلى ${dst.name}`,
            userId: auth.userId,
          },
        });
        await tx.cashTransaction.create({
          data: {
            tenantId: auth.tenantId,
            registerId: dst.id,
            type: "TRANSFER",
            direction: "IN",
            amount,
            balanceBefore: dstBefore,
            balanceAfter: dstAfter,
            reference: ref,
            notes: notes || `تحويل من ${src.name}`,
            userId: auth.userId,
          },
        });
        return outTx;
      }

      const direction =
        parsed.data.direction ??
        (type === "WITHDRAWAL" || type === "EXPENSE" || type === "SUPPLIER" ? "OUT" : "IN");
      const before = Number(src.currentBalance) || 0;
      if (direction === "OUT" && before < amount) throw new Error("INSUFFICIENT_FUNDS");
      const after = direction === "IN" ? before + amount : before - amount;

      await tx.cashRegister.update({ where: { id: src.id }, data: { currentBalance: after } });
      return tx.cashTransaction.create({
        data: {
          tenantId: auth.tenantId,
          registerId: src.id,
          type,
          direction,
          amount,
          balanceBefore: before,
          balanceAfter: after,
          reference: ref,
          notes: notes || null,
          userId: auth.userId,
        },
      });
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "treasury.transaction",
      entity: "cashTransaction",
      entityId: result.id,
      afterValue: { registerId, type, amount, reference: ref },
    });

    return ok({ transaction: result }, 201);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "REGISTER_NOT_FOUND") return fail("الصندوق أو الخزينة غير موجودة", 404);
    if (msg === "INSUFFICIENT_FUNDS") return fail("الرصيد المتاح في الخزينة غير كافٍ لهذه العملية", 422);
    if (msg === "INVALID_TRANSFER_TARGET") return fail("يرجى اختيار خزينة مستقبلة مختلفة", 422);
    console.error("treasury error", e);
    return fail("فشل تنفيذ العملية المالية", 500);
  }
}
