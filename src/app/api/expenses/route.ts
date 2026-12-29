import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { recordCashLedgerMovement } from "@/lib/treasury-sync";
import { expenseSchema } from "@/lib/validators";

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("expenses.view");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const search = searchParams.get("search") ?? "";
  const category = searchParams.get("category") ?? "";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit")) || 20));

  const where: Record<string, unknown> = { tenantId: auth.tenantId };
  if (category) where.category = category;
  if (search) {
    where.OR = [
      { title: { contains: search } },
      { paidBy: { contains: search } },
      { notes: { contains: search } },
    ];
  }
  if (from || to) {
    const range: Record<string, Date> = {};
    if (from) range.gte = new Date(from);
    if (to) {
      const end = new Date(to);
      end.setHours(23, 59, 59, 999);
      range.lte = end;
    }
    where.date = range;
  }

  const [total, sumAgg, allFiltered, expenses] = await Promise.all([
    prisma.expense.count({ where }),
    prisma.expense.aggregate({ where, _sum: { amount: true } }),
    prisma.expense.findMany({ where, select: { category: true, amount: true }, take: 5000 }),
    prisma.expense.findMany({
      where,
      include: { createdBy: { select: { name: true } } },
      orderBy: { date: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  const catTotals = new Map<string, number>();
  for (const row of allFiltered as { category: string; amount: number }[]) {
    catTotals.set(row.category, (catTotals.get(row.category) ?? 0) + (Number(row.amount) || 0));
  }
  const byCategory = Array.from(catTotals.entries())
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  return ok({
    data: expenses,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    totalAmount: sumAgg._sum.amount ?? 0,
    byCategory,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("expenses.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = expenseSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input", 422);

    const expense = await prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          tenantId: auth.tenantId,
          title: parsed.data.title,
          category: parsed.data.category,
          amount: parsed.data.amount,
          date: parsed.data.date ? new Date(parsed.data.date) : new Date(),
          paidBy: parsed.data.paidBy || null,
          notes: parsed.data.notes || null,
          createdById: auth.userId,
        },
      });
      await recordCashLedgerMovement(tx, {
        tenantId: auth.tenantId,
        type: "EXPENSE",
        direction: "OUT",
        amount: parsed.data.amount,
        paymentMethod: "cash",
        reference: `EXP-${created.id.slice(-6).toUpperCase()}`,
        notes: `${parsed.data.title}${parsed.data.notes ? ` — ${parsed.data.notes}` : ""}`,
        userId: auth.userId,
      });
      return created;
    });
    return ok({ expense }, 201);
  } catch (e) {
    console.error("create expense error", e);
    return fail("Failed to create expense", 500);
  }
}
