import type { RepairPricingBreakdown } from "@/lib/repair-pricing";

export interface RepairDiagnosisItem {
  id: string;
  reportedIssue: string;
  observedSymptoms?: string | null;
  discoveredFault: string;
  testMeasurements?: string | null;
  probableCause?: string | null;
  proposedRepair: string;
  requiredParts?: string | null;
  partsCostEstimate: number;
  laborCostEstimate: number;
  totalEstimate: number;
  estimatedMinutes: number;
  notes?: string | null;
  technician?: { id: string; name: string } | null;
  createdAt: string;
}

export interface RepairQuoteItem {
  id: string;
  version: number;
  faultSummary: string;
  proposedWork: string;
  items?: string | null;
  partsTotal: number;
  laborCost: number;
  extraServices: number;
  discount: number;
  tax: number;
  total: number;
  validUntil?: string | null;
  status: string;
  decidedAt?: string | null;
  decidedBy?: { id: string; name: string } | null;
  decisionNotes?: string | null;
  createdBy?: { id: string; name: string } | null;
  createdAt: string;
}

export interface RepairTaskItem {
  id: string;
  title: string;
  type: "STEP" | "PAUSE" | "BLOCKER" | "EXTRA_FAULT";
  status: string;
  technicianId?: string | null;
  technician?: { id: string; name: string } | null;
  durationMinutes: number;
  notes?: string | null;
  requiresApproval: boolean;
  approved: boolean;
  startedAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
}

export interface RepairPartItem {
  id: string;
  productId?: string | null;
  sku?: string | null;
  name: string;
  quantity: number;
  unitCost: number;
  unitPrice: number;
  total: number;
  supplierSource?: string | null;
  batchOrSerial?: string | null;
  status: "PLANNED" | "ISSUED" | "RETURNED";
  issuedAt?: string | null;
  returnedAt?: string | null;
  product?: { id: string; sku: string; name: string; quantity: number } | null;
}

export interface RepairQualityCheckItem {
  id: string;
  itemKey: string;
  label: string;
  isCore: boolean;
  result: "PASS" | "FAIL" | "NA";
  notes?: string | null;
  checkedBy?: { id: string; name: string } | null;
  checkedAt: string;
  overrideReason?: string | null;
}

export interface RepairPaymentItem {
  id: string;
  referenceNumber: string;
  amount: number;
  paymentMethod: string;
  notes?: string | null;
  receivedBy?: { id: string; name: string } | null;
  paidAt: string;
}

export interface RepairWarrantyItem {
  id: string;
  warrantyDays: number;
  startsAt: string;
  endsAt: string;
  terms?: string | null;
  status: string;
  claimCheckResult?: string | null;
  claimDecisionReason?: string | null;
  inspectedBy?: { id: string; name: string } | null;
  inspectedAt?: string | null;
}

export interface RepairDetailRecord {
  id: string;
  ticketNumber: string;
  branch?: string;
  deviceType: string;
  brand: string;
  model: string;
  color?: string | null;
  serial?: string | null;
  batteryLevel?: number | null;
  unlockConsent?: boolean;
  unlockConsentNote?: string | null;
  accessories?: string | null;
  deviceCondition?: string | null;
  conditionNotes?: string | null;
  issue: string;
  diagnosis?: string | null;
  status: string;
  priority: string;
  assignedToId?: string | null;
  assignedTo?: { id: string; name: string } | null;
  createdBy?: { id: string; name: string } | null;
  deliveredBy?: { id: string; name: string } | null;
  receivedByName?: string | null;
  estimatedCost: number;
  laborCost: number;
  extraServicesCost: number;
  discount: number;
  tax: number;
  finalCost: number;
  deposit: number;
  paidAmount: number;
  paymentStatus: string;
  warrantyDays: number;
  requiresApproval: boolean;
  quoteStatus: string;
  dueDate?: string | null;
  startedAt?: string | null;
  readyAt?: string | null;
  notifiedAt?: string | null;
  notifyMethod?: string | null;
  returnedAt?: string | null;
  parentRepair?: { id: string; ticketNumber: string; status: string; createdAt: string } | null;
  childRepairs?: { id: string; ticketNumber: string; status: string; isWarrantyRepair: boolean; createdAt: string }[];
  isWarrantyRepair?: boolean;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
  customer: { id: string; name: string; phone: string; secondaryPhone?: string | null; email?: string | null };
  photos: { id: string; stage: string; caption?: string | null; dataUrl: string; createdAt: string }[];
  parts: RepairPartItem[];
  diagnoses: RepairDiagnosisItem[];
  quotes: RepairQuoteItem[];
  tasks: RepairTaskItem[];
  qualityChecks: RepairQualityCheckItem[];
  payments: RepairPaymentItem[];
  warranties: RepairWarrantyItem[];
  history: {
    id: string;
    fromStatus?: string | null;
    toStatus: string;
    note?: string | null;
    createdAt: string;
    changedBy?: { name: string } | null;
  }[];
}

export interface RepairTabBaseProps {
  repair: RepairDetailRecord;
  pricing: RepairPricingBreakdown;
  shop?: Record<string, string>;
  canEdit: boolean;
  canCreate: boolean;
  canPay: boolean;
  isManagerOrAdmin: boolean;
  onRefresh: () => void;
}
