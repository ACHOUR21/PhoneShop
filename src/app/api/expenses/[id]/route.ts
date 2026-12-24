import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("expenses.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.expense.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Expense not found", 404);
    }
    const body = await req.json();
    const data: Record<string, unknown> = {};
    if (body.title !== undefined) data.title = String(body.title);
    if (body.category !== undefined) data.category = String(body.category);
    if (body.amount !== undefined) data.amount = Number(body.amount);
    if (body.date !== undefined) data.date = body.date ? new Date(body.date) : new Date();
    if (body.paidBy !== undefined) data.paidBy = body.paidBy || null;
    if (body.notes !== undefined) data.notes = body.notes || null;

    const expense = await prisma.expense.update({ where: { id }, data });
    return ok({ expense });
  } catch {
    return fail("Failed to update expense", 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("expenses.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.expense.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Expense not found", 404);
    }
    await prisma.expense.delete({ where: { id } });
    return ok({ deleted: true });
  } catch {
    return fail("Failed to delete expense", 500);
  }
}
