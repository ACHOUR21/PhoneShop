// ============================================================
// PhoneShop Pro - data layer (node:sqlite backed, Prisma-like API)
// Supports transactions ($transaction), nested relation filters,
// multi-operator range filters, idempotent schema migrations,
// and cryptographic UUID generation.
// ============================================================

import { randomUUID } from "crypto";
import { DatabaseSync } from "node:sqlite";
import bcrypt from "bcryptjs";
import { mkdirSync } from "fs";
import { dirname, isAbsolute, join } from "path";

// ---------- connection ----------

function resolveDbPath(): string {
  const url = process.env.DATABASE_URL ?? "file:./dev.db";
  if (url === ":memory:" || url === "file::memory:") return ":memory:";
  const p = url.startsWith("file:") ? url.slice(5) : url;
  return isAbsolute(p) ? p : join(/* turbopackIgnore: true */ process.cwd(), p);
}

const globalForDb = globalThis as unknown as {
  __phoneshopDb?: DatabaseSync;
  __phoneshopDbPath?: string;
};

function maybeBootstrapAdmin(db: DatabaseSync) {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.toLowerCase().trim();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!email || !password) return;
  try {
    const row = db.prepare("SELECT COUNT(*) AS n FROM User").get() as { n: number };
    if (row.n > 0) return;
    const id = uid();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO User (id, name, email, password, role, active, language, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, 'ADMIN', 1, 'ar', ?, ?)`
    ).run(id, "Admin", email, bcrypt.hashSync(password, 10), now, now);
    console.log(`[bootstrap] admin user created: ${email}`);
  } catch (e) {
    console.error("[bootstrap] failed:", e);
  }
}

function getDb(): DatabaseSync {
  const file = resolveDbPath();
  if (!globalForDb.__phoneshopDb || globalForDb.__phoneshopDbPath !== file) {
    if (globalForDb.__phoneshopDb) {
      try {
        globalForDb.__phoneshopDb.close();
      } catch {
        /* ignore */
      }
    }
    for (const k of Object.keys(columnsCache)) delete columnsCache[k];
    if (file !== ":memory:") {
      mkdirSync(dirname(file), { recursive: true });
    }
    const db = new DatabaseSync(file);
    if (file !== ":memory:") {
      db.exec("PRAGMA journal_mode = WAL");
      db.exec("PRAGMA synchronous = NORMAL");
    }
    db.exec("PRAGMA foreign_keys = ON");
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec("BEGIN");
    try {
      migrate(db);
      maybeBootstrapAdmin(db);
      db.exec("COMMIT");
    } catch (e) {
      try {
        db.exec("ROLLBACK");
      } catch {
        /* ignore */
      }
      throw e;
    }
    globalForDb.__phoneshopDb = db;
    globalForDb.__phoneshopDbPath = file;
  }
  return globalForDb.__phoneshopDb;
}

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string) {
  const info = db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[];
  if (!info.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${definition}`);
    delete columnsCache[table];
  }
}

