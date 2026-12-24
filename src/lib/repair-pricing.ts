// ============================================================
// PhoneShop Pro - Browser-safe Repair Pricing & QC Helpers
// Pure functions & types with zero Node.js or DB dependencies.
// ============================================================

export interface PricingPart {
  quantity: number;
  unitCost: number;
  unitPrice: number;
  total?: number;
  status?: string;
}

export interface PricingPayment {
  amount: number;
}

export interface RepairPricingInput {
  laborCost?: number;
  extraServicesCost?: number;
  discount?: number;
  tax?: number;
  estimatedCost?: number;
  finalCost?: number;
  deposit?: number;
  paidAmount?: number;
}

export interface RepairPricingBreakdown {
  partsCost: number;
  partsBillable: number;
  plannedPartsTotal: number;
  laborCost: number;
  extraServicesCost: number;
  discount: number;
  tax: number;
  subtotal: number;
  customerTotal: number;
  paidAmount: number;
  remainingBalance: number;
  paymentStatus: "UNPAID" | "PARTIAL" | "PAID";
  estimatedProfit: number;
}

export function calculateRepairPricing(
  repair: RepairPricingInput,
  parts: PricingPart[] = [],
  payments: PricingPayment[] = []
): RepairPricingBreakdown {
  let partsCost = 0;
  let issuedPartsBillable = 0;
  let plannedPartsTotal = 0;

  for (const p of parts) {
    const qty = Number(p.quantity) || 0;
    const cost = (Number(p.unitCost) || 0) * qty;
    const sell = Number(p.total ?? (Number(p.unitPrice) || 0) * qty) || 0;
    const status = p.status ?? "ISSUED";

    if (status === "RETURNED") continue;
    if (status === "PLANNED") {
      plannedPartsTotal += sell;
    } else {
      partsCost += cost;
      issuedPartsBillable += sell;
    }
  }

  const partsBillable = issuedPartsBillable > 0 ? issuedPartsBillable : plannedPartsTotal;
  const laborCost = Number(repair.laborCost) || 0;
  const extraServicesCost = Number(repair.extraServicesCost) || 0;
  const discount = Number(repair.discount) || 0;
  const tax = Number(repair.tax) || 0;

  const subtotal = partsBillable + laborCost + extraServicesCost;
  const formulaTotal = Math.max(0, subtotal - discount + tax);

  // If explicit formula components exist, use formulaTotal; else fall back to finalCost / estimatedCost
  const hasFormula = subtotal > 0 || discount > 0 || tax > 0;
  const customerTotal = hasFormula
    ? formulaTotal
    : Number(repair.finalCost) > 0
      ? Number(repair.finalCost)
      : Number(repair.estimatedCost) || 0;

  const ledgerPaid = payments.reduce((sum, pay) => sum + (Number(pay.amount) || 0), 0);
  const paidAmount = Math.max(ledgerPaid, Number(repair.paidAmount ?? 0), Number(repair.deposit ?? 0));
  const remainingBalance = Math.max(0, customerTotal - paidAmount);

  const paymentStatus: "UNPAID" | "PARTIAL" | "PAID" =
    paidAmount <= 0
      ? "UNPAID"
      : customerTotal > 0 && remainingBalance <= 0
        ? "PAID"
        : "PARTIAL";

  const estimatedProfit = customerTotal - partsCost - tax;

  return {
    partsCost,
    partsBillable,
    plannedPartsTotal,
    laborCost,
    extraServicesCost,
    discount,
    tax,
    subtotal,
    customerTotal,
    paidAmount,
    remainingBalance,
    paymentStatus,
    estimatedProfit,
  };
}

export interface QualityCheckTemplateItem {
  itemKey: string;
  isCore: boolean;
  deviceTypes?: string[];
}

export const DEFAULT_QC_ITEMS: QualityCheckTemplateItem[] = [
  { itemKey: "powerBoot", isCore: true },
  { itemKey: "screenTouch", isCore: true },
  { itemKey: "chargingPort", isCore: true },
  { itemKey: "batteryHealth", isCore: true },
  { itemKey: "cameras", isCore: false },
  { itemKey: "speakerEarpiece", isCore: false },
  { itemKey: "microphone", isCore: false },
  { itemKey: "networkSignal", isCore: true, deviceTypes: ["phone", "tablet", "watch"] },
  { itemKey: "buttons", isCore: false },
  { itemKey: "biometricsSensors", isCore: false, deviceTypes: ["phone", "tablet", "laptop"] },
  { itemKey: "originalFaultFixed", isCore: true },
];

export function getQcChecklistForDevice(deviceType: string): QualityCheckTemplateItem[] {
  return DEFAULT_QC_ITEMS.filter((item) => !item.deviceTypes || item.deviceTypes.includes(deviceType));
}
