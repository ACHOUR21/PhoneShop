import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

export async function GET() {
  const auth = await requirePermissionApi("settings.manage");
  if (isAuthResponse(auth)) return auth;

  const tenantId = auth.tenantId;

  const [
    settings,
    users,
    customers,
    suppliers,
    products,
    tradeIns,
    repairServices,
    repairs,
    sales,
    purchaseOrders,
    expenses,
    cashShifts,
    auditLogs,
  ] = await Promise.all([
    prisma.setting.findMany(),
    prisma.user.findMany({
      where: { tenantId },
      select: { id: true, name: true, email: true, role: true, branch: true, phone: true, active: true, language: true, commissionRate: true, createdAt: true },
    }),
    prisma.customer.findMany({ where: { tenantId } }),
    prisma.supplier.findMany({ where: { tenantId } }),
    prisma.product.findMany({ where: { tenantId } }),
    prisma.tradeIn.findMany({ where: { tenantId } }),
    prisma.repairService.findMany({ where: { tenantId } }),
    prisma.repair.findMany({ where: { tenantId } }),
    prisma.sale.findMany({ where: { tenantId } }),
    prisma.purchaseOrder.findMany({ where: { tenantId } }),
    prisma.expense.findMany({ where: { tenantId } }),
    prisma.cashShift.findMany({ where: { tenantId } }),
    prisma.auditLog.findMany({ where: { tenantId }, take: 2000, orderBy: { createdAt: "desc" } }),
  ]);

  const supplierIds = suppliers.map((s) => s.id);
  const productIds = products.map((p) => p.id);
  const repairIds = repairs.map((r) => r.id);
  const saleIds = sales.map((s) => s.id);
  const poIds = purchaseOrders.map((o) => o.id);

  const [
    supplierPayments,
    supplierReturns,
    serializedItems,
    stockMovements,
    productVariants,
    productBatches,
    repairParts,
    repairPhotos,
    repairHistory,
    repairDiagnoses,
    repairQuotes,
    repairTasks,
    repairQualityChecks,
    repairPayments,
    repairWarranties,
    saleItems,
    saleInstallments,
    saleReturns,
    salesQuotes,
    purchaseItems,
    warehouses,
    cashRegisters,
    cashTransactions,
    customRoles,
    customFieldDefinitions,
    tenantModules,
    customerInteractions,
  ] = await Promise.all([
    supplierIds.length ? prisma.supplierPayment.findMany({ where: { supplierId: { in: supplierIds } } }) : Promise.resolve([]),
    prisma.supplierReturn.findMany({ where: { tenantId } }),
    productIds.length ? prisma.serializedItem.findMany({ where: { productId: { in: productIds } } }) : Promise.resolve([]),
    productIds.length ? prisma.stockMovement.findMany({ where: { productId: { in: productIds } } }) : Promise.resolve([]),
    prisma.productVariant.findMany({ where: { tenantId } }),
    prisma.productBatch.findMany({ where: { tenantId } }),
    repairIds.length ? prisma.repairPart.findMany({ where: { repairId: { in: repairIds } } }) : Promise.resolve([]),
    repairIds.length ? prisma.repairPhoto.findMany({ where: { repairId: { in: repairIds } } }) : Promise.resolve([]),
    repairIds.length ? prisma.repairStatusHistory.findMany({ where: { repairId: { in: repairIds } } }) : Promise.resolve([]),
    repairIds.length ? prisma.repairDiagnosis.findMany({ where: { repairId: { in: repairIds } } }) : Promise.resolve([]),
    repairIds.length ? prisma.repairQuote.findMany({ where: { repairId: { in: repairIds } } }) : Promise.resolve([]),
    repairIds.length ? prisma.repairTask.findMany({ where: { repairId: { in: repairIds } } }) : Promise.resolve([]),
    repairIds.length ? prisma.repairQualityCheck.findMany({ where: { repairId: { in: repairIds } } }) : Promise.resolve([]),
    repairIds.length ? prisma.repairPayment.findMany({ where: { repairId: { in: repairIds } } }) : Promise.resolve([]),
    repairIds.length ? prisma.repairWarranty.findMany({ where: { repairId: { in: repairIds } } }) : Promise.resolve([]),
    saleIds.length ? prisma.saleItem.findMany({ where: { saleId: { in: saleIds } } }) : Promise.resolve([]),
    prisma.saleInstallment.findMany({ where: { tenantId } }),
    prisma.saleReturn.findMany({ where: { tenantId } }),
    prisma.salesQuote.findMany({ where: { tenantId } }),
    poIds.length ? prisma.purchaseItem.findMany({ where: { poId: { in: poIds } } }) : Promise.resolve([]),
    prisma.warehouse.findMany({ where: { tenantId } }),
    prisma.cashRegister.findMany({ where: { tenantId } }),
    prisma.cashTransaction.findMany({ where: { tenantId }, take: 5000, orderBy: { createdAt: "desc" } }),
    prisma.customRole.findMany({ where: { tenantId } }),
    prisma.customFieldDefinition.findMany({ where: { tenantId } }),
    prisma.tenantModule.findMany({ where: { tenantId } }),
    prisma.customerInteraction.findMany({ where: { tenantId } }),
  ]);

  await logAudit({
    userId: auth.userId,
    tenantId,
    action: "system.backup_exported",
    entity: "system",
  });

  const payload = {
    exportedAt: new Date().toISOString(),
    app: "PhoneShop Pro",
    version: "0.4.0",
    schemaVersion: 5,
    erpSchemaVersion: 2,
    tenantId,
    data: {
      settings,
      users,
      customers,
      customerInteractions,
      suppliers,
      supplierPayments,
      supplierReturns,
      products,
      serializedItems,
      stockMovements,
      productVariants,
      productBatches,
      warehouses,
      tradeIns,
      repairServices,
      repairs,
      repairParts,
      repairPhotos,
      repairHistory,
      repairDiagnoses,
      repairQuotes,
      repairTasks,
      repairQualityChecks,
      repairPayments,
      repairWarranties,
      sales,
      saleItems,
      saleInstallments,
      saleReturns,
      salesQuotes,
      purchaseOrders,
      purchaseItems,
      expenses,
      cashShifts,
      cashRegisters,
      cashTransactions,
      customRoles,
      customFieldDefinitions,
      tenantModules,
      auditLogs,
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

// Safe idempotent JSON backup restore (tenant-scoped; preserves existing users/sessions so admin is never locked out)
export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("settings.manage");
  if (isAuthResponse(auth)) return auth;

  const tenantId = auth.tenantId;

  try {
    const body = await req.json();
    const data = body?.data;
    if (!data || typeof data !== "object") {
      return fail("Invalid backup file format (missing data object)", 422);
    }

    const restored = {
      settings: 0,
      customers: 0,
      suppliers: 0,
      products: 0,
      warehouses: 0,
      customRoles: 0,
      customFields: 0,
      repairServices: 0,
      expenses: 0,
      tradeIns: 0,
    };

    await prisma.$transaction(async (tx) => {
      if (Array.isArray(data.settings)) {
        for (const s of data.settings as { key?: string; value?: string }[]) {
          if (!s?.key || typeof s.key !== "string") continue;
          await tx.setting.upsert({
            where: { key: s.key },
            update: { value: String(s.value ?? "") },
            create: { key: s.key, value: String(s.value ?? "") },
          });
          restored.settings += 1;
        }
      }

      if (Array.isArray(data.warehouses)) {
        for (const w of data.warehouses as { name?: string; code?: string; branchName?: string; isDefault?: boolean; active?: boolean }[]) {
          if (!w?.name || !w?.code) continue;
          const existing = await tx.warehouse.findFirst({ where: { tenantId, code: String(w.code) } });
          if (!existing) {
            await tx.warehouse.create({
              data: {
                tenantId,
                name: String(w.name),
                code: String(w.code),
                branchName: String(w.branchName || "Main"),
                isDefault: Boolean(w.isDefault),
                active: w.active !== false,
              },
            });
            restored.warehouses += 1;
          }
        }
      }

      if (Array.isArray(data.customRoles)) {
        for (const r of data.customRoles as { name?: string; description?: string | null; permissionsJson?: string }[]) {
          if (!r?.name) continue;
          const existing = await tx.customRole.findFirst({ where: { tenantId, name: String(r.name) } });
          if (!existing) {
            await tx.customRole.create({
              data: {
                tenantId,
                name: String(r.name),
                description: r.description ?? null,
                permissionsJson: typeof r.permissionsJson === "string" ? r.permissionsJson : "[]",
              },
            });
            restored.customRoles += 1;
          }
        }
      }

      if (Array.isArray(data.customFieldDefinitions)) {
        for (const cf of data.customFieldDefinitions as { entityType?: string; fieldKey?: string; label?: string; fieldType?: string; optionsJson?: string | null; required?: boolean; active?: boolean }[]) {
          if (!cf?.entityType || !cf?.fieldKey || !cf?.label) continue;
          const existing = await tx.customFieldDefinition.findFirst({
            where: { tenantId, entityType: String(cf.entityType), fieldKey: String(cf.fieldKey) },
          });
          if (!existing) {
            await tx.customFieldDefinition.create({
              data: {
                tenantId,
                entityType: String(cf.entityType),
                fieldKey: String(cf.fieldKey),
                label: String(cf.label),
                fieldType: String(cf.fieldType || "text"),
                optionsJson: cf.optionsJson ?? null,
                required: Boolean(cf.required),
                active: cf.active !== false,
              },
            });
            restored.customFields += 1;
          }
        }
      }

      if (Array.isArray(data.customers)) {
        for (const c of data.customers as { name?: string; phone?: string; secondaryPhone?: string | null; email?: string | null; address?: string | null; city?: string | null; notes?: string | null; segment?: string; customValuesJson?: string | null }[]) {
          if (!c?.name || !c?.phone) continue;
          const existing = await tx.customer.findUnique({ where: { phone: String(c.phone) } });
          if (existing) {
            if (!assertTenantOwnership(existing.tenantId, tenantId)) continue;
            await tx.customer.update({
              where: { id: existing.id },
              data: {
                name: String(c.name),
                secondaryPhone: c.secondaryPhone ?? null,
                email: c.email ?? null,
                address: c.address ?? null,
                city: c.city ?? null,
                notes: c.notes ?? null,
                segment: c.segment || existing.segment || "REGULAR",
                customValuesJson: c.customValuesJson ?? existing.customValuesJson ?? null,
              },
            });
          } else {
            await tx.customer.create({
              data: {
                tenantId,
                name: String(c.name),
                phone: String(c.phone),
                secondaryPhone: c.secondaryPhone ?? null,
                email: c.email ?? null,
                address: c.address ?? null,
                city: c.city ?? null,
                notes: c.notes ?? null,
                segment: c.segment || "REGULAR",
                customValuesJson: c.customValuesJson ?? null,
              },
            });
          }
          restored.customers += 1;
        }
      }

      if (Array.isArray(data.suppliers)) {
        for (const sp of data.suppliers as { id?: string; name?: string; phone?: string | null; email?: string | null; address?: string | null; city?: string | null; notes?: string | null; balance?: number; rating?: number }[]) {
          if (!sp?.name) continue;
          const existing = sp.id
            ? await tx.supplier.findUnique({ where: { id: sp.id } })
            : await tx.supplier.findFirst({ where: { tenantId, name: String(sp.name) } });
          const rating = sp.rating !== undefined ? Math.min(5, Math.max(1, Math.round(Number(sp.rating)))) : 5;
          if (existing) {
            if (!assertTenantOwnership(existing.tenantId, tenantId)) continue;
            await tx.supplier.update({
              where: { id: existing.id },
              data: {
                name: String(sp.name),
                phone: sp.phone ?? null,
                email: sp.email ?? null,
                address: sp.address ?? null,
                city: sp.city ?? null,
                notes: sp.notes ?? null,
                balance: Number(sp.balance) || 0,
                rating,
              },
            });
          } else {
            await tx.supplier.create({
              data: {
                tenantId,
                name: String(sp.name),
                phone: sp.phone ?? null,
                email: sp.email ?? null,
                address: sp.address ?? null,
                city: sp.city ?? null,
                notes: sp.notes ?? null,
                balance: Number(sp.balance) || 0,
                rating,
              },
            });
          }
          restored.suppliers += 1;
        }
      }

      if (Array.isArray(data.products)) {
        for (const p of data.products as { sku?: string; name?: string; category?: string; brand?: string | null; description?: string | null; unit?: string; costPrice?: number; sellPrice?: number; wholesalePrice?: number; quantity?: number; minQuantity?: number; customValuesJson?: string | null }[]) {
          if (!p?.sku || !p?.name) continue;
          const existing = await tx.product.findUnique({ where: { sku: String(p.sku) } });
          if (existing) {
            if (!assertTenantOwnership(existing.tenantId, tenantId)) continue;
            await tx.product.update({
              where: { id: existing.id },
              data: {
                name: String(p.name),
                category: String(p.category || "general"),
                brand: p.brand ?? null,
                description: p.description ?? null,
                unit: p.unit || existing.unit || "piece",
                costPrice: Number(p.costPrice) || 0,
                sellPrice: Number(p.sellPrice) || 0,
                wholesalePrice: Number(p.wholesalePrice) || 0,
                quantity: Math.max(0, Math.floor(Number(p.quantity) || 0)),
                minQuantity: Math.max(0, Math.floor(Number(p.minQuantity) || 5)),
                customValuesJson: p.customValuesJson ?? existing.customValuesJson ?? null,
              },
            });
          } else {
            await tx.product.create({
              data: {
                tenantId,
                sku: String(p.sku),
                name: String(p.name),
                category: String(p.category || "general"),
                brand: p.brand ?? null,
                description: p.description ?? null,
                unit: p.unit || "piece",
                costPrice: Number(p.costPrice) || 0,
                sellPrice: Number(p.sellPrice) || 0,
                wholesalePrice: Number(p.wholesalePrice) || 0,
                quantity: Math.max(0, Math.floor(Number(p.quantity) || 0)),
                minQuantity: Math.max(0, Math.floor(Number(p.minQuantity) || 5)),
                customValuesJson: p.customValuesJson ?? null,
              },
            });
          }
          restored.products += 1;
        }
      }

      if (Array.isArray(data.repairServices)) {
        for (const srv of data.repairServices as { id?: string; name?: string; deviceType?: string; defaultPrice?: number; defaultWarrantyDays?: number; estimatedMinutes?: number; active?: boolean }[]) {
          if (!srv?.name) continue;
          const existing = srv.id ? await tx.repairService.findUnique({ where: { id: srv.id } }) : null;
          if (!existing) {
            await tx.repairService.create({
              data: {
                tenantId,
                name: String(srv.name),
                deviceType: String(srv.deviceType || "phone"),
                defaultPrice: Number(srv.defaultPrice) || 0,
                defaultWarrantyDays: Number(srv.defaultWarrantyDays) || 30,
                estimatedMinutes: Number(srv.estimatedMinutes) || 60,
                active: srv.active !== false,
              },
            });
            restored.repairServices += 1;
          }
        }
      }

      if (Array.isArray(data.expenses)) {
        for (const ex of data.expenses as { id?: string; title?: string; category?: string; amount?: number; date?: string; paidBy?: string | null; notes?: string | null }[]) {
          if (!ex?.title) continue;
          const existing = ex.id ? await tx.expense.findUnique({ where: { id: ex.id } }) : null;
          if (!existing) {
            await tx.expense.create({
              data: {
                tenantId,
                title: String(ex.title),
                category: String(ex.category || "general"),
                amount: Number(ex.amount) || 0,
                date: ex.date ? new Date(ex.date) : new Date(),
                paidBy: ex.paidBy ?? null,
                notes: ex.notes ?? null,
                createdById: auth.userId,
              },
            });
            restored.expenses += 1;
          }
        }
      }

      if (Array.isArray(data.tradeIns)) {
        for (const ti of data.tradeIns as { referenceNumber?: string; sellerName?: string; sellerPhone?: string; sellerIdNumber?: string; brand?: string; model?: string; storage?: string | null; color?: string | null; imei?: string; batteryHealth?: number | null; conditionNotes?: string | null; buyPrice?: number; resalePrice?: number; paymentMethod?: string; status?: string; notes?: string | null }[]) {
          if (!ti?.imei || !ti?.referenceNumber || !ti?.sellerName) continue;
          const existing = await tx.tradeIn.findUnique({ where: { imei: String(ti.imei) } });
          if (!existing) {
            await tx.tradeIn.create({
              data: {
                tenantId,
                referenceNumber: String(ti.referenceNumber),
                sellerName: String(ti.sellerName),
                sellerPhone: String(ti.sellerPhone ?? ""),
                sellerIdNumber: String(ti.sellerIdNumber ?? ""),
                brand: String(ti.brand ?? ""),
                model: String(ti.model ?? ""),
                storage: ti.storage ?? null,
                color: ti.color ?? null,
                imei: String(ti.imei),
                batteryHealth: ti.batteryHealth != null ? Number(ti.batteryHealth) : null,
                conditionNotes: ti.conditionNotes ?? null,
                buyPrice: Number(ti.buyPrice) || 0,
                resalePrice: Number(ti.resalePrice) || 0,
                paymentMethod: String(ti.paymentMethod || "cash"),
                status: String(ti.status || "IN_STOCK"),
                notes: ti.notes ?? null,
                createdById: auth.userId,
              },
            });
            restored.tradeIns += 1;
          }
        }
      }
    });

    await logAudit({
      userId: auth.userId,
      tenantId,
      action: "system.backup_restored",
      entity: "system",
      details: restored,
    });

    return ok({ restored });
  } catch (e) {
    console.error("backup restore error", e);
    return fail("Failed to restore backup", 500);
  }
}
