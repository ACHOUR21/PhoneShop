// ============================================================
// Smart ERP Multi-Business Platform — Automatic Treasury Sync
// Atomically appends immutable CashTransaction entries and
// updates the tenant's active POS CashRegister inside the
// caller's database transaction for every real cash movement.
// ============================================================

import type { prisma } from "@/lib/prisma";

export interface CashLedgerSyncInput {
  tenantId: string;
  branchName?: string | null;
  type: "SALE" | "REPAIR" | "EXPENSE" | "SUPPLIER";
  direction: "IN" | "OUT";
  amount: number;
  paymentMethod?: string | null;
  reference?: string | null;
  notes?: string | null;
  userId?: string | null;
  shiftId?: string | null;
}

export async function recordCashLedgerMovement(
  tx: typeof prisma,
  input: CashLedgerSyncInput,
): Promise<{ registerId: string; transactionId: string; balanceAfter: number } | null> {
  const amount = Math.round((Number(input.amount) || 0) * 100) / 100;
  if (amount <= 0) return null;

  // Only physical cash movements hit the POS cash register
  const method = (input.paymentMethod ?? "cash").toLowerCase().trim();
  if (method && method !== "cash") return null;

  const branch = input.branchName?.trim() || "Main";

  // 1. Prefer an active POS register matching this branch, then any active POS register for the tenant
  let register = await tx.cashRegister.findFirst({
    where: { tenantId: input.tenantId, type: "POS", branchName: branch, active: true },
    orderBy: { createdAt: "asc" },
  });
  if (!register) {
    register = await tx.cashRegister.findFirst({
      where: { tenantId: input.tenantId, type: "POS", active: true },
      orderBy: { createdAt: "asc" },
    });
  }
  if (!register) {
    register = await tx.cashRegister.create({
      data: {
        tenantId: input.tenantId,
        branchName: branch,
        name: "الصندوق الرئيسي",
        type: "POS",
        currentBalance: 0,
        active: true,
      },
    });
  }

  const balanceBefore = Number(register.currentBalance) || 0;
  const signedDelta = input.direction === "IN" ? amount : -amount;
  const balanceAfter = Math.round((balanceBefore + signedDelta) * 100) / 100;

  await tx.cashRegister.update({
    where: { id: register.id },
    data: { currentBalance: balanceAfter },
  });

  const ledgerTx = await tx.cashTransaction.create({
    data: {
      tenantId: input.tenantId,
      registerId: register.id,
      shiftId: input.shiftId ?? null,
      type: input.type,
      direction: input.direction,
      amount,
      balanceBefore,
      balanceAfter,
      reference: input.reference?.trim() || null,
      notes: input.notes?.trim() || null,
      userId: input.userId ?? null,
    },
  });

  return { registerId: register.id, transactionId: ledgerTx.id, balanceAfter };
}
