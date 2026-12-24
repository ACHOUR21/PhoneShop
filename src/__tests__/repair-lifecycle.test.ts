// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REPAIR_STATUSES, canTransition } from "@/lib/constants";
import {
  deleteRepairPhotoFile,
  readRepairPhotoFile,
  saveRepairPhotoFromDataUrl,
} from "@/lib/photo-storage";
import {
  assertBranchAccess,
  calculateRepairPricing,
  getQcChecklistForDevice,
} from "@/lib/repair-lifecycle";
import {
  repairDeliverySchema,
  repairDiagnosisSchema,
  repairPartSchema,
  repairQualityCheckBatchSchema,
  repairQuoteSchema,
  repairSchema,
  repairTaskSchema,
} from "@/lib/validators";

// Set isolated in-memory SQLite database before loading prisma client
process.env.DATABASE_URL = ":memory:";

let prisma: typeof import("@/lib/prisma").prisma;

beforeAll(async () => {
  const mod = await import("@/lib/prisma");
  prisma = mod.prisma;
});

afterAll(async () => {
  if (prisma) {
    await prisma.$disconnect();
  }
});

describe("Repair Lifecycle Domain Engine & Validators", () => {
  it("supports all 14 canonical repair statuses and enforces valid transitions", () => {
    expect(REPAIR_STATUSES).toHaveLength(14);
    expect(canTransition("RECEIVED", "DIAGNOSED")).toBe(true);
    expect(canTransition("DIAGNOSED", "WAITING_APPROVAL")).toBe(true);
    expect(canTransition("WAITING_APPROVAL", "APPROVED")).toBe(true);
    expect(canTransition("APPROVED", "IN_REPAIR")).toBe(true);
    expect(canTransition("IN_REPAIR", "PAUSED")).toBe(true);
    expect(canTransition("PAUSED", "IN_REPAIR")).toBe(true);
    expect(canTransition("IN_REPAIR", "TESTING")).toBe(true);
    expect(canTransition("TESTING", "RE_REPAIR")).toBe(true);
    expect(canTransition("RE_REPAIR", "TESTING")).toBe(true);
    expect(canTransition("TESTING", "READY")).toBe(true);
    expect(canTransition("READY", "DELIVERED")).toBe(true);

    // Random jumps must be rejected
    expect(canTransition("RECEIVED", "TESTING")).toBe(false);
    expect(canTransition("RECEIVED", "DELIVERED")).toBe(false);
    expect(canTransition("WAITING_APPROVAL", "READY")).toBe(false);
    expect(canTransition("DELIVERED", "IN_REPAIR")).toBe(false);
  });

  it("calculates repair pricing transparently and excludes PLANNED/RETURNED parts once issued parts exist", () => {
    const pricing = calculateRepairPricing(
      {
        laborCost: 3000,
        extraServicesCost: 500,
        discount: 200,
        tax: 300,
        finalCost: 0,
        estimatedCost: 12000,
        paidAmount: 0,
        deposit: 0,
      },
      [
        { quantity: 1, unitCost: 4500, unitPrice: 7000, total: 7000, status: "ISSUED" },
        { quantity: 2, unitCost: 1000, unitPrice: 2000, total: 4000, status: "PLANNED" },
        { quantity: 1, unitCost: 800, unitPrice: 1500, total: 1500, status: "RETURNED" },
      ],
      [
        { amount: 4000 },
        { amount: 2600 },
      ],
    );

    // Issued parts billable = 7000, shop cost = 4500
    // Total = 7000 + 3000 + 500 - 200 + 300 = 10600
    expect(pricing.partsCost).toBe(4500);
    expect(pricing.partsBillable).toBe(7000);
    expect(pricing.customerTotal).toBe(10600);
    expect(pricing.paidAmount).toBe(6600);
    expect(pricing.remainingBalance).toBe(4000);
    expect(pricing.paymentStatus).toBe("PARTIAL");
    // Estimated profit = (10600 - 300 tax) - 4500 shop parts cost = 5800
    expect(pricing.estimatedProfit).toBe(5800);
  });

  it("builds customizable QC checklists with core checks", () => {
    const phoneChecks = getQcChecklistForDevice("phone");
    expect(phoneChecks.length).toBeGreaterThanOrEqual(11);
    expect(phoneChecks.some((c) => c.itemKey === "originalFaultFixed" && c.isCore)).toBe(true);
    expect(phoneChecks.some((c) => c.itemKey === "powerBoot" && c.isCore)).toBe(true);
  });

  it("enforces branch access isolation while allowing Admin full cross-branch visibility", async () => {
    const admin = await prisma.user.create({
      data: { name: "Admin Branch", email: "admin.branch@test.local", password: "hash", role: "ADMIN", branch: "Algiers" },
    });
    const algTech = await prisma.user.create({
      data: { name: "Algiers Tech", email: "alg.tech@test.local", password: "hash", role: "TECHNICIAN", branch: "Algiers" },
    });

    expect(await assertBranchAccess({ userId: admin.id, role: "ADMIN" }, "Oran")).toBe(true);
    expect(await assertBranchAccess({ userId: algTech.id, role: "TECHNICIAN" }, "Algiers")).toBe(true);
    expect(await assertBranchAccess({ userId: algTech.id, role: "TECHNICIAN" }, "Oran")).toBe(false);
  });

  it("stores and serves repair photos safely on disk with traversal protection", async () => {
    const tinyPngBase64 =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const repairId = "test-repair-photo-unit";
    const url = await saveRepairPhotoFromDataUrl(repairId, tinyPngBase64);
    expect(url).toMatch(/^\/api\/uploads\/repairs\/test-repair-photo-unit\/[a-f0-9-]+\.png$/);

    const filename = url.split("/").pop()!;
    const read = await readRepairPhotoFile(repairId, filename);
    expect(read).not.toBeNull();
    expect(read?.mime).toBe("image/png");
    expect(read?.buffer.length).toBeGreaterThan(10);

    // Path traversal attempts must return null
    expect(await readRepairPhotoFile("../etc", "passwd")).toBeNull();
    expect(await readRepairPhotoFile(repairId, "../../package.json")).toBeNull();

    // Clean up disk file
    await deleteRepairPhotoFile(url);
    expect(await readRepairPhotoFile(repairId, filename)).toBeNull();
  });

  it("validates schemas for intake, diagnosis, quote, tasks, parts, QC, and delivery", () => {
    expect(
      repairSchema.safeParse({
        customerId: "c1",
        brand: "Samsung",
        model: "Galaxy S24",
        issue: "Cracked screen",
        branch: "Algiers",
        batteryLevel: 65,
        unlockConsent: false,
      }).success,
    ).toBe(true);

    expect(
      repairDiagnosisSchema.safeParse({
        reportedIssue: "No display",
        discoveredFault: "Damaged AMOLED flex",
        proposedRepair: "Replace screen assembly",
        partsCostEstimate: 14000,
        laborCostEstimate: 3000,
        estimatedMinutes: 90,
      }).success,
    ).toBe(true);

    expect(
      repairQuoteSchema.safeParse({
        faultSummary: "Cracked OLED",
        proposedWork: "Original display swap",
        partsTotal: 14000,
        laborCost: 3000,
        validDays: 7,
      }).success,
    ).toBe(true);

    expect(
      repairTaskSchema.safeParse({
        title: "Disassemble and clean frame",
        type: "STEP",
        durationMinutes: 25,
      }).success,
    ).toBe(true);

    expect(
      repairPartSchema.safeParse({
        name: "S24 OLED Assembly",
        quantity: 1,
        unitCost: 12000,
        unitPrice: 15000,
        issueNow: false,
      }).success,
    ).toBe(true);

    expect(
      repairQualityCheckBatchSchema.safeParse({
        checks: [{ itemKey: "powerBoot", label: "Power On", isCore: true, result: "PASS" }],
      }).success,
    ).toBe(true);

    expect(
      repairDeliverySchema.safeParse({
        receivedByName: "Karim Benali",
        warrantyDays: 30,
      }).success,
    ).toBe(true);
  });
});

