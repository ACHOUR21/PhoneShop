// ============================================================
// PhoneShop Pro - Cash Shift Reconciliation Helper
// Computes full cash drawer totals (POS sales, repair cash
// payments from RepairPayment ledger, expenses, and cash
// trade-in payouts) for a shift.
// ============================================================

import { prisma } from "@/lib/prisma";

export interface ShiftMetrics {
  totalCashSales: number;
  totalCardSales: number;
  totalTransferSales: number;
  totalRepairCash: number;
  totalExpenses: number;
  totalTradeInCash: number;
  salesCount: number;
  expectedCash: number;
}

export async function calculateShiftMetrics(shift: {
  id: string;
  userId: string;
  openingCash: number;
  openedAt: Date | string;
  closedAt?: Date | string | null;
}): Promise<ShiftMetrics> {
  const openedAt = shift.openedAt instanceof Date ? shift.openedAt : new Date(shift.openedAt);
  const endAt = shift.closedAt
    ? shift.closedAt instanceof Date
      ? shift.closedAt
      : new Date(shift.closedAt)
    : new Date();

  const [sales, repairCashPayments, repairPaymentLogs, expenses, tradeIns] = await Promise.all([
    prisma.sale.findMany({
      where: { shiftId: shift.id, status: { in: ["COMPLETED", "PENDING"] } },
    }),
    prisma.repairPayment.findMany({
      where: {
        receivedById: shift.userId,
        paymentMethod: "cash",
        paidAt: { gte: openedAt, lte: endAt },
      },
    }),
    prisma.auditLog.findMany({
      where: {
        action: "repair.payment",
        userId: shift.userId,
        createdAt: { gte: openedAt, lte: endAt },
      },
    }),
    prisma.expense.findMany({
      where: {
        createdById: shift.userId,
        createdAt: { gte: openedAt, lte: endAt },
      },
    }),
    prisma.tradeIn.findMany({
      where: {
        createdById: shift.userId,
        paymentMethod: "cash",
        createdAt: { gte: openedAt, lte: endAt },
      },
    }),
  ]);

  let totalCashSales = 0;
  let totalCardSales = 0;
  let totalTransferSales = 0;
  for (const s of sales) {
    const paid = Math.min(Number(s.total), Number(s.amountPaid ?? s.total));
    if (s.paymentMethod === "cash") totalCashSales += paid;
    else if (s.paymentMethod === "card") totalCardSales += paid;
    else totalTransferSales += paid;
  }

  // Prefer the authoritative RepairPayment ledger (covers both intake deposits and subsequent payments).
  // Fall back to legacy auditLog entries only when no RepairPayment rows exist for the shift window.
  let totalRepairCash = 0;
  if (repairCashPayments.length > 0) {
    for (const p of repairCashPayments) {
      totalRepairCash += Number(p.amount) || 0;
    }
  } else {
    for (const log of repairPaymentLogs) {
      try {
        const details = typeof log.details === "string" ? JSON.parse(log.details) : log.details;
        if (details?.paymentMethod === "cash") {
          totalRepairCash += Number(details.amount) || 0;
        }
      } catch {
        // Ignore malformed audit details
      }
    }
  }

  let totalExpenses = 0;
  for (const e of expenses) {
    totalExpenses += Number(e.amount) || 0;
  }

  let totalTradeInCash = 0;
  for (const ti of tradeIns) {
    totalTradeInCash += Number(ti.buyPrice) || 0;
  }

  const openingCash = Number(shift.openingCash) || 0;
  const expectedCash =
    openingCash + totalCashSales + totalRepairCash - totalExpenses - totalTradeInCash;

  return {
    totalCashSales,
    totalCardSales,
    totalTransferSales,
    totalRepairCash,
    totalExpenses,
    totalTradeInCash,
    salesCount: sales.length,
    expectedCash,
  };
}
