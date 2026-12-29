import { NextRequest } from "next/server";
import { isAuthResponse, ok, requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/rbac";
import { getUserBranch } from "@/lib/repair-lifecycle";

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") ?? "").trim();
  if (q.length < 2) {
    return ok({ repairs: [], customers: [], products: [], sales: [], serials: [], tradeIns: [], suppliers: [], warehouses: [], cashRegisters: [] });
  }

  const userBranch = await getUserBranch(auth.userId);
  const tenantFilter = { tenantId: auth.tenantId };
  const branchFilter = userBranch ? { ...tenantFilter, branch: userBranch } : tenantFilter;

  const [repairs, customers, products, sales, serialsRaw, tradeIns, suppliers, warehouses, cashRegisters] = await Promise.all([
    hasPermission(auth.role, "repairs.view")
      ? prisma.repair.findMany({
          where: {
            ...branchFilter,
            OR: [
              { ticketNumber: { contains: q } },
              { brand: { contains: q } },
              { model: { contains: q } },
              { serial: { contains: q } },
              { customer: { name: { contains: q } } },
              { customer: { phone: { contains: q } } },
              { customer: { secondaryPhone: { contains: q } } },
            ],
          },
          include: { customer: { select: { name: true, phone: true } } },
          orderBy: { createdAt: "desc" },
          take: 5,
        })
      : [],
    hasPermission(auth.role, "customers.view")
      ? prisma.customer.findMany({
          where: {
            ...tenantFilter,
            OR: [
              { name: { contains: q } },
              { phone: { contains: q } },
              { secondaryPhone: { contains: q } },
              { email: { contains: q } },
            ],
          },
          orderBy: { createdAt: "desc" },
          take: 5,
        })
      : [],
    hasPermission(auth.role, "inventory.view")
      ? prisma.product.findMany({
          where: {
            ...tenantFilter,
            OR: [{ name: { contains: q } }, { sku: { contains: q } }, { brand: { contains: q } }],
          },
          orderBy: { updatedAt: "desc" },
          take: 5,
        })
      : [],
    hasPermission(auth.role, "sales.view")
      ? prisma.sale.findMany({
          where: {
            ...tenantFilter,
            OR: [{ invoiceNumber: { contains: q } }, { customer: { name: { contains: q } } }],
          },
          include: { customer: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
          take: 5,
        })
      : [],
    hasPermission(auth.role, "inventory.view")
      ? prisma.serializedItem.findMany({
          where: { imei: { contains: q } },
          include: {
            product: { select: { id: true, tenantId: true, name: true, sku: true } },
            sale: { select: { invoiceNumber: true, createdAt: true } },
          },
          take: 10,
        })
      : [],
    hasPermission(auth.role, "inventory.view")
      ? prisma.tradeIn.findMany({
          where: {
            ...tenantFilter,
            OR: [
              { referenceNumber: { contains: q } },
              { imei: { contains: q } },
              { sellerName: { contains: q } },
              { sellerIdNumber: { contains: q } },
              { brand: { contains: q } },
              { model: { contains: q } },
            ],
          },
          orderBy: { createdAt: "desc" },
          take: 5,
        })
      : [],
    hasPermission(auth.role, "purchasing.view")
      ? prisma.supplier.findMany({
          where: {
            ...tenantFilter,
            OR: [{ name: { contains: q } }, { phone: { contains: q } }, { city: { contains: q } }],
          },
          orderBy: { name: "asc" },
          take: 5,
        })
      : [],
    hasPermission(auth.role, "inventory.view")
      ? prisma.warehouse.findMany({
          where: {
            ...tenantFilter,
            active: true,
            OR: [{ name: { contains: q } }, { code: { contains: q } }],
          },
          orderBy: { name: "asc" },
          take: 5,
        })
      : [],
    hasPermission(auth.role, "treasury.view")
      ? prisma.cashRegister.findMany({
          where: {
            ...tenantFilter,
            active: true,
            OR: [{ name: { contains: q } }, { branchName: { contains: q } }],
          },
          orderBy: { name: "asc" },
          take: 5,
        })
      : [],
  ]);

  const serials = (serialsRaw as { product?: { tenantId?: string } | null }[])
    .filter((s) => (s.product?.tenantId || "default-tenant") === auth.tenantId)
    .slice(0, 5);

  return ok({ repairs, customers, products, sales, serials, tradeIns, suppliers, warehouses, cashRegisters });
}
