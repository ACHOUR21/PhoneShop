import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { getSetting } from "@/lib/settings";
import { broadcast } from "@/lib/sse";
import { recordCashLedgerMovement } from "@/lib/treasury-sync";
import { generateTicketNumber } from "@/lib/utils";
import { calculateSaleTotals, saleSchema } from "@/lib/validators";

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("sales.view");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const search = searchParams.get("search") ?? "";
  const status = searchParams.get("status") ?? "";
  const paymentMethod = searchParams.get("paymentMethod") ?? "";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit")) || 20));

  const where: Record<string, unknown> = { tenantId: auth.tenantId };
  if (status) where.status = status;
  if (paymentMethod) where.paymentMethod = paymentMethod;
  if (search) {
    where.OR = [
      { invoiceNumber: { contains: search } },
      { customer: { name: { contains: search } } },
      { customer: { phone: { contains: search } } },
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
    where.createdAt = range;
  }

  const [total, sales] = await Promise.all([
    prisma.sale.count({ where }),
    prisma.sale.findMany({
      where,
      include: {
        customer: { select: { name: true, phone: true } },
        cashier: { select: { name: true } },
        items: true,
        installments: true,
        returns: true,
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return ok({ data: sales, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("sales.create");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = saleSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input", 422);

    const { customerId, items, discount, tax, paymentMethod, amountPaid, notes } = parsed.data;
    const { subtotal, total } = calculateSaleTotals(items, discount, tax);

    // Optional Split Payment legs: [{ method, amount, reference? }]
    const rawPayments = Array.isArray(body.payments) ? body.payments : [];
    const normalizedPayments: { method: string; amount: number; reference?: string }[] = rawPayments
      .map((p: { method?: string; amount?: unknown; reference?: string }) => ({
        method: String(p?.method || "cash").trim().toLowerCase(),
        amount: Math.round((Number(p?.amount) || 0) * 100) / 100,
        ...(p?.reference ? { reference: String(p.reference).trim().slice(0, 80) } : {}),
      }))
      .filter((p: { amount: number }) => p.amount > 0);

    const hasSplitPayments = normalizedPayments.length > 0;
    const distinctMethods = new Set(normalizedPayments.map((p) => p.method));
    const effectivePaymentMethod = hasSplitPayments
      ? distinctMethods.size > 1
        ? "split"
        : normalizedPayments[0].method
      : paymentMethod;
    const splitSum = normalizedPayments.reduce((s, p) => s + p.amount, 0);
    const actualPaid = hasSplitPayments
      ? splitSum
      : body.amountPaid === undefined || body.amountPaid === ""
        ? total
        : amountPaid;
    const saleStatus = actualPaid < total ? "PENDING" : "COMPLETED";

    const tenant = await prisma.tenant.findUnique({ where: { id: auth.tenantId } });
    const allowNegativeStock = Boolean(tenant?.allowNegativeStock);
    const invoicePrefix =
      (tenant?.invoicePrefix && String(tenant.invoicePrefix).trim()) ||
      (await getSetting("invoice_prefix")) ||
      "INV";
    const invoiceNumber = generateTicketNumber(invoicePrefix);

    const saleType = body.saleType === "WHOLESALE" ? "WHOLESALE" : "RETAIL";
    const orderMode = ["COUNTER", "DINE_IN", "TAKEAWAY", "DELIVERY"].includes(body.orderMode)
      ? String(body.orderMode)
      : "COUNTER";
    const tableNumber = body.tableNumber ? String(body.tableNumber).trim().slice(0, 30) : null;
    const branch = body.branch ? String(body.branch).trim().slice(0, 60) : "Main";
    const installmentsCount = Math.min(24, Math.max(0, Math.floor(Number(body.installmentsCount) || 0)));
    const remainingBalance = Math.max(0, total - actualPaid);
    const useInstallments = installmentsCount >= 2 && remainingBalance > 0;

    const lowStockAlerts: { id: string; name: string; quantity: number; minQuantity: number }[] = [];

    const sale = await prisma.$transaction(async (tx) => {
      // Verify stock inside the transaction for atomic concurrency safety
      const productCache = new Map<string, { id: string; name: string; quantity: number; minQuantity: number }>();
      for (const item of items) {
        if (!item.productId) continue;
        let product = productCache.get(item.productId);
        if (!product) {
          const found = await tx.product.findUnique({ where: { id: item.productId } });
          if (!found || (found.tenantId && found.tenantId !== auth.tenantId)) {
            throw new Error(`NOT_FOUND:${item.name}`);
          }
          product = {
            id: found.id,
            name: found.name,
            quantity: found.quantity,
            minQuantity: found.minQuantity,
          };
          productCache.set(item.productId, product);
        }
        if (!allowNegativeStock && product.quantity < item.quantity) {
          throw new Error(`LOW_STOCK:${product.name}:${product.quantity}`);
        }
        product.quantity -= item.quantity;
      }

      // Attach currently open cash shift if any
      const openShift = await tx.cashShift.findFirst({
        where: { tenantId: auth.tenantId, userId: auth.userId, status: "OPEN" },
        orderBy: { openedAt: "desc" },
      });

      const created = await tx.sale.create({
        data: {
          tenantId: auth.tenantId,
          branch,
          invoiceNumber,
          customerId: customerId || null,
          saleType,
          orderMode,
          tableNumber,
          installmentPlan: useInstallments,
          subtotal,
          discount,
          tax,
          total,
          paymentMethod: effectivePaymentMethod,
          paymentsJson: hasSplitPayments ? JSON.stringify(normalizedPayments) : null,
          amountPaid: actualPaid,
          status: saleStatus,
          cashierId: auth.userId,
          shiftId: openShift?.id ?? null,
          notes: notes || null,
          items: {
            create: items.map((i) => ({
              productId: i.productId || null,
              name: i.name,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
              total: i.quantity * i.unitPrice,
            })),
          },
        },
        include: { items: true, customer: { select: { name: true, phone: true } }, cashier: { select: { name: true } } },
      });

      // Generate installment schedule when sale uses installment plan
      if (useInstallments) {
        const baseAmount = Math.floor((remainingBalance / installmentsCount) * 100) / 100;
        let allocated = 0;
        for (let idx = 1; idx <= installmentsCount; idx++) {
          const isLast = idx === installmentsCount;
          const amt = isLast ? Math.round((remainingBalance - allocated) * 100) / 100 : baseAmount;
          allocated += amt;
          const due = new Date();
          due.setMonth(due.getMonth() + idx);
          await tx.saleInstallment.create({
            data: {
              tenantId: auth.tenantId,
              saleId: created.id,
              installmentNo: idx,
              dueDate: due,
              amount: amt,
              paidAmount: 0,
              status: "PENDING",
            },
          });
        }
      }

      // Deduct stock + log StockMovement + mark IMEI sold if provided
      for (const item of items) {
        if (item.productId) {
          const current = await tx.product.findUnique({ where: { id: item.productId } });
          if (current) {
            const beforeQty = current.quantity;
            const afterQty = beforeQty - item.quantity;
            await tx.product.update({
              where: { id: item.productId },
              data: { quantity: afterQty },
            });
            await tx.stockMovement.create({
              data: {
                productId: item.productId,
                type: "SALE",
                quantity: -item.quantity,
                beforeQty,
                afterQty,
                reference: invoiceNumber,
                reason: `Sale ${invoiceNumber}`,
                userId: auth.userId,
              },
            });
            if (afterQty <= current.minQuantity) {
              lowStockAlerts.push({ id: current.id, name: current.name, quantity: afterQty, minQuantity: current.minQuantity });
            }
          }
        }
        if (item.imei && item.imei.trim()) {
          const cleanImei = item.imei.trim();
          const serial = await tx.serializedItem.findUnique({ where: { imei: cleanImei } });
          if (serial && serial.status === "IN_STOCK") {
            const warrantyDays = Number(item.warrantyDays) || 0;
            const warrantyUntil =
              warrantyDays > 0 ? new Date(Date.now() + warrantyDays * 86_400_000) : null;
            await tx.serializedItem.update({
              where: { id: serial.id },
              data: { status: "SOLD", saleId: created.id, warrantyUntil },
            });
          }
          const tradeIn = await tx.tradeIn.findUnique({ where: { imei: cleanImei } });
          if (tradeIn && tradeIn.status === "IN_STOCK") {
            await tx.tradeIn.update({
              where: { id: tradeIn.id },
              data: { status: "SOLD" },
            });
          }
        }
      }

      // Sync ONLY physical cash portion into POS CashRegister
      const cashAmount = hasSplitPayments
        ? normalizedPayments.filter((p) => p.method === "cash").reduce((s, p) => s + p.amount, 0)
        : effectivePaymentMethod === "cash"
          ? Math.min(actualPaid, total)
          : 0;

      if (cashAmount > 0) {
        await recordCashLedgerMovement(tx, {
          tenantId: auth.tenantId,
          branchName: branch,
          type: "SALE",
          direction: "IN",
          amount: Math.min(cashAmount, total),
          paymentMethod: "cash",
          reference: invoiceNumber,
          notes: notes || (hasSplitPayments ? `POS Split Sale (cash leg) ${invoiceNumber}` : `POS Sale ${invoiceNumber}`),
          userId: auth.userId,
          shiftId: openShift?.id ?? null,
        });
      }

      return created;
    });

    for (const lp of lowStockAlerts) {
      await prisma.notification.create({
        data: {
          tenantId: auth.tenantId,
          title: `Low stock: ${lp.name}`,
          message: `Only ${lp.quantity} left (min ${lp.minQuantity})`,
          type: "stock",
          link: "/inventory",
        },
      });
      broadcast({
        type: "stock.low",
        title: `Low stock: ${lp.name}`,
        message: `Only ${lp.quantity} left`,
        link: "/inventory",
        data: { kind: "stock", id: lp.id },
      });
    }

    await prisma.notification.create({
      data: {
        tenantId: auth.tenantId,
        title: `New sale ${sale.invoiceNumber}`,
        message: `Total ${total} — ${paymentMethod}`,
        type: "sale",
        link: "/sales",
      },
    });
    broadcast({
      type: "sale.created",
      title: `New sale ${sale.invoiceNumber}`,
      message: `Total ${total}`,
      link: "/sales",
      data: { kind: "sale", id: sale.id },
    });

    return ok({ sale }, 201);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg.startsWith("NOT_FOUND:")) return fail(`Product not found: ${msg.slice(10)}`, 422);
    if (msg.startsWith("LOW_STOCK:")) {
      const [, name, qty] = msg.split(":");
      return fail(`Insufficient stock for ${name} (have ${qty})`, 422);
    }
    console.error("create sale error", e);
    return fail("Failed to create sale", 500);
  }
}
