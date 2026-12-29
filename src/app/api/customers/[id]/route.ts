import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { getShopSettings } from "@/lib/settings";
import { assertTenantOwnership } from "@/lib/tenant";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("customers.view");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      repairs: { orderBy: { createdAt: "desc" }, take: 50 },
      sales: { orderBy: { createdAt: "desc" }, take: 50 },
    },
  });
  if (!customer || !assertTenantOwnership(customer.tenantId, auth.tenantId)) {
    return fail("Customer not found", 404);
  }

  const [tradeIns, shop] = await Promise.all([
    customer.phone
      ? prisma.tradeIn.findMany({
          where: { tenantId: auth.tenantId, sellerPhone: customer.phone },
          orderBy: { createdAt: "desc" },
          take: 25,
        })
      : [],
    getShopSettings(),
  ]);

  const sales = (customer.sales ?? []) as { status: string; total: number; amountPaid: number }[];
  const repairs = (customer.repairs ?? []) as {
    status: string;
    finalCost: number;
    estimatedCost: number;
    deposit: number;
    paidAmount?: number;
  }[];

  const salesPaid = sales
    .filter((s) => s.status === "COMPLETED" || s.status === "PENDING")
    .reduce((sum, s) => sum + Math.min(s.total, s.amountPaid ?? s.total), 0);

  const salesDue = sales
    .filter((s) => s.status === "COMPLETED" || s.status === "PENDING")
    .reduce((sum, s) => sum + Math.max(0, s.total - (s.amountPaid ?? s.total)), 0);

  const repairsPaid = repairs
    .filter((r) => r.status !== "CANCELLED")
    .reduce((sum, r) => sum + Math.max(r.paidAmount ?? 0, r.deposit ?? 0), 0);

  const repairsDue = repairs
    .filter((r) => r.status !== "CANCELLED")
    .reduce((sum, r) => {
      const bill = r.finalCost || r.estimatedCost || 0;
      const paid = Math.max(r.paidAmount ?? 0, r.deposit ?? 0);
      return sum + Math.max(0, bill - paid);
    }, 0);

  return ok({
    customer,
    tradeIns,
    shop: { name: shop.shop_name, phone: shop.shop_phone, address: shop.shop_address },
    stats: {
      repairs: repairs.length,
      sales: sales.length,
      tradeIns: tradeIns.length,
      spent: salesPaid + repairsPaid,
      balanceDue: salesDue + repairsDue,
    },
  });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("customers.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.customer.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Customer not found", 404);
    }
    const body = await req.json();
    const allowed = ["name", "phone", "secondaryPhone", "email", "address", "city", "segment", "notes", "customValuesJson"] as const;
    const data: Record<string, unknown> = {};
    for (const key of allowed) {
      if (body[key] !== undefined) data[key] = body[key] === "" ? null : body[key];
    }
    const customer = await prisma.customer.update({ where: { id }, data });
    return ok({ customer });
  } catch {
    return fail("Failed to update customer", 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("customers.delete");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const existing = await prisma.customer.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Customer not found", 404);
    }
    await prisma.customer.delete({ where: { id } });
    return ok({ deleted: true });
  } catch {
    return fail("Failed to delete customer", 500);
  }
}