function migrate(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS User (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'CASHIER',
      phone TEXT, avatar TEXT, active INTEGER NOT NULL DEFAULT 1,
      twoFactorEnabled INTEGER NOT NULL DEFAULT 0, twoFactorSecret TEXT,
      twoFactorRecoveryCodes TEXT,
      language TEXT NOT NULL DEFAULT 'ar',
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Session (
      id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES User(id) ON DELETE CASCADE,
      userAgent TEXT, ip TEXT, createdAt TEXT NOT NULL,
      lastActive TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS PasswordResetToken (
      id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES User(id) ON DELETE CASCADE,
      tokenHash TEXT UNIQUE NOT NULL, expiresAt TEXT NOT NULL,
      usedAt TEXT, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Customer (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT UNIQUE NOT NULL,
      email TEXT, address TEXT, city TEXT, notes TEXT,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Repair (
      id TEXT PRIMARY KEY, ticketNumber TEXT UNIQUE NOT NULL, customerId TEXT NOT NULL REFERENCES Customer(id) ON DELETE CASCADE,
      deviceType TEXT NOT NULL DEFAULT 'phone', brand TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
      serial TEXT, passcode TEXT, accessories TEXT, conditionNotes TEXT,
      issue TEXT NOT NULL, diagnosis TEXT,
      status TEXT NOT NULL DEFAULT 'RECEIVED', priority TEXT NOT NULL DEFAULT 'MEDIUM',
      assignedToId TEXT REFERENCES User(id),
      estimatedCost REAL NOT NULL DEFAULT 0, finalCost REAL NOT NULL DEFAULT 0, deposit REAL NOT NULL DEFAULT 0,
      paidAmount REAL NOT NULL DEFAULT 0, paymentStatus TEXT NOT NULL DEFAULT 'UNPAID', paymentMethod TEXT,
      warrantyDays INTEGER NOT NULL DEFAULT 0,
      dueDate TEXT, returnedAt TEXT, notes TEXT,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS RepairPart (
      id TEXT PRIMARY KEY, repairId TEXT NOT NULL REFERENCES Repair(id) ON DELETE CASCADE,
      productId TEXT REFERENCES Product(id),
      name TEXT NOT NULL, quantity INTEGER NOT NULL DEFAULT 1,
      unitCost REAL NOT NULL DEFAULT 0, unitPrice REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS RepairPhoto (
      id TEXT PRIMARY KEY, repairId TEXT NOT NULL REFERENCES Repair(id) ON DELETE CASCADE,
      stage TEXT NOT NULL DEFAULT 'INTAKE', caption TEXT,
      dataUrl TEXT NOT NULL, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS RepairStatusHistory (
      id TEXT PRIMARY KEY, repairId TEXT NOT NULL REFERENCES Repair(id) ON DELETE CASCADE,
      fromStatus TEXT, toStatus TEXT NOT NULL, changedById TEXT REFERENCES User(id),
      note TEXT, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Product (
      id TEXT PRIMARY KEY, sku TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general', brand TEXT, description TEXT,
      costPrice REAL NOT NULL DEFAULT 0, sellPrice REAL NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 0, minQuantity INTEGER NOT NULL DEFAULT 5,
      image TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS StockMovement (
      id TEXT PRIMARY KEY, productId TEXT NOT NULL REFERENCES Product(id) ON DELETE CASCADE,
      type TEXT NOT NULL, quantity INTEGER NOT NULL,
      beforeQty INTEGER NOT NULL, afterQty INTEGER NOT NULL,
      reference TEXT, reason TEXT, userId TEXT REFERENCES User(id),
      createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Supplier (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT,
      address TEXT, city TEXT, notes TEXT, balance REAL NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS CashShift (
      id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES User(id),
      status TEXT NOT NULL DEFAULT 'OPEN',
      openingCash REAL NOT NULL DEFAULT 0, expectedCash REAL NOT NULL DEFAULT 0,
      closingCash REAL, difference REAL,
      totalCashSales REAL NOT NULL DEFAULT 0, totalCardSales REAL NOT NULL DEFAULT 0,
      totalTransferSales REAL NOT NULL DEFAULT 0, totalRepairCash REAL NOT NULL DEFAULT 0,
      totalExpenses REAL NOT NULL DEFAULT 0,
      notes TEXT, openedAt TEXT NOT NULL, closedAt TEXT
    );
    CREATE TABLE IF NOT EXISTS Sale (
      id TEXT PRIMARY KEY, invoiceNumber TEXT UNIQUE NOT NULL, customerId TEXT REFERENCES Customer(id),
      subtotal REAL NOT NULL DEFAULT 0, discount REAL NOT NULL DEFAULT 0, tax REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0, paymentMethod TEXT NOT NULL DEFAULT 'cash',
      amountPaid REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'COMPLETED',
      refundReason TEXT, refundedAt TEXT,
      cashierId TEXT REFERENCES User(id), shiftId TEXT REFERENCES CashShift(id),
      notes TEXT, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS SaleItem (
      id TEXT PRIMARY KEY, saleId TEXT NOT NULL REFERENCES Sale(id) ON DELETE CASCADE,
      productId TEXT REFERENCES Product(id),
      name TEXT NOT NULL, quantity INTEGER NOT NULL DEFAULT 1,
      unitPrice REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS PurchaseOrder (
      id TEXT PRIMARY KEY, poNumber TEXT UNIQUE NOT NULL,
      supplierId TEXT REFERENCES Supplier(id),
      supplier TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT', expectedDate TEXT, receivedDate TEXT,
      subtotal REAL NOT NULL DEFAULT 0, notes TEXT,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS PurchaseItem (
      id TEXT PRIMARY KEY, poId TEXT NOT NULL REFERENCES PurchaseOrder(id) ON DELETE CASCADE,
      productId TEXT REFERENCES Product(id),
      name TEXT NOT NULL, quantity INTEGER NOT NULL DEFAULT 1,
      unitCost REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0, received INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS SerializedItem (
      id TEXT PRIMARY KEY, productId TEXT NOT NULL REFERENCES Product(id) ON DELETE CASCADE,
      imei TEXT UNIQUE NOT NULL, status TEXT NOT NULL DEFAULT 'IN_STOCK',
      saleId TEXT REFERENCES Sale(id), purchaseOrderId TEXT REFERENCES PurchaseOrder(id),
      warrantyUntil TEXT, notes TEXT,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Expense (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'general',
      amount REAL NOT NULL DEFAULT 0, date TEXT NOT NULL,
      paidBy TEXT, notes TEXT, createdById TEXT REFERENCES User(id), createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Notification (
      id TEXT PRIMARY KEY, userId TEXT REFERENCES User(id) ON DELETE CASCADE,
      title TEXT NOT NULL, message TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'info',
      read INTEGER NOT NULL DEFAULT 0, link TEXT, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS NotificationRead (
      id TEXT PRIMARY KEY,
      notificationId TEXT NOT NULL REFERENCES Notification(id) ON DELETE CASCADE,
      userId TEXT NOT NULL REFERENCES User(id) ON DELETE CASCADE,
      readAt TEXT NOT NULL,
      UNIQUE(notificationId, userId)
    );
    CREATE TABLE IF NOT EXISTS AuditLog (
      id TEXT PRIMARY KEY, userId TEXT REFERENCES User(id),
      action TEXT NOT NULL, entity TEXT NOT NULL, entityId TEXT,
      details TEXT, ip TEXT, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS TradeIn (
      id TEXT PRIMARY KEY, referenceNumber TEXT UNIQUE NOT NULL,
      sellerName TEXT NOT NULL, sellerPhone TEXT NOT NULL, sellerIdNumber TEXT NOT NULL,
      brand TEXT NOT NULL, model TEXT NOT NULL, storage TEXT, color TEXT,
      imei TEXT UNIQUE NOT NULL, batteryHealth INTEGER, conditionNotes TEXT,
      buyPrice REAL NOT NULL DEFAULT 0, resalePrice REAL NOT NULL DEFAULT 0,
      paymentMethod TEXT NOT NULL DEFAULT 'cash', status TEXT NOT NULL DEFAULT 'IN_STOCK',
      productId TEXT REFERENCES Product(id), createdById TEXT REFERENCES User(id),
      notes TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS RepairService (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, deviceType TEXT NOT NULL DEFAULT 'phone',
      defaultPrice REAL NOT NULL DEFAULT 0, defaultWarrantyDays INTEGER NOT NULL DEFAULT 30,
      estimatedMinutes INTEGER NOT NULL DEFAULT 60, active INTEGER NOT NULL DEFAULT 1,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS SupplierPayment (
      id TEXT PRIMARY KEY, supplierId TEXT NOT NULL REFERENCES Supplier(id) ON DELETE CASCADE,
      amount REAL NOT NULL DEFAULT 0, paymentMethod TEXT NOT NULL DEFAULT 'cash',
      reference TEXT, notes TEXT, paidAt TEXT NOT NULL,
      createdById TEXT REFERENCES User(id), createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS RepairDiagnosis (
      id TEXT PRIMARY KEY, repairId TEXT NOT NULL REFERENCES Repair(id) ON DELETE CASCADE,
      technicianId TEXT REFERENCES User(id),
      reportedIssue TEXT NOT NULL, observedSymptoms TEXT, discoveredFault TEXT NOT NULL,
      testMeasurements TEXT, probableCause TEXT, proposedRepair TEXT NOT NULL,
      requiredParts TEXT, partsCostEstimate REAL NOT NULL DEFAULT 0,
      laborCostEstimate REAL NOT NULL DEFAULT 0, totalEstimate REAL NOT NULL DEFAULT 0,
      estimatedMinutes INTEGER NOT NULL DEFAULT 60, notes TEXT, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS RepairQuote (
      id TEXT PRIMARY KEY, repairId TEXT NOT NULL REFERENCES Repair(id) ON DELETE CASCADE,
      version INTEGER NOT NULL DEFAULT 1, faultSummary TEXT NOT NULL, proposedWork TEXT NOT NULL,
      items TEXT, partsTotal REAL NOT NULL DEFAULT 0, laborCost REAL NOT NULL DEFAULT 0,
      extraServices REAL NOT NULL DEFAULT 0, discount REAL NOT NULL DEFAULT 0,
      tax REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0,
      validUntil TEXT, status TEXT NOT NULL DEFAULT 'DRAFT',
      decidedAt TEXT, decidedById TEXT REFERENCES User(id), decisionNotes TEXT,
      createdById TEXT REFERENCES User(id), createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS RepairTask (
      id TEXT PRIMARY KEY, repairId TEXT NOT NULL REFERENCES Repair(id) ON DELETE CASCADE,
      title TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'STEP',
      status TEXT NOT NULL DEFAULT 'PENDING', technicianId TEXT REFERENCES User(id),
      durationMinutes INTEGER NOT NULL DEFAULT 0, notes TEXT,
      requiresApproval INTEGER NOT NULL DEFAULT 0, approved INTEGER NOT NULL DEFAULT 0,
      startedAt TEXT, completedAt TEXT, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS RepairQualityCheck (
      id TEXT PRIMARY KEY, repairId TEXT NOT NULL REFERENCES Repair(id) ON DELETE CASCADE,
      itemKey TEXT NOT NULL, label TEXT NOT NULL,
      isCore INTEGER NOT NULL DEFAULT 1, result TEXT NOT NULL DEFAULT 'NA',
      notes TEXT, checkedById TEXT REFERENCES User(id), checkedAt TEXT NOT NULL,
      overrideReason TEXT, overriddenById TEXT
    );
    CREATE TABLE IF NOT EXISTS RepairPayment (
      id TEXT PRIMARY KEY, repairId TEXT NOT NULL REFERENCES Repair(id) ON DELETE CASCADE,
      referenceNumber TEXT UNIQUE NOT NULL, amount REAL NOT NULL DEFAULT 0,
      paymentMethod TEXT NOT NULL DEFAULT 'cash', notes TEXT,
      receivedById TEXT REFERENCES User(id), paidAt TEXT NOT NULL, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS RepairWarranty (
      id TEXT PRIMARY KEY, repairId TEXT NOT NULL REFERENCES Repair(id) ON DELETE CASCADE,
      warrantyDays INTEGER NOT NULL DEFAULT 30, startsAt TEXT NOT NULL, endsAt TEXT NOT NULL,
      terms TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE',
      claimCheckResult TEXT, claimDecisionReason TEXT,
      inspectedById TEXT REFERENCES User(id), inspectedAt TEXT, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Tenant (
      id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      phone TEXT, email TEXT, address TEXT, city TEXT, taxId TEXT, logoUrl TEXT,
      currency TEXT NOT NULL DEFAULT 'DZD', defaultLanguage TEXT NOT NULL DEFAULT 'ar',
      planCode TEXT NOT NULL DEFAULT 'STARTER', subscriptionStatus TEXT NOT NULL DEFAULT 'TRIAL',
      trialEndsAt TEXT, currentPeriodEnd TEXT, active INTEGER NOT NULL DEFAULT 1,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Branch (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL DEFAULT 'default-tenant' REFERENCES Tenant(id) ON DELETE CASCADE,
      name TEXT NOT NULL, code TEXT NOT NULL, phone TEXT, address TEXT, city TEXT,
      isDefault INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS SubscriptionInvoice (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL REFERENCES Tenant(id) ON DELETE CASCADE,
      invoiceNumber TEXT UNIQUE NOT NULL, planCode TEXT NOT NULL,
      billingCycle TEXT NOT NULL DEFAULT 'MONTHLY', amount REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'DZD', paymentMethod TEXT NOT NULL DEFAULT 'chargily',
      status TEXT NOT NULL DEFAULT 'PENDING', proofReference TEXT, proofNote TEXT,
      reviewedById TEXT, paidAt TEXT, periodStart TEXT, periodEnd TEXT, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS StockTransfer (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL DEFAULT 'default-tenant',
      referenceNumber TEXT UNIQUE NOT NULL, fromBranch TEXT NOT NULL, toBranch TEXT NOT NULL,
      productId TEXT NOT NULL REFERENCES Product(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL DEFAULT 1, imei TEXT, status TEXT NOT NULL DEFAULT 'IN_TRANSIT',
      notes TEXT, createdById TEXT, receivedById TEXT, receivedAt TEXT,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS TenantModule (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL REFERENCES Tenant(id) ON DELETE CASCADE,
      moduleKey TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
      configJson TEXT, updatedAt TEXT NOT NULL,
      UNIQUE(tenantId, moduleKey)
    );
    CREATE TABLE IF NOT EXISTS CustomFieldDefinition (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL REFERENCES Tenant(id) ON DELETE CASCADE,
      entityType TEXT NOT NULL, fieldKey TEXT NOT NULL, label TEXT NOT NULL,
      fieldType TEXT NOT NULL DEFAULT 'text', optionsJson TEXT,
      required INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
      createdAt TEXT NOT NULL,
      UNIQUE(tenantId, entityType, fieldKey)
    );
    CREATE TABLE IF NOT EXISTS CustomRole (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL REFERENCES Tenant(id) ON DELETE CASCADE,
      name TEXT NOT NULL, description TEXT, permissionsJson TEXT NOT NULL DEFAULT '[]',
      isSystem INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Warehouse (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL REFERENCES Tenant(id) ON DELETE CASCADE,
      branchName TEXT NOT NULL DEFAULT 'Main', name TEXT NOT NULL, code TEXT NOT NULL,
      isDefault INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ProductVariant (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL DEFAULT 'default-tenant',
      productId TEXT NOT NULL REFERENCES Product(id) ON DELETE CASCADE,
      sku TEXT NOT NULL, color TEXT, size TEXT, priceDelta REAL NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ProductBatch (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL DEFAULT 'default-tenant',
      productId TEXT NOT NULL REFERENCES Product(id) ON DELETE CASCADE,
      warehouseId TEXT REFERENCES Warehouse(id),
      batchNumber TEXT NOT NULL, expiryDate TEXT, quantity INTEGER NOT NULL DEFAULT 0,
      unitCost REAL NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS SaleInstallment (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL DEFAULT 'default-tenant',
      saleId TEXT NOT NULL REFERENCES Sale(id) ON DELETE CASCADE,
      installmentNo INTEGER NOT NULL DEFAULT 1, dueDate TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0, paidAmount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING', paidAt TEXT, notes TEXT,
      createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS SaleReturn (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL DEFAULT 'default-tenant',
      saleId TEXT NOT NULL REFERENCES Sale(id) ON DELETE CASCADE,
      returnNumber TEXT UNIQUE NOT NULL, type TEXT NOT NULL DEFAULT 'RETURN',
      itemsJson TEXT NOT NULL DEFAULT '[]', refundAmount REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL, createdById TEXT REFERENCES User(id), createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS CashRegister (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL REFERENCES Tenant(id) ON DELETE CASCADE,
      branchName TEXT NOT NULL DEFAULT 'Main', name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'POS', currentBalance REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS CashTransaction (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL DEFAULT 'default-tenant',
      registerId TEXT NOT NULL REFERENCES CashRegister(id) ON DELETE CASCADE,
      shiftId TEXT REFERENCES CashShift(id),
      type TEXT NOT NULL, direction TEXT NOT NULL DEFAULT 'IN',
      amount REAL NOT NULL DEFAULT 0, balanceBefore REAL NOT NULL DEFAULT 0,
      balanceAfter REAL NOT NULL DEFAULT 0, reference TEXT, notes TEXT,
      userId TEXT REFERENCES User(id), createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS AiQueryLog (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL DEFAULT 'default-tenant',
      userId TEXT REFERENCES User(id), prompt TEXT NOT NULL,
      intent TEXT NOT NULL DEFAULT 'general', responseSummary TEXT,
      createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS SupplierReturn (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL DEFAULT 'default-tenant',
      supplierId TEXT NOT NULL REFERENCES Supplier(id) ON DELETE CASCADE,
      returnNumber TEXT NOT NULL UNIQUE, productId TEXT NOT NULL REFERENCES Product(id),
      quantity INTEGER NOT NULL DEFAULT 1, unitCost REAL NOT NULL DEFAULT 0,
      totalAmount REAL NOT NULL DEFAULT 0, reason TEXT NOT NULL,
      createdById TEXT REFERENCES User(id), createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS SalesQuote (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL DEFAULT 'default-tenant',
      quoteNumber TEXT NOT NULL UNIQUE, customerId TEXT REFERENCES Customer(id),
      branch TEXT NOT NULL DEFAULT 'Main', saleType TEXT NOT NULL DEFAULT 'RETAIL',
      itemsJson TEXT NOT NULL DEFAULT '[]', subtotal REAL NOT NULL DEFAULT 0,
      discount REAL NOT NULL DEFAULT 0, tax REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0, validUntil TEXT,
      status TEXT NOT NULL DEFAULT 'DRAFT', convertedSaleId TEXT,
      notes TEXT, createdById TEXT REFERENCES User(id),
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS CustomerInteraction (
      id TEXT PRIMARY KEY, tenantId TEXT NOT NULL DEFAULT 'default-tenant',
      customerId TEXT NOT NULL REFERENCES Customer(id) ON DELETE CASCADE,
      channel TEXT NOT NULL DEFAULT 'PHONE', direction TEXT NOT NULL DEFAULT 'OUTBOUND',
      summary TEXT NOT NULL, nextFollowUpAt TEXT,
      createdById TEXT REFERENCES User(id), createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS SaasPlanConfig (
      id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE,
      monthlyPriceDzd REAL NOT NULL DEFAULT 0, yearlyPriceDzd REAL NOT NULL DEFAULT 0,
      trialDays INTEGER NOT NULL DEFAULT 14,
      maxBranches INTEGER, maxUsers INTEGER, maxMonthlyRepairs INTEGER,
      updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);

    CREATE INDEX IF NOT EXISTS idx_branch_tenant ON Branch(tenantId);
    CREATE INDEX IF NOT EXISTS idx_sub_inv_tenant ON SubscriptionInvoice(tenantId);
    CREATE INDEX IF NOT EXISTS idx_transfer_tenant ON StockTransfer(tenantId);
    CREATE INDEX IF NOT EXISTS idx_tenant_mod_tenant ON TenantModule(tenantId);
    CREATE INDEX IF NOT EXISTS idx_custom_field_tenant ON CustomFieldDefinition(tenantId);
    CREATE INDEX IF NOT EXISTS idx_custom_role_tenant ON CustomRole(tenantId);
    CREATE INDEX IF NOT EXISTS idx_warehouse_tenant ON Warehouse(tenantId);
    CREATE INDEX IF NOT EXISTS idx_variant_prod ON ProductVariant(productId);
    CREATE INDEX IF NOT EXISTS idx_batch_prod ON ProductBatch(productId);
    CREATE INDEX IF NOT EXISTS idx_installment_sale ON SaleInstallment(saleId);
    CREATE INDEX IF NOT EXISTS idx_sale_return_sale ON SaleReturn(saleId);
    CREATE INDEX IF NOT EXISTS idx_cash_reg_tenant ON CashRegister(tenantId);
    CREATE INDEX IF NOT EXISTS idx_cash_tx_reg ON CashTransaction(registerId);
    CREATE INDEX IF NOT EXISTS idx_ai_log_tenant ON AiQueryLog(tenantId);
    CREATE INDEX IF NOT EXISTS idx_supplier_ret_tenant ON SupplierReturn(tenantId);
    CREATE INDEX IF NOT EXISTS idx_supplier_ret_sup ON SupplierReturn(supplierId);
    CREATE INDEX IF NOT EXISTS idx_sales_quote_tenant ON SalesQuote(tenantId);
    CREATE INDEX IF NOT EXISTS idx_cust_int_tenant ON CustomerInteraction(tenantId);
    CREATE INDEX IF NOT EXISTS idx_cust_int_cust ON CustomerInteraction(customerId);
    CREATE INDEX IF NOT EXISTS idx_repair_customer ON Repair(customerId);
    CREATE INDEX IF NOT EXISTS idx_repair_status ON Repair(status);
    CREATE INDEX IF NOT EXISTS idx_repair_part_repair ON RepairPart(repairId);
    CREATE INDEX IF NOT EXISTS idx_repair_diag_repair ON RepairDiagnosis(repairId);
    CREATE INDEX IF NOT EXISTS idx_repair_quote_repair ON RepairQuote(repairId);
    CREATE INDEX IF NOT EXISTS idx_repair_task_repair ON RepairTask(repairId);
    CREATE INDEX IF NOT EXISTS idx_repair_qc_repair ON RepairQualityCheck(repairId);
    CREATE INDEX IF NOT EXISTS idx_repair_pay_repair ON RepairPayment(repairId);
    CREATE INDEX IF NOT EXISTS idx_repair_war_repair ON RepairWarranty(repairId);
    CREATE INDEX IF NOT EXISTS idx_sale_created ON Sale(createdAt);
    CREATE INDEX IF NOT EXISTS idx_notif_created ON Notification(createdAt);
    CREATE INDEX IF NOT EXISTS idx_notif_read_user ON NotificationRead(userId);
    CREATE INDEX IF NOT EXISTS idx_stock_mov_prod ON StockMovement(productId);
    CREATE INDEX IF NOT EXISTS idx_serial_prod ON SerializedItem(productId);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON AuditLog(createdAt);
    CREATE INDEX IF NOT EXISTS idx_shift_status ON CashShift(status);
    CREATE INDEX IF NOT EXISTS idx_supplier_pay ON SupplierPayment(supplierId);
  `);

  // Idempotent upgrades for existing SQLite databases created with older versions
  ensureColumn(db, "Tenant", "businessTypeCode", "TEXT NOT NULL DEFAULT 'phone_repair'");
  ensureColumn(db, "Tenant", "primaryColor", "TEXT NOT NULL DEFAULT '#2563eb'");
  ensureColumn(db, "Tenant", "accentColor", "TEXT NOT NULL DEFAULT '#10b981'");
  ensureColumn(db, "Tenant", "invoicePrefix", "TEXT NOT NULL DEFAULT 'INV'");
  ensureColumn(db, "Tenant", "taxRate", "REAL NOT NULL DEFAULT 0");
  ensureColumn(db, "Tenant", "allowNegativeStock", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "User", "tenantId", "TEXT NOT NULL DEFAULT 'default-tenant'");
  ensureColumn(db, "User", "isSuperAdmin", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "User", "customRoleId", "TEXT REFERENCES CustomRole(id)");
  ensureColumn(db, "User", "twoFactorRecoveryCodes", "TEXT");
  ensureColumn(db, "User", "commissionRate", "REAL NOT NULL DEFAULT 0");
  ensureColumn(db, "User", "branch", "TEXT");
  ensureColumn(db, "Customer", "tenantId", "TEXT NOT NULL DEFAULT 'default-tenant'");
  ensureColumn(db, "Customer", "secondaryPhone", "TEXT");
  ensureColumn(db, "Repair", "tenantId", "TEXT NOT NULL DEFAULT 'default-tenant'");
  ensureColumn(db, "Repair", "clientRequestId", "TEXT");
  ensureColumn(db, "Repair", "branch", "TEXT NOT NULL DEFAULT 'Main'");
  ensureColumn(db, "Repair", "createdById", "TEXT REFERENCES User(id)");
  ensureColumn(db, "Repair", "color", "TEXT");
  ensureColumn(db, "Repair", "batteryLevel", "INTEGER");
  ensureColumn(db, "Repair", "passcode", "TEXT");
  ensureColumn(db, "Repair", "unlockConsent", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "Repair", "unlockConsentNote", "TEXT");
  ensureColumn(db, "Repair", "accessories", "TEXT");
  ensureColumn(db, "Repair", "deviceCondition", "TEXT");
  ensureColumn(db, "Repair", "conditionNotes", "TEXT");
  ensureColumn(db, "Repair", "laborCost", "REAL NOT NULL DEFAULT 0");
  ensureColumn(db, "Repair", "extraServicesCost", "REAL NOT NULL DEFAULT 0");
  ensureColumn(db, "Repair", "discount", "REAL NOT NULL DEFAULT 0");
  ensureColumn(db, "Repair", "tax", "REAL NOT NULL DEFAULT 0");
  ensureColumn(db, "Repair", "paidAmount", "REAL NOT NULL DEFAULT 0");
  ensureColumn(db, "Repair", "paymentStatus", "TEXT NOT NULL DEFAULT 'UNPAID'");
  ensureColumn(db, "Repair", "paymentMethod", "TEXT");
  ensureColumn(db, "Repair", "warrantyDays", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "Repair", "requiresApproval", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn(db, "Repair", "quoteStatus", "TEXT NOT NULL DEFAULT 'NONE'");
  ensureColumn(db, "Repair", "quoteRespondedAt", "TEXT");
  ensureColumn(db, "Repair", "startedAt", "TEXT");
  ensureColumn(db, "Repair", "readyAt", "TEXT");
  ensureColumn(db, "Repair", "notifiedAt", "TEXT");
  ensureColumn(db, "Repair", "notifyMethod", "TEXT");
  ensureColumn(db, "Repair", "deliveredById", "TEXT REFERENCES User(id)");
  ensureColumn(db, "Repair", "receivedByName", "TEXT");
  ensureColumn(db, "Repair", "parentRepairId", "TEXT REFERENCES Repair(id)");
  ensureColumn(db, "Repair", "isWarrantyRepair", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "RepairPart", "sku", "TEXT");
  ensureColumn(db, "RepairPart", "supplierSource", "TEXT");
  ensureColumn(db, "RepairPart", "batchOrSerial", "TEXT");
  ensureColumn(db, "RepairPart", "status", "TEXT NOT NULL DEFAULT 'ISSUED'");
  ensureColumn(db, "RepairPart", "issuedAt", "TEXT");
  ensureColumn(db, "RepairPart", "issuedById", "TEXT");
  ensureColumn(db, "RepairPart", "returnedAt", "TEXT");
  ensureColumn(db, "Product", "tenantId", "TEXT NOT NULL DEFAULT 'default-tenant'");
  ensureColumn(db, "Product", "unit", "TEXT NOT NULL DEFAULT 'piece'");
  ensureColumn(db, "Product", "wholesalePrice", "REAL NOT NULL DEFAULT 0");
  ensureColumn(db, "Product", "trackBatches", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "Product", "trackVariants", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "Product", "customValuesJson", "TEXT");
  ensureColumn(db, "Sale", "tenantId", "TEXT NOT NULL DEFAULT 'default-tenant'");
  ensureColumn(db, "Sale", "branch", "TEXT NOT NULL DEFAULT 'Main'");
  ensureColumn(db, "Sale", "saleType", "TEXT NOT NULL DEFAULT 'RETAIL'");
  ensureColumn(db, "Sale", "orderMode", "TEXT NOT NULL DEFAULT 'COUNTER'");
  ensureColumn(db, "Sale", "tableNumber", "TEXT");
  ensureColumn(db, "Sale", "installmentPlan", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "Sale", "refundReason", "TEXT");
  ensureColumn(db, "Sale", "refundedAt", "TEXT");
  ensureColumn(db, "Sale", "shiftId", "TEXT REFERENCES CashShift(id)");
  ensureColumn(db, "Supplier", "tenantId", "TEXT NOT NULL DEFAULT 'default-tenant'");
  ensureColumn(db, "PurchaseOrder", "tenantId", "TEXT NOT NULL DEFAULT 'default-tenant'");
  ensureColumn(db, "PurchaseOrder", "supplierId", "TEXT REFERENCES Supplier(id)");
  ensureColumn(db, "Expense", "tenantId", "TEXT NOT NULL DEFAULT 'default-tenant'");
  ensureColumn(db, "CashShift", "tenantId", "TEXT NOT NULL DEFAULT 'default-tenant'");
  ensureColumn(db, "Notification", "tenantId", "TEXT NOT NULL DEFAULT 'default-tenant'");
  ensureColumn(db, "AuditLog", "tenantId", "TEXT NOT NULL DEFAULT 'default-tenant'");
  ensureColumn(db, "AuditLog", "branch", "TEXT");
  ensureColumn(db, "AuditLog", "beforeValue", "TEXT");
  ensureColumn(db, "AuditLog", "afterValue", "TEXT");
  ensureColumn(db, "TradeIn", "tenantId", "TEXT NOT NULL DEFAULT 'default-tenant'");
  ensureColumn(db, "RepairService", "tenantId", "TEXT NOT NULL DEFAULT 'default-tenant'");
  ensureColumn(db, "Customer", "segment", "TEXT NOT NULL DEFAULT 'REGULAR'");
  ensureColumn(db, "Customer", "customValuesJson", "TEXT");
  ensureColumn(db, "Supplier", "rating", "INTEGER NOT NULL DEFAULT 5");
  ensureColumn(db, "Supplier", "customValuesJson", "TEXT");
  ensureColumn(db, "Repair", "customValuesJson", "TEXT");
  ensureColumn(db, "Sale", "paymentsJson", "TEXT");

  // Ensure default tenant, default branch, default warehouse & default cash register exist
  const nowIso = new Date().toISOString();
  const hasDefaultTenant = db.prepare(`SELECT id FROM "Tenant" WHERE id = 'default-tenant'`).get();
  if (!hasDefaultTenant) {
    db.prepare(
      `INSERT INTO "Tenant" (id, slug, name, businessTypeCode, currency, defaultLanguage, planCode, subscriptionStatus, active, createdAt, updatedAt)
       VALUES ('default-tenant', 'main-shop', 'PhoneShop Pro', 'phone_repair', 'DZD', 'ar', 'PRO', 'ACTIVE', 1, ?, ?)`
    ).run(nowIso, nowIso);
  }
  const hasDefaultBranch = db.prepare(`SELECT id FROM "Branch" WHERE tenantId = 'default-tenant' LIMIT 1`).get();
  if (!hasDefaultBranch) {
    db.prepare(
      `INSERT INTO "Branch" (id, tenantId, name, code, isDefault, active, createdAt, updatedAt)
       VALUES ('default-branch', 'default-tenant', 'Main', 'MAIN', 1, 1, ?, ?)`
    ).run(nowIso, nowIso);
  }
  const hasDefaultWh = db.prepare(`SELECT id FROM "Warehouse" WHERE tenantId = 'default-tenant' LIMIT 1`).get();
  if (!hasDefaultWh) {
    db.prepare(
      `INSERT INTO "Warehouse" (id, tenantId, branchName, name, code, isDefault, active, createdAt, updatedAt)
       VALUES ('default-warehouse', 'default-tenant', 'Main', 'المخزن الرئيسي', 'WH-MAIN', 1, 1, ?, ?)`
    ).run(nowIso, nowIso);
  }
  const hasDefaultReg = db.prepare(`SELECT id FROM "CashRegister" WHERE tenantId = 'default-tenant' LIMIT 1`).get();
  if (!hasDefaultReg) {
    db.prepare(
      `INSERT INTO "CashRegister" (id, tenantId, branchName, name, type, currentBalance, active, createdAt, updatedAt)
       VALUES ('default-register', 'default-tenant', 'Main', 'الصندوق الرئيسي', 'POS', 0, 1, ?, ?)`
    ).run(nowIso, nowIso);
  }
}

// ---------- model metadata ----------

interface RelationDef {
  model: string;
  fk: string; // FK column holding the link
  many: boolean; // true = FK lives on the related table
}

interface ModelDef {
  table: string;
  pk: string;
  dates: string[];
  bools: string[];
  relations: Record<string, RelationDef>;
}

const MODELS: Record<string, ModelDef> = {
  tenant: {
    table: "Tenant",
    pk: "id",
    dates: ["trialEndsAt", "currentPeriodEnd", "createdAt", "updatedAt"],
    bools: ["active", "allowNegativeStock"],
    relations: {
      users: { model: "user", fk: "tenantId", many: true },
      branches: { model: "branch", fk: "tenantId", many: true },
      warehouses: { model: "warehouse", fk: "tenantId", many: true },
      invoices: { model: "subscriptionInvoice", fk: "tenantId", many: true },
      modules: { model: "tenantModule", fk: "tenantId", many: true },
      customFields: { model: "customFieldDefinition", fk: "tenantId", many: true },
      customRoles: { model: "customRole", fk: "tenantId", many: true },
      cashRegisters: { model: "cashRegister", fk: "tenantId", many: true },
    },
  },
  tenantModule: {
    table: "TenantModule",
    pk: "id",
    dates: ["updatedAt"],
    bools: ["enabled"],
    relations: { tenant: { model: "tenant", fk: "tenantId", many: false } },
  },
  customFieldDefinition: {
    table: "CustomFieldDefinition",
    pk: "id",
    dates: ["createdAt"],
    bools: ["required", "active"],
    relations: { tenant: { model: "tenant", fk: "tenantId", many: false } },
  },
  customRole: {
    table: "CustomRole",
    pk: "id",
    dates: ["createdAt", "updatedAt"],
    bools: ["isSystem"],
    relations: {
      tenant: { model: "tenant", fk: "tenantId", many: false },
      users: { model: "user", fk: "customRoleId", many: true },
    },
  },
  warehouse: {
    table: "Warehouse",
    pk: "id",
    dates: ["createdAt", "updatedAt"],
    bools: ["isDefault", "active"],
    relations: {
      tenant: { model: "tenant", fk: "tenantId", many: false },
      batches: { model: "productBatch", fk: "warehouseId", many: true },
    },
  },
  productVariant: {
    table: "ProductVariant",
    pk: "id",
    dates: ["createdAt", "updatedAt"],
    bools: [],
    relations: { product: { model: "product", fk: "productId", many: false } },
  },
  productBatch: {
    table: "ProductBatch",
    pk: "id",
    dates: ["expiryDate", "createdAt", "updatedAt"],
    bools: [],
    relations: {
      product: { model: "product", fk: "productId", many: false },
      warehouse: { model: "warehouse", fk: "warehouseId", many: false },
    },
  },
  saleInstallment: {
    table: "SaleInstallment",
    pk: "id",
    dates: ["dueDate", "paidAt", "createdAt"],
    bools: [],
    relations: { sale: { model: "sale", fk: "saleId", many: false } },
  },
  saleReturn: {
    table: "SaleReturn",
    pk: "id",
    dates: ["createdAt"],
    bools: [],
    relations: {
      sale: { model: "sale", fk: "saleId", many: false },
      createdBy: { model: "user", fk: "createdById", many: false },
    },
  },
  cashRegister: {
    table: "CashRegister",
    pk: "id",
    dates: ["createdAt", "updatedAt"],
    bools: ["active"],
    relations: {
      tenant: { model: "tenant", fk: "tenantId", many: false },
      transactions: { model: "cashTransaction", fk: "registerId", many: true },
    },
  },
  cashTransaction: {
    table: "CashTransaction",
    pk: "id",
    dates: ["createdAt"],
    bools: [],
    relations: {
      register: { model: "cashRegister", fk: "registerId", many: false },
      user: { model: "user", fk: "userId", many: false },
    },
  },
  aiQueryLog: {
    table: "AiQueryLog",
    pk: "id",
    dates: ["createdAt"],
    bools: [],
    relations: { user: { model: "user", fk: "userId", many: false } },
  },
  supplierReturn: {
    table: "SupplierReturn",
    pk: "id",
    dates: ["createdAt"],
    bools: [],
    relations: {
      supplier: { model: "supplier", fk: "supplierId", many: false },
      product: { model: "product", fk: "productId", many: false },
      createdBy: { model: "user", fk: "createdById", many: false },
    },
  },
  salesQuote: {
    table: "SalesQuote",
    pk: "id",
    dates: ["validUntil", "createdAt", "updatedAt"],
    bools: [],
    relations: {
      customer: { model: "customer", fk: "customerId", many: false },
      createdBy: { model: "user", fk: "createdById", many: false },
    },
  },
  customerInteraction: {
    table: "CustomerInteraction",
    pk: "id",
    dates: ["nextFollowUpAt", "createdAt"],
    bools: [],
    relations: {
      customer: { model: "customer", fk: "customerId", many: false },
      createdBy: { model: "user", fk: "createdById", many: false },
    },
  },
  saasPlanConfig: {
    table: "SaasPlanConfig",
    pk: "id",
    dates: ["updatedAt"],
    bools: [],
    relations: {},
  },
  branch: {
    table: "Branch",
    pk: "id",
    dates: ["createdAt", "updatedAt"],
    bools: ["isDefault", "active"],
    relations: {
      tenant: { model: "tenant", fk: "tenantId", many: false },
    },
  },
  subscriptionInvoice: {
    table: "SubscriptionInvoice",
    pk: "id",
    dates: ["paidAt", "periodStart", "periodEnd", "createdAt"],
    bools: [],
    relations: {
      tenant: { model: "tenant", fk: "tenantId", many: false },
    },
  },
  stockTransfer: {
    table: "StockTransfer",
    pk: "id",
    dates: ["receivedAt", "createdAt", "updatedAt"],
    bools: [],
    relations: {
      product: { model: "product", fk: "productId", many: false },
    },
  },
  user: {
    table: "User",
    pk: "id",
    dates: ["createdAt", "updatedAt"],
    bools: ["active", "twoFactorEnabled", "isSuperAdmin"],
    relations: {
      tenant: { model: "tenant", fk: "tenantId", many: false },
    },
  },
  session: {
    table: "Session",
    pk: "id",
    dates: ["createdAt", "lastActive"],
    bools: ["revoked"],
    relations: { user: { model: "user", fk: "userId", many: false } },
  },
  passwordResetToken: {
    table: "PasswordResetToken",
    pk: "id",
    dates: ["expiresAt", "usedAt", "createdAt"],
    bools: [],
    relations: { user: { model: "user", fk: "userId", many: false } },
  },
  customer: {
    table: "Customer",
    pk: "id",
    dates: ["createdAt", "updatedAt"],
    bools: [],
    relations: {
      repairs: { model: "repair", fk: "customerId", many: true },
      sales: { model: "sale", fk: "customerId", many: true },
    },
  },
  repair: {
    table: "Repair",
    pk: "id",
    dates: ["dueDate", "startedAt", "readyAt", "notifiedAt", "returnedAt", "quoteRespondedAt", "createdAt", "updatedAt"],
    bools: ["unlockConsent", "requiresApproval", "isWarrantyRepair"],
    relations: {
      customer: { model: "customer", fk: "customerId", many: false },
      createdBy: { model: "user", fk: "createdById", many: false },
      assignedTo: { model: "user", fk: "assignedToId", many: false },
      deliveredBy: { model: "user", fk: "deliveredById", many: false },
      parentRepair: { model: "repair", fk: "parentRepairId", many: false },
      childRepairs: { model: "repair", fk: "parentRepairId", many: true },
      history: { model: "repairStatusHistory", fk: "repairId", many: true },
      parts: { model: "repairPart", fk: "repairId", many: true },
      photos: { model: "repairPhoto", fk: "repairId", many: true },
      diagnoses: { model: "repairDiagnosis", fk: "repairId", many: true },
      quotes: { model: "repairQuote", fk: "repairId", many: true },
      tasks: { model: "repairTask", fk: "repairId", many: true },
      qualityChecks: { model: "repairQualityCheck", fk: "repairId", many: true },
      payments: { model: "repairPayment", fk: "repairId", many: true },
      warranties: { model: "repairWarranty", fk: "repairId", many: true },
    },
  },
  repairPhoto: {
    table: "RepairPhoto",
    pk: "id",
    dates: ["createdAt"],
    bools: [],
    relations: {
      repair: { model: "repair", fk: "repairId", many: false },
    },
  },
  repairPart: {
    table: "RepairPart",
    pk: "id",
    dates: ["issuedAt", "returnedAt", "createdAt"],
    bools: [],
    relations: {
      repair: { model: "repair", fk: "repairId", many: false },
      product: { model: "product", fk: "productId", many: false },
    },
  },
  repairDiagnosis: {
    table: "RepairDiagnosis",
    pk: "id",
    dates: ["createdAt"],
    bools: [],
    relations: {
      repair: { model: "repair", fk: "repairId", many: false },
      technician: { model: "user", fk: "technicianId", many: false },
    },
  },
  repairQuote: {
    table: "RepairQuote",
    pk: "id",
    dates: ["validUntil", "decidedAt", "createdAt"],
    bools: [],
    relations: {
      repair: { model: "repair", fk: "repairId", many: false },
      createdBy: { model: "user", fk: "createdById", many: false },
      decidedBy: { model: "user", fk: "decidedById", many: false },
    },
  },
  repairTask: {
    table: "RepairTask",
    pk: "id",
    dates: ["startedAt", "completedAt", "createdAt"],
    bools: ["requiresApproval", "approved"],
    relations: {
      repair: { model: "repair", fk: "repairId", many: false },
      technician: { model: "user", fk: "technicianId", many: false },
    },
  },
  repairQualityCheck: {
    table: "RepairQualityCheck",
    pk: "id",
    dates: ["checkedAt"],
    bools: ["isCore"],
    relations: {
      repair: { model: "repair", fk: "repairId", many: false },
      checkedBy: { model: "user", fk: "checkedById", many: false },
    },
  },
  repairPayment: {
    table: "RepairPayment",
    pk: "id",
    dates: ["paidAt", "createdAt"],
    bools: [],
    relations: {
      repair: { model: "repair", fk: "repairId", many: false },
      receivedBy: { model: "user", fk: "receivedById", many: false },
    },
  },
  repairWarranty: {
    table: "RepairWarranty",
    pk: "id",
    dates: ["startsAt", "endsAt", "inspectedAt", "createdAt"],
    bools: [],
    relations: {
      repair: { model: "repair", fk: "repairId", many: false },
      inspectedBy: { model: "user", fk: "inspectedById", many: false },
    },
  },
  repairStatusHistory: {
    table: "RepairStatusHistory",
    pk: "id",
    dates: ["createdAt"],
    bools: [],
    relations: {
      repair: { model: "repair", fk: "repairId", many: false },
      changedBy: { model: "user", fk: "changedById", many: false },
    },
  },
  product: {
    table: "Product",
    pk: "id",
    dates: ["createdAt", "updatedAt"],
    bools: ["trackBatches", "trackVariants"],
    relations: {
      stockMovements: { model: "stockMovement", fk: "productId", many: true },
      serializedItems: { model: "serializedItem", fk: "productId", many: true },
      variants: { model: "productVariant", fk: "productId", many: true },
      batches: { model: "productBatch", fk: "productId", many: true },
    },
  },
  stockMovement: {
    table: "StockMovement",
    pk: "id",
    dates: ["createdAt"],
    bools: [],
    relations: {
      product: { model: "product", fk: "productId", many: false },
      user: { model: "user", fk: "userId", many: false },
    },
  },
  serializedItem: {
    table: "SerializedItem",
    pk: "id",
    dates: ["warrantyUntil", "createdAt", "updatedAt"],
    bools: [],
    relations: {
      product: { model: "product", fk: "productId", many: false },
      sale: { model: "sale", fk: "saleId", many: false },
      purchaseOrder: { model: "purchaseOrder", fk: "purchaseOrderId", many: false },
    },
  },
  sale: {
    table: "Sale",
    pk: "id",
    dates: ["createdAt", "refundedAt"],
    bools: ["installmentPlan"],
    relations: {
      customer: { model: "customer", fk: "customerId", many: false },
      cashier: { model: "user", fk: "cashierId", many: false },
      shift: { model: "cashShift", fk: "shiftId", many: false },
      items: { model: "saleItem", fk: "saleId", many: true },
      serializedItems: { model: "serializedItem", fk: "saleId", many: true },
      installments: { model: "saleInstallment", fk: "saleId", many: true },
      returns: { model: "saleReturn", fk: "saleId", many: true },
    },
  },
  saleItem: {
    table: "SaleItem",
    pk: "id",
    dates: [],
    bools: [],
    relations: {
      sale: { model: "sale", fk: "saleId", many: false },
      product: { model: "product", fk: "productId", many: false },
    },
  },
  supplier: {
    table: "Supplier",
    pk: "id",
    dates: ["createdAt", "updatedAt"],
    bools: [],
    relations: {
      purchaseOrders: { model: "purchaseOrder", fk: "supplierId", many: true },
      payments: { model: "supplierPayment", fk: "supplierId", many: true },
    },
  },
  supplierPayment: {
    table: "SupplierPayment",
    pk: "id",
    dates: ["paidAt", "createdAt"],
    bools: [],
    relations: {
      supplier: { model: "supplier", fk: "supplierId", many: false },
      createdBy: { model: "user", fk: "createdById", many: false },
    },
  },
  tradeIn: {
    table: "TradeIn",
    pk: "id",
    dates: ["createdAt", "updatedAt"],
    bools: [],
    relations: {
      product: { model: "product", fk: "productId", many: false },
      createdBy: { model: "user", fk: "createdById", many: false },
    },
  },
  repairService: {
    table: "RepairService",
    pk: "id",
    dates: ["createdAt", "updatedAt"],
    bools: ["active"],
    relations: {},
  },
  purchaseOrder: {
    table: "PurchaseOrder",
    pk: "id",
    dates: ["expectedDate", "receivedDate", "createdAt", "updatedAt"],
    bools: [],
    relations: {
      supplierRef: { model: "supplier", fk: "supplierId", many: false },
      items: { model: "purchaseItem", fk: "poId", many: true },
    },
  },
  purchaseItem: {
    table: "PurchaseItem",
    pk: "id",
    dates: [],
    bools: [],
    relations: {
      product: { model: "product", fk: "productId", many: false },
    },
  },
  expense: {
    table: "Expense",
    pk: "id",
    dates: ["date", "createdAt"],
    bools: [],
    relations: { createdBy: { model: "user", fk: "createdById", many: false } },
  },
  cashShift: {
    table: "CashShift",
    pk: "id",
    dates: ["openedAt", "closedAt"],
    bools: [],
    relations: {
      user: { model: "user", fk: "userId", many: false },
      sales: { model: "sale", fk: "shiftId", many: true },
    },
  },
  notification: {
    table: "Notification",
    pk: "id",
    dates: ["createdAt"],
    bools: ["read"],
    relations: {
      user: { model: "user", fk: "userId", many: false },
      reads: { model: "notificationRead", fk: "notificationId", many: true },
    },
  },
  notificationRead: {
    table: "NotificationRead",
    pk: "id",
    dates: ["readAt"],
    bools: [],
    relations: {
      notification: { model: "notification", fk: "notificationId", many: false },
      user: { model: "user", fk: "userId", many: false },
    },
  },
  auditLog: {
    table: "AuditLog",
    pk: "id",
    dates: ["createdAt"],
    bools: [],
    relations: { user: { model: "user", fk: "userId", many: false } },
  },
  setting: { table: "Setting", pk: "key", dates: [], bools: [], relations: {} },
};

function uid(): string {
  return randomUUID();
}

function toStored(model: string, key: string, value: unknown): unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const def = MODELS[model];
  if (def.bools.includes(key)) return value ? 1 : 0;
  if (def.dates.includes(key)) {
    if (value instanceof Date) return value.toISOString();
    return String(value);
  }
  return value;
}

function fromStored(model: string, row: Record<string, unknown>): Record<string, unknown> {
  const def = MODELS[model];
  const out: Record<string, unknown> = { ...row };
  for (const k of def.bools) {
    if (out[k] !== null && out[k] !== undefined) out[k] = Number(out[k]) === 1;
  }
  for (const k of def.dates) {
    if (out[k] !== null && out[k] !== undefined) out[k] = new Date(String(out[k]));
  }
  return out;
}

// ---------- where builder ----------

type Where = Record<string, unknown>;

const FILTER_OPS = new Set(["contains", "gte", "lte", "gt", "lt", "in", "notIn", "not"]);

function buildWhere(model: string, where: Where | undefined, params: unknown[], tableAlias?: string): string {
  if (!where || Object.keys(where).length === 0) return "";
  const def = MODELS[model];
  const prefix = tableAlias ? `"${tableAlias}".` : `"${def.table}".`;
  const clauses: string[] = [];

  for (const [key, raw] of Object.entries(where)) {
    if (raw === undefined) continue;

    if (key === "OR" && Array.isArray(raw)) {
      const parts = raw
        .map((sub) => {
          const sql = buildWhere(model, sub as Where, params, tableAlias);
          return sql ? `(${sql})` : null;
        })
        .filter(Boolean) as string[];
      if (parts.length > 0) clauses.push(`(${parts.join(" OR ")})`);
      continue;
    }
    if (key === "AND" && Array.isArray(raw)) {
      const parts = raw
        .map((sub) => {
          const sql = buildWhere(model, sub as Where, params, tableAlias);
          return sql ? `(${sql})` : null;
        })
        .filter(Boolean) as string[];
      if (parts.length > 0) clauses.push(`(${parts.join(" AND ")})`);
      continue;
    }

    // Nested relation filter: e.g. { customer: { name: { contains: "Ali" } } }
    const rel = def.relations[key];
    if (rel && raw !== null && typeof raw === "object" && !Array.isArray(raw) && !(raw instanceof Date)) {
      const target = MODELS[rel.model];
      const subSql = buildWhere(rel.model, raw as Where, params);
      if (subSql) {
        if (rel.many) {
          clauses.push(
            `EXISTS (SELECT 1 FROM "${target.table}" WHERE "${target.table}"."${rel.fk}" = ${prefix}"${def.pk}" AND (${subSql}))`
          );
        } else {
          clauses.push(
            `EXISTS (SELECT 1 FROM "${target.table}" WHERE "${target.table}"."${target.pk}" = ${prefix}"${rel.fk}" AND (${subSql}))`
          );
        }
      }
      continue;
    }

    const value = raw as Record<string, unknown> | unknown;
    if (value !== null && typeof value === "object" && !(value instanceof Date) && !Array.isArray(value)) {
      const obj = value as Record<string, unknown>;
      const opClauses: string[] = [];
      for (const op of Object.keys(obj)) {
        if (!FILTER_OPS.has(op)) continue;
        if (op === "contains") {
          opClauses.push(`LOWER(${prefix}"${key}") LIKE LOWER(?)`);
          params.push(`%${String(obj.contains)}%`);
        } else if (op === "gte") {
          opClauses.push(`${prefix}"${key}" >= ?`);
          params.push(toStored(model, key, obj.gte));
        } else if (op === "lte") {
          opClauses.push(`${prefix}"${key}" <= ?`);
          params.push(toStored(model, key, obj.lte));
        } else if (op === "gt") {
          opClauses.push(`${prefix}"${key}" > ?`);
          params.push(toStored(model, key, obj.gt));
        } else if (op === "lt") {
          opClauses.push(`${prefix}"${key}" < ?`);
          params.push(toStored(model, key, obj.lt));
        } else if (op === "notIn") {
          const list = (obj.notIn as unknown[]).map((v) => toStored(model, key, v));
          if (list.length === 0) opClauses.push("1=1");
          else {
            opClauses.push(`${prefix}"${key}" NOT IN (${list.map(() => "?").join(",")})`);
            params.push(...list);
          }
        } else if (op === "in") {
          const list = (obj.in as unknown[]).map((v) => toStored(model, key, v));
          if (list.length === 0) opClauses.push("1=0");
          else {
            opClauses.push(`${prefix}"${key}" IN (${list.map(() => "?").join(",")})`);
            params.push(...list);
          }
        } else if (op === "not") {
          if (obj.not === null) {
            opClauses.push(`${prefix}"${key}" IS NOT NULL`);
          } else {
            opClauses.push(`${prefix}"${key}" != ?`);
            params.push(toStored(model, key, obj.not));
          }
        }
      }
      if (opClauses.length > 0) clauses.push(`(${opClauses.join(" AND ")})`);
    } else if (value === null) {
      clauses.push(`${prefix}"${key}" IS NULL`);
    } else {
      clauses.push(`${prefix}"${key}" = ?`);
      params.push(toStored(model, key, value));
    }
  }
  return clauses.join(" AND ");
}

type OrderBySpec = Record<string, string> | Record<string, string>[];

function buildOrderBy(orderBy: OrderBySpec | undefined): string {
  if (!orderBy) return "";
  const items = Array.isArray(orderBy) ? orderBy : [orderBy];
  const parts: string[] = [];
  for (const obj of items) {
    if (!obj || typeof obj !== "object") continue;
    for (const [k, v] of Object.entries(obj)) {
      parts.push(`"${k}" ${String(v).toUpperCase() === "DESC" ? "DESC" : "ASC"}`);
    }
  }
  return parts.length > 0 ? `ORDER BY ${parts.join(", ")}` : "";
}

// ---------- row shaping (select/include) ----------

interface QueryArgs {
  where?: Where;
  orderBy?: OrderBySpec;
  skip?: number;
  take?: number;
  select?: Record<string, unknown>;
  include?: Record<string, unknown>;
}

function applySelect(model: string, row: Record<string, unknown>, select?: Record<string, unknown>): Record<string, unknown> {
  if (!select) return row;
  const def = MODELS[model];
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(select)) {
    if (v && key in row) out[key] = row[key];
  }
  if (def.pk in row) out[def.pk] = row[def.pk];
  for (const rel of Object.values(def.relations)) {
    if (rel.fk in row) out[rel.fk] = row[rel.fk];
  }
  return out;
}

function attachRelations(
  model: string,
  row: Record<string, unknown>,
  select: Record<string, unknown> | undefined,
  include: Record<string, unknown> | undefined
): Record<string, unknown> {
  const def = MODELS[model];
  const wanted: Record<string, unknown> = { ...(include ?? {}) };
  if (select) {
    for (const [key, v] of Object.entries(select)) {
      if (v && typeof v === "object" && def.relations[key]) wanted[key] = v;
    }
  }
  if (include && "_count" in include) {
    const spec = include._count as { select?: Record<string, boolean> };
    const counts: Record<string, number> = {};
    const rels = spec?.select ? Object.keys(spec.select) : Object.keys(def.relations).filter((r) => def.relations[r].many);
    for (const rel of rels) {
      const r = def.relations[rel];
      if (r?.many) {
        counts[rel] = countRows(r.model, { [r.fk]: row[def.pk] } as Where);
      }
    }
    row._count = counts;
  }

  for (const [relName, spec] of Object.entries(wanted)) {
    if (relName === "_count") continue;
    const rel = def.relations[relName];
    if (!rel) continue;
    const args = (spec && typeof spec === "object" ? (spec as QueryArgs) : {}) as QueryArgs;
    if (rel.many) {
      row[relName] = findManyRows(rel.model, {
        ...args,
        where: { ...(args.where ?? {}), [rel.fk]: row[def.pk] },
      });
    } else {
      const fkVal = row[rel.fk];
      const targetDef = MODELS[rel.model];
      row[relName] =
        fkVal == null
          ? null
          : findOneRow(rel.model, {
              where: { [targetDef.pk]: fkVal } as Where,
              select: args.select as Record<string, unknown> | undefined,
              include: args.include as Record<string, unknown> | undefined,
            });
    }
  }
  return row;
}

// ---------- core operations ----------

function findManyRows(model: string, args: QueryArgs = {}): Record<string, unknown>[] {
  const db = getDb();
  const def = MODELS[model];
  const params: unknown[] = [];
  const whereSql = buildWhere(model, args.where, params);
  const orderSql = buildOrderBy(args.orderBy);
  let sql = `SELECT * FROM "${def.table}"`;
  if (whereSql) sql += ` WHERE ${whereSql}`;
  if (orderSql) sql += ` ${orderSql}`;
  if (args.take !== undefined) sql += ` LIMIT ${Number(args.take)}`;
  if (args.skip) sql += ` OFFSET ${Number(args.skip)}`;
  const rows = db.prepare(sql).all(...(params as [])) as Record<string, unknown>[];
  return rows.map((r) => {
    const shaped = fromStored(model, r);
    const selected = applySelect(model, shaped, args.select);
    return attachRelations(model, selected, args.select, args.include);
  });
}

function findOneRow(model: string, args: QueryArgs = {}): Record<string, unknown> | null {
  const rows = findManyRows(model, { ...args, take: 1 });
  return rows[0] ?? null;
}

function countRows(model: string, where?: Where): number {
  const db = getDb();
  const def = MODELS[model];
  const params: unknown[] = [];
  const whereSql = buildWhere(model, where, params);
  let sql = `SELECT COUNT(*) as n FROM "${def.table}"`;
  if (whereSql) sql += ` WHERE ${whereSql}`;
  const row = db.prepare(sql).get(...(params as [])) as { n: number };
  return row.n;
}

function insertRow(model: string, data: Record<string, unknown>): Record<string, unknown> {
  const db = getDb();
  const def = MODELS[model];
  const now = new Date().toISOString();
  const row: Record<string, unknown> = { ...data };
  if (def.pk === "id" && !row.id) row.id = uid();

  const cols = getColumns(def.table);
  if (cols.includes("createdAt") && row.createdAt === undefined) row.createdAt = now;
  if (cols.includes("updatedAt") && row.updatedAt === undefined) row.updatedAt = now;
  if (cols.includes("lastActive") && row.lastActive === undefined) row.lastActive = now;
  if (cols.includes("date") && row.date === undefined) row.date = now;
  if (cols.includes("openedAt") && row.openedAt === undefined) row.openedAt = now;
  if (cols.includes("readAt") && row.readAt === undefined) row.readAt = now;
  if (cols.includes("paidAt") && row.paidAt === undefined) row.paidAt = now;
  if (cols.includes("checkedAt") && row.checkedAt === undefined) row.checkedAt = now;

  const keys = Object.keys(row).filter((k) => !MODELS[model].relations[k] && row[k] !== undefined);
  const stored = keys.map((k) => toStored(model, k, row[k]));
  const sql = `INSERT INTO "${def.table}" (${keys.map((k) => `"${k}"`).join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`;
  db.prepare(sql).run(...(stored as []));

  for (const [relName, rel] of Object.entries(def.relations)) {
    const nested = row[relName] as { create?: Record<string, unknown> | Record<string, unknown>[] } | undefined;
    if (nested && rel.many && nested.create) {
      const list = Array.isArray(nested.create) ? nested.create : [nested.create];
      for (const item of list) {
        insertRow(rel.model, { ...item, [rel.fk]: row[def.pk] });
      }
    }
  }
  return findOneRow(model, { where: { [def.pk]: row[def.pk] } as Where })!;
}

// PRAGMA table_info cache
const columnsCache: Record<string, string[]> = {};
function getColumns(table: string): string[] {
  if (!columnsCache[table]) {
    const db = getDb();
    const info = db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[];
    columnsCache[table] = info.map((c) => c.name);
  }
  return columnsCache[table];
}

function updateRows(model: string, where: Where, data: Record<string, unknown>): number {
  const db = getDb();
  const def = MODELS[model];
  const matched = findManyRows(model, { where });
  const cols = getColumns(def.table);

  for (const existing of matched) {
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [key, raw] of Object.entries(data)) {
      if (def.relations[key]) continue;
      if (raw !== null && typeof raw === "object" && !(raw instanceof Date)) {
        const op = raw as Record<string, number>;
        if ("increment" in op) {
          sets.push(`"${key}" = "${key}" + ?`);
          params.push(op.increment);
          continue;
        }
        if ("decrement" in op) {
          sets.push(`"${key}" = "${key}" - ?`);
          params.push(op.decrement);
          continue;
        }
      }
      sets.push(`"${key}" = ?`);
      params.push(toStored(model, key, raw));
    }
    if (cols.includes("updatedAt")) {
      sets.push(`"updatedAt" = ?`);
      params.push(new Date().toISOString());
    }
    if (sets.length > 0) {
      params.push(existing[def.pk]);
      db.prepare(`UPDATE "${def.table}" SET ${sets.join(", ")} WHERE "${def.pk}" = ?`).run(...(params as []));
    }
    for (const [relName, rel] of Object.entries(def.relations)) {
      const nested = data[relName] as { create?: Record<string, unknown> | Record<string, unknown>[] } | undefined;
      if (nested && rel.many && nested.create) {
        const list = Array.isArray(nested.create) ? nested.create : [nested.create];
        for (const item of list) {
          insertRow(rel.model, { ...item, [rel.fk]: existing[def.pk] });
        }
      }
    }
  }
  return matched.length;
}

// ---------- model delegate factory ----------

type Row = Record<string, any>;

function delegate(model: string) {
  const def = MODELS[model];
  return {
    findUnique: async (args: QueryArgs): Promise<Row | null> => findOneRow(model, args),
    findFirst: async (args: QueryArgs): Promise<Row | null> => findOneRow(model, args),
    findMany: async (args: QueryArgs = {}): Promise<Row[]> => findManyRows(model, args),
    count: async (args: { where?: Where } = {}): Promise<number> => countRows(model, args.where),
    create: async (args: { data: Record<string, unknown>; select?: Record<string, unknown>; include?: Record<string, unknown> }): Promise<Row> => {
      const created = insertRow(model, args.data);
      const selected = applySelect(model, created, args.select);
      return attachRelations(model, selected, args.select, args.include);
    },
    update: async (args: { where: Where; data: Record<string, unknown>; select?: Record<string, unknown>; include?: Record<string, unknown> }): Promise<Row> => {
      updateRows(model, args.where, args.data);
      const row = findOneRow(model, { where: args.where });
      if (!row) throw new Error(`${model} not found`);
      const selected = applySelect(model, row, args.select);
      return attachRelations(model, selected, args.select, args.include);
    },
    updateMany: async (args: { where?: Where; data: Record<string, unknown> }): Promise<{ count: number }> => {
      const count = updateRows(model, args.where ?? {}, args.data);
      return { count };
    },
    upsert: async (args: { where: Where; update: Record<string, unknown>; create: Record<string, unknown>; select?: Record<string, unknown>; include?: Record<string, unknown> }): Promise<Row> => {
      const existing = findOneRow(model, { where: args.where });
      if (existing) {
        if (Object.keys(args.update).length > 0) {
          updateRows(model, { [def.pk]: existing[def.pk] } as Where, args.update);
          const row = findOneRow(model, { where: { [def.pk]: existing[def.pk] } as Where })!;
          const selected = applySelect(model, row, args.select);
          return attachRelations(model, selected, args.select, args.include);
        }
        const selected = applySelect(model, existing, args.select);
        return attachRelations(model, selected, args.select, args.include);
      }
      const created = insertRow(model, args.create);
      const selected = applySelect(model, created, args.select);
      return attachRelations(model, selected, args.select, args.include);
    },
    delete: async (args: { where: Where }): Promise<Row> => {
      const db = getDb();
      const existing = findOneRow(model, { where: args.where });
      if (!existing) throw new Error(`${model} not found`);
      const params: unknown[] = [];
      const whereSql = buildWhere(model, args.where, params);
      db.prepare(`DELETE FROM "${def.table}" WHERE ${whereSql}`).run(...(params as []));
      return existing;
    },
    deleteMany: async (args: { where?: Where } = {}): Promise<{ count: number }> => {
      const db = getDb();
      const params: unknown[] = [];
      const whereSql = buildWhere(model, args.where, params);
      const sql = whereSql ? `DELETE FROM "${def.table}" WHERE ${whereSql}` : `DELETE FROM "${def.table}"`;
      const info = db.prepare(sql).run(...(params as []));
      return { count: Number(info.changes) };
    },
    aggregate: async (args: { where?: Where; _sum?: Record<string, boolean> }): Promise<{ _sum: Record<string, number> }> => {
      const db = getDb();
      const params: unknown[] = [];
      const whereSql = buildWhere(model, args.where, params);
      const sums: Record<string, number> = {};
      if (args._sum) {
        for (const field of Object.keys(args._sum)) {
          let sql = `SELECT COALESCE(SUM("${field}"), 0) as v FROM "${def.table}"`;
          if (whereSql) sql += ` WHERE ${whereSql}`;
          const row = db.prepare(sql).get(...(params as [])) as { v: number };
          sums[field] = row.v;
        }
      }
      return { _sum: sums };
    },
    groupBy: async (args: { by: string[]; where?: Where; _count?: Record<string, boolean>; _sum?: Record<string, boolean> }): Promise<Row[]> => {
      const db = getDb();
      const params: unknown[] = [];
      const whereSql = buildWhere(model, args.where, params);
      const byList = args.by.map((b) => `"${b}"`).join(", ");
      const sumCols = args._sum
        ? Object.keys(args._sum).map((f) => `, COALESCE(SUM("${f}"), 0) as "_sum_${f}"`).join("")
        : "";
      let sql = `SELECT ${byList}, COUNT(*) as _n${sumCols} FROM "${def.table}"`;
      if (whereSql) sql += ` WHERE ${whereSql}`;
      sql += ` GROUP BY ${byList}`;
      const rows = db.prepare(sql).all(...(params as [])) as Record<string, unknown>[];
      return rows.map((r) => {
        const out: Row = {};
        for (const b of args.by) out[b] = r[b];
        if (args._count) {
          const counts: Record<string, number> = {};
          for (const k of Object.keys(args._count)) counts[k] = Number(r._n);
          out._count = counts;
        }
        if (args._sum) {
          const sums: Record<string, number> = {};
          for (const k of Object.keys(args._sum)) sums[k] = Number(r[`_sum_${k}`] ?? 0);
          out._sum = sums;
        }
        return out;
      });
    },
  };
}

let txDepth = 0;

export const prisma = {
  tenant: delegate("tenant"),
  branch: delegate("branch"),
  subscriptionInvoice: delegate("subscriptionInvoice"),
  stockTransfer: delegate("stockTransfer"),
  user: delegate("user"),
  session: delegate("session"),
  passwordResetToken: delegate("passwordResetToken"),
  customer: delegate("customer"),
  repair: delegate("repair"),
  repairPart: delegate("repairPart"),
  repairPhoto: delegate("repairPhoto"),
  repairDiagnosis: delegate("repairDiagnosis"),
  repairQuote: delegate("repairQuote"),
  repairTask: delegate("repairTask"),
  repairQualityCheck: delegate("repairQualityCheck"),
  repairPayment: delegate("repairPayment"),
  repairWarranty: delegate("repairWarranty"),
  repairStatusHistory: delegate("repairStatusHistory"),
  product: delegate("product"),
  stockMovement: delegate("stockMovement"),
  serializedItem: delegate("serializedItem"),
  sale: delegate("sale"),
  saleItem: delegate("saleItem"),
  supplier: delegate("supplier"),
  purchaseOrder: delegate("purchaseOrder"),
  purchaseItem: delegate("purchaseItem"),
  expense: delegate("expense"),
  cashShift: delegate("cashShift"),
  notification: delegate("notification"),
  notificationRead: delegate("notificationRead"),
  auditLog: delegate("auditLog"),
  tradeIn: delegate("tradeIn"),
  repairService: delegate("repairService"),
  supplierPayment: delegate("supplierPayment"),
  setting: delegate("setting"),
  tenantModule: delegate("tenantModule"),
  customFieldDefinition: delegate("customFieldDefinition"),
  customRole: delegate("customRole"),
  warehouse: delegate("warehouse"),
  productVariant: delegate("productVariant"),
  productBatch: delegate("productBatch"),
  saleInstallment: delegate("saleInstallment"),
  saleReturn: delegate("saleReturn"),
  cashRegister: delegate("cashRegister"),
  cashTransaction: delegate("cashTransaction"),
  aiQueryLog: delegate("aiQueryLog"),
  supplierReturn: delegate("supplierReturn"),
  salesQuote: delegate("salesQuote"),
  customerInteraction: delegate("customerInteraction"),
  saasPlanConfig: delegate("saasPlanConfig"),

  async $transaction<T>(fn: (tx: typeof prisma) => Promise<T>): Promise<T> {
    const db = getDb();
    const savepoint = `sp_${++txDepth}`;
    const isTop = txDepth === 1;
    db.exec(isTop ? "BEGIN IMMEDIATE" : `SAVEPOINT ${savepoint}`);
    try {
      const result = await fn(prisma);
      db.exec(isTop ? "COMMIT" : `RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (err) {
      try {
        db.exec(isTop ? "ROLLBACK" : `ROLLBACK TO SAVEPOINT ${savepoint}`);
        if (!isTop) db.exec(`RELEASE SAVEPOINT ${savepoint}`);
      } catch {
        /* ignore rollback failure */
      }
      throw err;
    } finally {
      txDepth -= 1;
    }
  },

  ping(): boolean {
    const db = getDb();
    const row = db.prepare("SELECT 1 AS ok").get() as { ok: number };
    return row.ok === 1;
  },

  getDbPath(): string {
    return resolveDbPath();
  },

  $disconnect: async () => {},
};

export default prisma;
