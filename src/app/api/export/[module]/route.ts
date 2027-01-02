import { NextRequest } from "next/server";
import { fail, isAuthResponse, requirePermissionApi } from "@/lib/api-helpers";
import { csvFilename, EXPORT_MODULES, toCSV, type ExportModule } from "@/lib/csv";
import { prisma } from "@/lib/prisma";
import { getUserBranch } from "@/lib/repair-lifecycle";
import { buildXlsxWorkbook, XLSX_MIME } from "@/lib/xlsx";

function buildDateRange(from: string | null, to: string | null): Record<string, Date> | undefined {
  if (!from && !to) return undefined;
  const range: Record<string, Date> = {};
  if (from) range.gte = new Date(from);
  if (to) {
    const end = new Date(to);
    end.setHours(23, 59, 59, 999);
    range.lte = end;
  }
  return range;
}

async function fetchModule(
  module: ExportModule,
  from: string | null,
  to: string | null,
  userBranch: string | null,
  tenantId: string,
): Promise<Record<string, unknown>[]> {
  const range = buildDateRange(from, to);

  switch (module) {
    case "repairs": {
      const where: Record<string, unknown> = { tenantId };
      if (range) where.createdAt = range;
      if (userBranch) where.branch = userBranch;
      const rows = await prisma.repair.findMany({
        where,
        include: { customer: { select: { name: true, phone: true, secondaryPhone: true } }, assignedTo: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 5000,
      });
      return rows.map((r) => ({
        ticket: r.ticketNumber,
        branch: r.branch ?? "Main",
        customer: r.customer?.name ?? "",
        phone: r.customer?.phone ?? "",
        secondaryPhone: r.customer?.secondaryPhone ?? "",
        device: r.deviceType,
        brand: r.brand,
        model: r.model,
        color: r.color ?? "",
        serial: r.serial ?? "",
        issue: r.issue,
        status: r.status,
        quoteStatus: r.quoteStatus ?? "NONE",
        priority: r.priority,
        technician: r.assignedTo?.name ?? "",
        estimatedCost: r.estimatedCost,
        laborCost: r.laborCost ?? 0,
        extraServicesCost: r.extraServicesCost ?? 0,
        discount: r.discount ?? 0,
        tax: r.tax ?? 0,
        finalCost: r.finalCost,
        deposit: r.deposit,
        paidAmount: r.paidAmount ?? 0,
        paymentStatus: r.paymentStatus ?? "UNPAID",
        warrantyDays: r.warrantyDays ?? 0,
        isWarrantyRepair: r.isWarrantyRepair ? "YES" : "NO",
        createdAt: new Date(r.createdAt).toISOString(),
      }));
    }
    case "customers": {
      const rows = await prisma.customer.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 5000 });
      return rows.map((c) => ({
        name: c.name,
        phone: c.phone,
        secondaryPhone: c.secondaryPhone ?? "",
        email: c.email ?? "",
        city: c.city ?? "",
        address: c.address ?? "",
        createdAt: new Date(c.createdAt).toISOString(),
      }));
    }
    case "sales": {
      const rows = await prisma.sale.findMany({
        where: range ? { tenantId, createdAt: range } : { tenantId },
        include: { customer: { select: { name: true } }, cashier: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 5000,
      });
      return rows.map((s) => ({
        invoice: s.invoiceNumber,
        customer: s.customer?.name ?? "",
        cashier: s.cashier?.name ?? "",
        subtotal: s.subtotal,
        discount: s.discount,
        tax: s.tax,
        total: s.total,
        paymentMethod: s.paymentMethod,
        amountPaid: s.amountPaid,
        status: s.status,
        createdAt: new Date(s.createdAt).toISOString(),
      }));
    }
    case "products": {
      const rows = await prisma.product.findMany({ where: { tenantId }, orderBy: { name: "asc" }, take: 5000 });
      return rows.map((p) => ({
        sku: p.sku,
        name: p.name,
        category: p.category,
        brand: p.brand ?? "",
        costPrice: p.costPrice,
        sellPrice: p.sellPrice,
        quantity: p.quantity,
        minQuantity: p.minQuantity,
      }));
    }
    case "expenses": {
      const rows = await prisma.expense.findMany({
        where: range ? { tenantId, date: range } : { tenantId },
        orderBy: { date: "desc" },
        take: 5000,
      });
      return rows.map((e) => ({
        title: e.title,
        category: e.category,
        amount: e.amount,
        date: new Date(e.date).toISOString().slice(0, 10),
        paidBy: e.paidBy ?? "",
      }));
    }
    case "purchase-orders": {
      const rows = await prisma.purchaseOrder.findMany({
        where: range ? { tenantId, createdAt: range } : { tenantId },
        include: { items: true },
        orderBy: { createdAt: "desc" },
        take: 5000,
      });
      return rows.map((o) => ({
        poNumber: o.poNumber,
        supplier: o.supplier,
        status: o.status,
        subtotal: o.subtotal,
        items: (o.items as { name: string; quantity: number }[]).map((i) => `${i.name} x${i.quantity}`).join("; "),
        createdAt: new Date(o.createdAt).toISOString(),
      }));
    }
    case "trade-ins": {
      const rows = await prisma.tradeIn.findMany({
        where: range ? { tenantId, createdAt: range } : { tenantId },
        orderBy: { createdAt: "desc" },
        take: 5000,
      });
      return rows.map((ti) => ({
        referenceNumber: ti.referenceNumber,
        sellerName: ti.sellerName,
        sellerPhone: ti.sellerPhone,
        sellerIdNumber: ti.sellerIdNumber,
        brand: ti.brand,
        model: ti.model,
        storage: ti.storage ?? "",
        imei: ti.imei,
        batteryHealth: ti.batteryHealth ?? "",
        buyPrice: ti.buyPrice,
        resalePrice: ti.resalePrice,
        paymentMethod: ti.paymentMethod,
        status: ti.status,
        createdAt: new Date(ti.createdAt).toISOString(),
      }));
    }
    case "suppliers": {
      const rows = await prisma.supplier.findMany({
        where: { tenantId },
        orderBy: { name: "asc" },
        take: 5000,
      });
      return rows.map((s) => ({
        name: s.name,
        phone: s.phone ?? "",
        email: s.email ?? "",
        city: s.city ?? "",
        address: s.address ?? "",
        balance: s.balance ?? 0,
        createdAt: new Date(s.createdAt).toISOString(),
      }));
    }
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ module: string }> }) {
  const auth = await requirePermissionApi("reports.export");
  if (isAuthResponse(auth)) return auth;

  const { module } = await params;
  if (!(EXPORT_MODULES as string[]).includes(module)) return fail("Unknown module", 404);

  const { searchParams } = new URL(req.url);
  const userBranch = await getUserBranch(auth.userId);
  const rows = await fetchModule(
    module as ExportModule,
    searchParams.get("from"),
    searchParams.get("to"),
    userBranch,
    auth.tenantId,
  );
  const format = (searchParams.get("format") ?? "csv").toLowerCase();
  if (format === "xlsx" || format === "excel") {
    const summaryRows = [
      {
        module,
        exportedAt: new Date().toISOString(),
        rowCount: rows.length,
        from: searchParams.get("from") ?? "",
        to: searchParams.get("to") ?? "",
      },
    ];
    const buf = buildXlsxWorkbook([
      { name: module, rows, rtl: true },
      { name: "Summary", rows: summaryRows, rtl: true },
    ]);
    const date = new Date().toISOString().slice(0, 10);
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": XLSX_MIME,
        "Content-Disposition": `attachment; filename="phoneshop-${module}-${date}.xlsx"`,
      },
    });
  }

  const csv = toCSV(rows);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${csvFilename(module as ExportModule)}"`,
    },
  });
}
