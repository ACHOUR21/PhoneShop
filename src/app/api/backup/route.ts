import { isAuthResponse, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const auth = await requirePermissionApi("settings.manage");
  if (isAuthResponse(auth)) return auth;

  const [
    settings,
    users,
    customers,
    suppliers,
    products,
    serializedItems,
    stockMovements,
    repairs,
    repairParts,
    sales,
    saleItems,
    purchaseOrders,
    purchaseItems,
    expenses,
    cashShifts,
  ] = await Promise.all([
    prisma.setting.findMany(),
    prisma.user.findMany({ select: { id: true, name: true, email: true, role: true, phone: true, active: true, language: true, createdAt: true } }),
    prisma.customer.findMany(),
    prisma.supplier.findMany(),
    prisma.product.findMany(),
    prisma.serializedItem.findMany(),
    prisma.stockMovement.findMany(),
    prisma.repair.findMany(),
    prisma.repairPart.findMany(),
    prisma.sale.findMany(),
    prisma.saleItem.findMany(),
    prisma.purchaseOrder.findMany(),
    prisma.purchaseItem.findMany(),
    prisma.expense.findMany(),
    prisma.cashShift.findMany(),
  ]);

  await logAudit({
    userId: auth.userId,
    action: "system.backup_exported",
    entity: "system",
  });

  const payload = {
    exportedAt: new Date().toISOString(),
    app: "PhoneShop Pro",
    version: "0.3.0",
    data: {
      settings,
      users,
      customers,
      suppliers,
      products,
      serializedItems,
      stockMovements,
      repairs,
      repairParts,
      sales,
      saleItems,
      purchaseOrders,
      purchaseItems,
      expenses,
      cashShifts,
    },
  };

  const date = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="phoneshop-backup-${date}.json"`,
    },
  });
}