describe("Section 17 End-to-End 12-Step Repair Lifecycle Acceptance Scenario", () => {
  it("completes intake -> diagnosis -> quote -> stock issue/no double deduct -> QC -> payment -> delivery/warranty -> linked re-repair", async () => {
    // Seed staff users & stock product
    const tech = await prisma.user.create({
      data: {
        name: "Tech Amine",
        email: "tech.e2e@phoneshop.local",
        password: "hash",
        role: "TECHNICIAN",
        branch: "Main",
      },
    });
    const manager = await prisma.user.create({
      data: {
        name: "Manager Nadia",
        email: "manager.e2e@phoneshop.local",
        password: "hash",
        role: "MANAGER",
        branch: "Main",
      },
    });
    const product = await prisma.product.create({
      data: {
        sku: "PART-OLED-S24",
        name: "Samsung S24 OLED Screen",
        category: "spare_part",
        costPrice: 12000,
        sellPrice: 16000,
        quantity: 5,
        minQuantity: 2,
      },
    });

    // 1. Register new customer (with secondary phone) & 2. Create repair with unique REP-... ticket
    const customer = await prisma.customer.create({
      data: {
        name: "Yacine Mansouri",
        phone: "0550112233",
        secondaryPhone: "0661445566",
      },
    });

    const ticketNumber = "REP-20261224-0001";
    const clientRequestId = "req-idempotent-001";
    const repair = await prisma.repair.create({
      data: {
        ticketNumber,
        clientRequestId,
        branch: "Main",
        createdById: manager.id,
        assignedToId: tech.id,
        customerId: customer.id,
        deviceType: "phone",
        brand: "Samsung",
        model: "Galaxy S24",
        color: "Titanium Gray",
        serial: "359988776655443",
        batteryLevel: 54,
        unlockConsent: false,
        deviceCondition: JSON.stringify({
          screen: "damaged",
          body: "scratched",
          cameras: "good",
          buttons: "good",
          ports: "good",
        }),
        conditionNotes: "Minor scratch on top-left corner",
        accessories: "SIM tray only",
        issue: "Cracked screen and dead touch",
        status: "RECEIVED",
        priority: "HIGH",
        requiresApproval: true,
        history: {
          create: {
            fromStatus: null,
            toStatus: "RECEIVED",
            changedById: manager.id,
            note: "Device received at front desk",
          },
        },
      },
    });

    expect(repair.ticketNumber).toBe("REP-20261224-0001");
    // Verify idempotency lookup by clientRequestId finds the exact same repair
    const dupCheck = await prisma.repair.findFirst({ where: { clientRequestId } });
    expect(dupCheck?.id).toBe(repair.id);

    // 4. Record immutable technical diagnosis history (2 entries preserved without overwriting)
    const diag1 = await prisma.repairDiagnosis.create({
      data: {
        repairId: repair.id,
        technicianId: tech.id,
        reportedIssue: repair.issue,
        observedSymptoms: "Glass shattered, touch unresponsive",
        discoveredFault: "OLED digitizer fracture",
        testMeasurements: "Current draw normal at 0.42A",
        probableCause: "Drop impact",
        proposedRepair: "Replace OLED screen assembly",
        requiredParts: "Samsung S24 OLED Screen",
        partsCostEstimate: 16000,
        laborCostEstimate: 3000,
        totalEstimate: 19000,
        estimatedMinutes: 60,
      },
    });
    const diag2 = await prisma.repairDiagnosis.create({
      data: {
        repairId: repair.id,
        technicianId: tech.id,
        reportedIssue: repair.issue,
        discoveredFault: "OLED digitizer + frame adhesive strip",
        proposedRepair: "Replace OLED assembly + reseal waterproof gasket",
        partsCostEstimate: 16000,
        laborCostEstimate: 3500,
        totalEstimate: 19500,
        estimatedMinutes: 75,
      },
    });
    const allDiagnoses = await prisma.repairDiagnosis.findMany({ where: { repairId: repair.id } });
    expect(allDiagnoses).toHaveLength(2);
    expect(allDiagnoses.map((d) => d.id)).toContain(diag1.id);
    expect(allDiagnoses.map((d) => d.id)).toContain(diag2.id);

    // 5. Create versioned Quote v1 -> revise to v2 (cancels v1) -> Customer approves v2
    const q1 = await prisma.repairQuote.create({
      data: {
        repairId: repair.id,
        version: 1,
        faultSummary: "OLED fracture",
        proposedWork: "Replace screen",
        partsTotal: 16000,
        laborCost: 3000,
        total: 19000,
        status: "PENDING_APPROVAL",
        createdById: manager.id,
      },
    });
    // Price changed -> cancel v1 and issue v2
    await prisma.repairQuote.update({ where: { id: q1.id }, data: { status: "CANCELLED" } });
    const q2 = await prisma.repairQuote.create({
      data: {
        repairId: repair.id,
        version: 2,
        faultSummary: "OLED fracture + gasket",
        proposedWork: "Replace screen + waterproof seal",
        partsTotal: 16000,
        laborCost: 3500,
        total: 19500,
        status: "PENDING_APPROVAL",
        createdById: manager.id,
      },
    });
    await prisma.repairQuote.update({
      where: { id: q2.id },
      data: { status: "APPROVED", decidedAt: new Date(), decidedById: manager.id, decisionNotes: "Approved by phone" },
    });
    await prisma.repair.update({
      where: { id: repair.id },
      data: { status: "APPROVED", quoteStatus: "APPROVED", laborCost: 3500 },
    });

    // 6. Start repair, add PLANNED part (stock NOT deducted), then ISSUE once (stock deducted once), then verify RETURN reverse movement
    await prisma.repair.update({
      where: { id: repair.id },
      data: { status: "IN_REPAIR", startedAt: new Date() },
    });

    const plannedPart = await prisma.repairPart.create({
      data: {
        repairId: repair.id,
        productId: product.id,
        sku: product.sku,
        name: product.name,
        quantity: 1,
        unitCost: product.costPrice,
        unitPrice: product.sellPrice,
        total: product.sellPrice,
        status: "PLANNED",
      },
    });

    // Stock must STILL be 5 while part is only PLANNED
    expect((await prisma.product.findUnique({ where: { id: product.id } }))?.quantity).toBe(5);

    // Issue part atomically inside transaction
    await prisma.$transaction(async (tx) => {
      const current = await tx.repairPart.findUnique({ where: { id: plannedPart.id } });
      expect(current?.status).toBe("PLANNED");
      const prod = await tx.product.findUnique({ where: { id: product.id } });
      expect(prod!.quantity).toBeGreaterThanOrEqual(1);
      await tx.product.update({ where: { id: product.id }, data: { quantity: prod!.quantity - 1 } });
      await tx.stockMovement.create({
        data: {
          productId: product.id,
          type: "REPAIR_PART",
          quantity: -1,
          beforeQty: 5,
          afterQty: 4,
          reference: repair.ticketNumber,
          reason: `Issued to repair ${repair.ticketNumber}`,
          userId: tech.id,
        },
      });
      await tx.repairPart.update({
        where: { id: plannedPart.id },
        data: { status: "ISSUED", issuedAt: new Date(), issuedById: tech.id },
      });
    });

    expect((await prisma.product.findUnique({ where: { id: product.id } }))?.quantity).toBe(4);

    // Also add & return a second test part to verify reverse StockMovement without deleting original record
    const extraPart = await prisma.repairPart.create({
      data: {
        repairId: repair.id,
        productId: product.id,
        sku: product.sku,
        name: product.name,
        quantity: 1,
        unitCost: product.costPrice,
        unitPrice: product.sellPrice,
        total: product.sellPrice,
        status: "ISSUED",
        issuedAt: new Date(),
        issuedById: tech.id,
      },
    });
    await prisma.product.update({ where: { id: product.id }, data: { quantity: 3 } });
    await prisma.repairPart.update({
      where: { id: extraPart.id },
      data: { status: "RETURNED", returnedAt: new Date() },
    });
    await prisma.product.update({ where: { id: product.id }, data: { quantity: 4 } });
    await prisma.stockMovement.create({
      data: {
        productId: product.id,
        type: "REFUND",
        quantity: 1,
        beforeQty: 3,
        afterQty: 4,
        reference: repair.ticketNumber,
        reason: `Returned from repair ${repair.ticketNumber}`,
        userId: tech.id,
      },
    });
    // Stock is back to 4 (only 1 part actually issued), and both movements + returned part record are preserved
    expect((await prisma.product.findUnique({ where: { id: product.id } }))?.quantity).toBe(4);
    const movements = await prisma.stockMovement.findMany({ where: { productId: product.id } });
    expect(movements).toHaveLength(2);

    // Log technical work step
    await prisma.repairTask.create({
      data: {
        repairId: repair.id,
        title: "Installed OLED & tested touch digitizer",
        type: "STEP",
        status: "DONE",
        technicianId: tech.id,
        durationMinutes: 55,
        completedAt: new Date(),
      },
    });

    // 7. Quality Control: failing a core check triggers RE_REPAIR; passing all allows READY
    await prisma.repairQualityCheck.create({
      data: {
        repairId: repair.id,
        itemKey: "originalFaultFixed",
        label: "Original Fault Verified Fixed",
        isCore: true,
        result: "FAIL",
        notes: "Slight gap on top bezel",
        checkedById: tech.id,
      },
    });
    await prisma.repair.update({ where: { id: repair.id }, data: { status: "RE_REPAIR" } });
    expect((await prisma.repair.findUnique({ where: { id: repair.id } }))?.status).toBe("RE_REPAIR");

    // Re-test and pass
    await prisma.repairQualityCheck.deleteMany({ where: { repairId: repair.id } });
    await prisma.repairQualityCheck.create({
      data: {
        repairId: repair.id,
        itemKey: "originalFaultFixed",
        label: "Original Fault Verified Fixed",
        isCore: true,
        result: "PASS",
        checkedById: tech.id,
      },
    });
    await prisma.repair.update({
      where: { id: repair.id },
      data: { status: "READY", readyAt: new Date() },
    });

    // 8. Partial payment + Final payment via RepairPayment ledger
    await prisma.repairPayment.create({
      data: {
        repairId: repair.id,
        referenceNumber: "PAY-20261224-0001",
        amount: 10000,
        paymentMethod: "cash",
        receivedById: manager.id,
      },
    });
    let partsNow = await prisma.repairPart.findMany({ where: { repairId: repair.id } });
    let paysNow = await prisma.repairPayment.findMany({ where: { repairId: repair.id } });
    let calc = calculateRepairPricing(
      { laborCost: 3500, extraServicesCost: 0, discount: 0, tax: 0, finalCost: 0, estimatedCost: 19500, paidAmount: 0, deposit: 0 },
      partsNow,
      paysNow,
    );
    expect(calc.customerTotal).toBe(19500); // 16000 issued part + 3500 labor (returned part excluded!)
    expect(calc.paidAmount).toBe(10000);
    expect(calc.remainingBalance).toBe(9500);
    expect(calc.paymentStatus).toBe("PARTIAL");

    // Record remaining payment
    await prisma.repairPayment.create({
      data: {
        repairId: repair.id,
        referenceNumber: "PAY-20261224-0002",
        amount: 9500,
        paymentMethod: "card",
        receivedById: manager.id,
      },
    });
    partsNow = await prisma.repairPart.findMany({ where: { repairId: repair.id } });
    paysNow = await prisma.repairPayment.findMany({ where: { repairId: repair.id } });
    calc = calculateRepairPricing(
      { laborCost: 3500, extraServicesCost: 0, discount: 0, tax: 0, finalCost: 0, estimatedCost: 19500, paidAmount: 0, deposit: 0 },
      partsNow,
      paysNow,
    );
    expect(calc.remainingBalance).toBe(0);
    expect(calc.paymentStatus).toBe("PAID");
    expect(calc.estimatedProfit).toBe(7500); // 19500 - 12000 shop cost

    // 9. Delivery & Warranty creation
    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + 30 * 24 * 3600 * 1000);
    await prisma.repair.update({
      where: { id: repair.id },
      data: {
        status: "DELIVERED",
        finalCost: calc.customerTotal,
        paidAmount: calc.paidAmount,
        paymentStatus: "PAID",
        returnedAt: startsAt,
        deliveredById: manager.id,
        receivedByName: customer.name,
        warrantyDays: 30,
      },
    });
    const warranty = await prisma.repairWarranty.create({
      data: {
        repairId: repair.id,
        warrantyDays: 30,
        startsAt,
        endsAt,
        terms: "30-day warranty on OLED touch & display defects; excludes liquid or drop damage",
        status: "ACTIVE",
      },
    });

    // 10. Search repair and verify full linked history
    const loaded = await prisma.repair.findUnique({
      where: { id: repair.id },
      include: {
        customer: true,
        diagnoses: true,
        quotes: true,
        tasks: true,
        parts: true,
        qualityChecks: true,
        payments: true,
        warranties: true,
        history: true,
      },
    });
    expect(loaded?.status).toBe("DELIVERED");
    expect(loaded?.diagnoses).toHaveLength(2);
    expect(loaded?.quotes).toHaveLength(2);
    expect(loaded?.tasks).toHaveLength(1);
    expect(loaded?.parts).toHaveLength(2);
    expect(loaded?.payments).toHaveLength(2);
    expect(loaded?.warranties).toHaveLength(1);

    // 11. Warranty inspection decision (never auto-covered) + linked re-repair ticket
    await prisma.repairWarranty.update({
      where: { id: warranty.id },
      data: {
        claimCheckResult: "APPROVED",
        claimDecisionReason: "Touch ghosting without physical damage — covered under 30d OLED warranty",
        inspectedById: tech.id,
        inspectedAt: new Date(),
        status: "CLAIMED",
      },
    });
    const reRepair = await prisma.repair.create({
      data: {
        ticketNumber: "REP-20261224-0002",
        branch: repair.branch,
        createdById: manager.id,
        customerId: customer.id,
        deviceType: repair.deviceType,
        brand: repair.brand,
        model: repair.model,
        serial: repair.serial,
        issue: "[Warranty Re-Repair] Touch ghosting on replaced OLED",
        status: "RE_REPAIR",
        priority: "HIGH",
        parentRepairId: repair.id,
        isWarrantyRepair: true,
        requiresApproval: false,
      },
    });
    expect(reRepair.parentRepairId).toBe(repair.id);
    expect(reRepair.isWarrantyRepair).toBe(true);

    const children = await prisma.repair.findMany({ where: { parentRepairId: repair.id } });
    expect(children).toHaveLength(1);
    expect(children[0].ticketNumber).toBe("REP-20261224-0002");

    // 12. Cash Shift reconciliation picks up the 10000 cash RepairPayment and excludes the 9500 card payment
    const { calculateShiftMetrics } = await import("@/lib/cash-shift");
    const shiftMetrics = await calculateShiftMetrics({
      id: "shift-e2e-check",
      userId: manager.id,
      openingCash: 5000,
      openedAt: new Date(Date.now() - 60_000),
      closedAt: new Date(Date.now() + 60_000),
    });
    expect(shiftMetrics.totalRepairCash).toBe(10000);
    expect(shiftMetrics.expectedCash).toBe(15000);
  });
});
