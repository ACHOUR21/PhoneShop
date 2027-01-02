// ============================================================
// Smart ERP Multi-Business Platform — Permission-Aware AI Analyst
// Zero-hallucination engine: every number is computed strictly from
// the authenticated tenant's real DB data and gated by user RBAC.
// ============================================================

import { prisma } from "@/lib/prisma";
import { hasPermission, type Permission } from "@/lib/rbac";
import { calculateRepairPricing } from "@/lib/repair-pricing";

export type AiIntent =
  | "top_profitable_products"
  | "reorder_suggestions"
  | "demand_forecast"
  | "dead_stock"
  | "customer_debts"
  | "financial_summary"
  | "anomalies"
  | "expiring_batches"
  | "overdue_installments"
  | "open_quotes"
  | "executive_overview";

export interface AiAnalysisResult {
  intent: AiIntent;
  denied?: boolean;
  requiredPermission?: Permission;
  answer: string;
  metrics: { label: string; value: string }[];
  columns?: string[];
  rows?: (string | number)[][];
}

export function detectAiIntent(prompt: string): AiIntent {
  const q = prompt.toLowerCase();
  if (/(توقّ?ع.*طلب|تنبؤ|forecast|prévision|demand|معدل.*البيع|نفاد.*المتوقع|30.*60|60.*90)/.test(q)) {
    return "demand_forecast";
  }
  if (/(عروض.*سعر|عروض.*الأسعار|عرض.*سعر|فاتورة.*شكلية|devis|proforma|open.*quote|sales.*quote)/.test(q)) {
    return "open_quotes";
  }
  if (/(أقساط|قسط|échéance|installment)/.test(q)) {
    return "overdue_installments";
  }
  if (/(دفعات|دفعة|انتهاء.*صلاحية|صلاحية.*مخزون|lots?.*expir|batch.*expir)/.test(q)) {
    return "expiring_batches";
  }
  if (/(ربح|profit|rentab|marge|أكثر.*ربح|top.*product|أفضل.*منتج)/.test(q)) {
    if (/(وضع|ملخص|مصاريف|summary|expense|bilan|résumé|financ)/.test(q)) return "financial_summary";
    return "top_profitable_products";
  }
  if (/(إعادة.*شراء|إعادة.*طلب|نقص|نفاد|reorder|réappro|restock|low.*stock|مخزون.*منخفض)/.test(q)) {
    return "reorder_suggestions";
  }
  if (/(راكد|dead.*stock|dormant|لم.*يبع|slow.*mov)/.test(q)) {
    return "dead_stock";
  }
  if (/(دين|ديون|مستحق|عملاء|debt|créance|receivable|credit)/.test(q)) {
    return "customer_debts";
  }
  if (/(مالي|مصاريف|تدفق|خزينة|سيولة|financ|cashflow|trésorerie|expense|bilan)/.test(q)) {
    return "financial_summary";
  }
  if (/(شذوذ|غير.*طبيعي|تأخير|متأخر|صلاحية|anomal|expir|overdue|alert)/.test(q)) {
    return "anomalies";
  }
  return "executive_overview";
}

function fmt(n: number): string {
  return `${Math.round(n).toLocaleString("en-US")} DZD`;
}

export async function runErpAiQuery(opts: {
  tenantId: string;
  role: string;
  customPermissions?: string[] | null;
  prompt: string;
}): Promise<AiAnalysisResult> {
  const { tenantId, role, customPermissions, prompt } = opts;
  const intent = detectAiIntent(prompt);
  const can = (p: Permission) => hasPermission(role, p, customPermissions);

  const now = new Date();
  const since30d = new Date(now.getTime() - 30 * 86_400_000);
  const since60d = new Date(now.getTime() - 60 * 86_400_000);
  const since90d = new Date(now.getTime() - 90 * 86_400_000);

  if (intent === "demand_forecast") {
    if (!can("inventory.view")) {
      return {
        intent,
        denied: true,
        requiredPermission: "inventory.view",
        answer: "لا تملك صلاحية الاطلاع على المخزون لتوقع الطلب (`inventory.view`).",
        metrics: [],
      };
    }
    const [products, sales90] = await Promise.all([
      prisma.product.findMany({ where: { tenantId } }),
      prisma.sale.findMany({
        where: { tenantId, status: { in: ["COMPLETED", "PENDING"] }, createdAt: { gte: since90d } },
        include: { items: true },
      }),
    ]);

    const sold30 = new Map<string, number>();
    const sold90 = new Map<string, number>();
    for (const s of sales90) {
      const isRecent30 = new Date(s.createdAt).getTime() >= since30d.getTime();
      for (const it of (s.items ?? []) as { productId?: string | null; quantity: number }[]) {
        if (!it.productId) continue;
        const qty = Number(it.quantity ?? 0);
        sold90.set(it.productId, (sold90.get(it.productId) ?? 0) + qty);
        if (isRecent30) {
          sold30.set(it.productId, (sold30.get(it.productId) ?? 0) + qty);
        }
      }
    }

    const forecasts = products
      .map((p) => {
        const q30 = sold30.get(p.id) ?? 0;
        const q90 = sold90.get(p.id) ?? 0;
        const daily30 = q30 / 30;
        const daily90 = q90 / 90;
        const weightedDaily = 0.65 * daily30 + 0.35 * daily90;
        const proj30 = Math.ceil(weightedDaily * 30);
        const proj60 = Math.ceil(weightedDaily * 60);
        const proj90 = Math.ceil(weightedDaily * 90);
        const currentQty = Number(p.quantity ?? 0);
        const dos = weightedDaily > 0 ? Math.floor(currentQty / weightedDaily) : 999;
        const recommendedReorder = Math.max(0, Math.ceil(proj30 * 1.15) - currentQty);
        return {
          name: p.name,
          currentQty,
          proj30,
          proj60,
          proj90,
          dos,
          recommendedReorder,
          estCost: recommendedReorder * Number(p.costPrice ?? 0),
        };
      })
      .filter((f) => f.proj30 > 0 || f.currentQty <= 2)
      .sort((a, b) => a.dos - b.dos || b.proj30 - a.proj30)
      .slice(0, 12);

    const urgentCount = forecasts.filter((f) => f.dos <= 14 && f.proj30 > 0).length;
    const totalProj30 = forecasts.reduce((s, f) => s + f.proj30, 0);
    const totalBudget = forecasts.reduce((s, f) => s + f.estCost, 0);

    return {
      intent,
      answer:
        forecasts.length > 0
          ? `توقّع الطلب (مرجّح 65% لآخر 30 يومًا و35% لآخر 90 يومًا): إجمالي الطلب المتوقع خلال 30 يومًا هو ${totalProj30} وحدة، مع ${urgentCount} منتج(ات) معرضة للنفاد خلال 14 يومًا بميزانية تموين مقترحة ${fmt(totalBudget)}.`
          : "لا توجد بيانات مبيعات كافية خلال آخر 90 يومًا لتوليد توقعات الطلب.",
      metrics: [
        { label: "الطلب المتوقع (30 يوم)", value: `${totalProj30} وحدة` },
        { label: "منتجات مهددة بالنفاد (≤14 يوم)", value: String(urgentCount) },
        { label: "ميزانية التموين المقترحة", value: fmt(totalBudget) },
      ],
      columns: ["المنتج", "المتوفر", "توقع 30 يوم", "توقع 60 يوم", "توقع 90 يوم", "أيام التغطية", "كمية الطلب المقترحة"],
      rows: forecasts.map((f) => [
        f.name,
        f.currentQty,
        f.proj30,
        f.proj60,
        f.proj90,
        f.dos >= 999 ? "∞" : `${f.dos} يوم`,
        f.recommendedReorder,
      ]),
    };
  }

  if (intent === "top_profitable_products") {
    if (!can("profits.view")) {
      return {
        intent,
        denied: true,
        requiredPermission: "profits.view",
        answer: "عذرًا، لا تملك صلاحية عرض الأرباح (`profits.view`). يرجى التواصل مع مدير المؤسسة.",
        metrics: [],
      };
    }
    const sales = await prisma.sale.findMany({
      where: { tenantId, status: { in: ["COMPLETED", "PENDING"] }, createdAt: { gte: since30d } },
      include: { items: { include: { product: { select: { sku: true, name: true, costPrice: true } } } } },
    });

    const map = new Map<string, { name: string; qty: number; revenue: number; profit: number }>();
    for (const s of sales) {
      for (const it of (s.items ?? []) as { name: string; quantity: number; unitPrice: number; product?: { name: string; costPrice: number } | null }[]) {
        const key = it.product?.name ?? it.name;
        const cost = Number(it.product?.costPrice ?? 0);
        const rev = Number(it.quantity) * Number(it.unitPrice);
        const prof = Number(it.quantity) * (Number(it.unitPrice) - cost);
        const cur = map.get(key) ?? { name: key, qty: 0, revenue: 0, profit: 0 };
        cur.qty += Number(it.quantity);
        cur.revenue += rev;
        cur.profit += prof;
        map.set(key, cur);
      }
    }

    const top = Array.from(map.values())
      .sort((a, b) => b.profit - a.profit)
      .slice(0, 8);
    const totalProfit = top.reduce((s, r) => s + r.profit, 0);

    return {
      intent,
      answer:
        top.length > 0
          ? `أكثر المنتجات ربحًا خلال آخر 30 يومًا هو "${top[0].name}" بصافي هامش ${fmt(top[0].profit)} (${top[0].qty} وحدة).`
          : "لا توجد مبيعات مسجلة خلال آخر 30 يومًا لحساب ربحية المنتجات.",
      metrics: [
        { label: "أفضل منتج ربحية", value: top[0]?.name ?? "—" },
        { label: "إجمالي ربح أعلى 8 منتجات", value: fmt(totalProfit) },
      ],
      columns: ["المنتج", "الكمية المباعة", "الإيراد", "هامش الربح"],
      rows: top.map((r) => [r.name, r.qty, fmt(r.revenue), fmt(r.profit)]),
    };
  }

  if (intent === "reorder_suggestions") {
    if (!can("inventory.view")) {
      return {
        intent,
        denied: true,
        requiredPermission: "inventory.view",
        answer: "لا تملك صلاحية الاطلاع على المخزون (`inventory.view`).",
        metrics: [],
      };
    }
    const [products, sales] = await Promise.all([
      prisma.product.findMany({ where: { tenantId } }),
      prisma.sale.findMany({
        where: { tenantId, status: { in: ["COMPLETED", "PENDING"] }, createdAt: { gte: since30d } },
        include: { items: true },
      }),
    ]);

    const velocity = new Map<string, number>();
    for (const s of sales) {
      for (const it of (s.items ?? []) as { productId?: string | null; quantity: number }[]) {
        if (!it.productId) continue;
        velocity.set(it.productId, (velocity.get(it.productId) ?? 0) + Number(it.quantity));
      }
    }

    const suggestions = products
      .map((p) => {
        const sold30d = velocity.get(p.id) ?? 0;
        const target = Math.max(Number(p.minQuantity) * 2, Math.ceil(sold30d * 1.2));
        const recommendedQty = Math.max(0, target - Number(p.quantity));
        return {
          sku: p.sku,
          name: p.name,
          qty: Number(p.quantity),
          minQty: Number(p.minQuantity),
          sold30d,
          recommendedQty,
          estCost: recommendedQty * Number(p.costPrice),
        };
      })
      .filter((x) => x.qty <= x.minQty || x.recommendedQty > 0)
      .sort((a, b) => b.recommendedQty - a.recommendedQty)
      .slice(0, 10);

    const estBudget = suggestions.reduce((s, x) => s + x.estCost, 0);

    return {
      intent,
      answer:
        suggestions.length > 0
          ? `تم تحديد ${suggestions.length} منتجًا يُوصى بإعادة شرائها بناءً على الحد الأدنى ومعدل البيع لآخر 30 يومًا، بميزانية تقديرية ${fmt(estBudget)}.`
          : "مستويات المخزون ممتازة — لا توجد منتجات تحتاج إعادة شراء فورية حاليًا.",
      metrics: [
        { label: "منتجات بحاجة للطلب", value: String(suggestions.length) },
        { label: "الميزانية التقديرية", value: fmt(estBudget) },
      ],
      columns: ["المنتج", "المتوفر", "مبيعات 30 يوم", "الكمية المقترحة", "التكلفة التقديرية"],
      rows: suggestions.map((s) => [s.name, s.qty, s.sold30d, s.recommendedQty, fmt(s.estCost)]),
    };
  }

  if (intent === "dead_stock") {
    if (!can("inventory.view")) {
      return {
        intent,
        denied: true,
        requiredPermission: "inventory.view",
        answer: "لا تملك صلاحية الاطلاع على المخزون (`inventory.view`).",
        metrics: [],
      };
    }
    const [products, sales60] = await Promise.all([
      prisma.product.findMany({ where: { tenantId } }),
      prisma.sale.findMany({
        where: { tenantId, status: { in: ["COMPLETED", "PENDING"] }, createdAt: { gte: since60d } },
        include: { items: true },
      }),
    ]);

    const soldIds = new Set<string>();
    for (const s of sales60) {
      for (const it of (s.items ?? []) as { productId?: string | null }[]) {
        if (it.productId) soldIds.add(it.productId);
      }
    }

    const dead = products
      .filter((p) => Number(p.quantity) > 0 && !soldIds.has(p.id))
      .map((p) => ({
        sku: p.sku,
        name: p.name,
        qty: Number(p.quantity),
        capital: Number(p.quantity) * Number(p.costPrice),
      }))
      .sort((a, b) => b.capital - a.capital)
      .slice(0, 10);

    const tiedCapital = dead.reduce((s, d) => s + d.capital, 0);

    return {
      intent,
      answer:
        dead.length > 0
          ? `تم اكتشاف ${dead.length} منتجًا راكدًا (لم تُسجّل لها مبيعات خلال 60 يومًا) برأس مال مجمّد قدره ${fmt(tiedCapital)}. يُقترح عمل تخفيض ترويجي عليها.`
          : "لا توجد منتجات راكدة — كل منتجاتك المتوفرة تتحرك بنشاط.",
      metrics: [
        { label: "المنتجات الراكدة (60 يوم)", value: String(dead.length) },
        { label: "رأس المال المجمّد", value: fmt(tiedCapital) },
      ],
      columns: ["الرمز", "المنتج", "الكمية", "القيمة المجمّدة"],
      rows: dead.map((d) => [d.sku, d.name, d.qty, fmt(d.capital)]),
    };
  }

  if (intent === "customer_debts") {
    if (!can("debts.view")) {
      return {
        intent,
        denied: true,
        requiredPermission: "debts.view",
        answer: "عذرًا، لا تملك صلاحية عرض الديون (`debts.view`).",
        metrics: [],
      };
    }
    const [customers, sales, repairs] = await Promise.all([
      prisma.customer.findMany({ where: { tenantId }, select: { id: true, name: true, phone: true } }),
      prisma.sale.findMany({ where: { tenantId, status: "PENDING" } }),
      prisma.repair.findMany({ where: { tenantId, status: { not: "CANCELLED" } }, include: { parts: true, payments: true } }),
    ]);

    const cMap = new Map<string, { id: string; name?: string | null; phone?: string | null }>(
      (customers as Array<{ id: string; name?: string | null; phone?: string | null }>).map((c) => [c.id, c]),
    );
    const debtMap = new Map<string, { name: string; phone: string; due: number }>();

    for (const s of sales) {
      const due = Math.max(0, Number(s.total) - Number(s.amountPaid ?? s.total));
      if (due > 0 && s.customerId) {
        const c = cMap.get(s.customerId);
        const cur = debtMap.get(s.customerId) ?? { name: c?.name ?? "زبون", phone: c?.phone ?? "", due: 0 };
        cur.due += due;
        debtMap.set(s.customerId, cur);
      }
    }
    for (const r of repairs) {
      const due = calculateRepairPricing(r, r.parts ?? [], r.payments ?? []).remainingBalance;
      if (due > 0 && r.customerId) {
        const c = cMap.get(r.customerId);
        const cur = debtMap.get(r.customerId) ?? { name: c?.name ?? "زبون", phone: c?.phone ?? "", due: 0 };
        cur.due += due;
        debtMap.set(r.customerId, cur);
      }
    }

    const debtors = Array.from(debtMap.values()).sort((a, b) => b.due - a.due);
    const totalDue = debtors.reduce((s, d) => s + d.due, 0);

    return {
      intent,
      answer: `إجمالي الديون المستحقة عند العملاء يبلغ ${fmt(totalDue)} موزعة على ${debtors.length} عميلًا.`,
      metrics: [
        { label: "إجمالي المستحقات", value: fmt(totalDue) },
        { label: "عدد العملاء المدينين", value: String(debtors.length) },
      ],
      columns: ["العميل", "الهاتف", "المبلغ المستحق"],
      rows: debtors.slice(0, 10).map((d) => [d.name, d.phone, fmt(d.due)]),
    };
  }

  if (intent === "financial_summary") {
    if (!can("profits.view")) {
      return {
        intent,
        denied: true,
        requiredPermission: "profits.view",
        answer: "عذرًا، ملخص الأرباح والخسائر يتطلب صلاحية `profits.view`.",
        metrics: [],
      };
    }
    const [sales, repairs, expenses, registers] = await Promise.all([
      prisma.sale.findMany({
        where: { tenantId, status: { in: ["COMPLETED", "PENDING"] }, createdAt: { gte: since30d } },
        include: { items: { include: { product: { select: { costPrice: true } } } } },
      }),
      prisma.repair.findMany({
        where: { tenantId, status: { not: "CANCELLED" }, createdAt: { gte: since30d } },
        include: { parts: true },
      }),
      prisma.expense.findMany({ where: { tenantId, date: { gte: since30d } } }),
      prisma.cashRegister.findMany({ where: { tenantId, active: true } }),
    ]);

    const salesRev = sales.reduce((s, x) => s + (Number(x.total) || 0), 0);
    const posCogs = sales.reduce(
      (s, x) =>
        s +
        ((x.items ?? []) as { quantity: number; product?: { costPrice?: number } | null }[]).reduce(
          (a, it) => a + Number(it.quantity) * Number(it.product?.costPrice ?? 0),
          0,
        ),
      0,
    );
    const repairRev = repairs.reduce((s, r) => s + Math.max(Number(r.paidAmount ?? 0), Number(r.deposit ?? 0)), 0);
    const totalExp = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const netProfit = salesRev + repairRev - posCogs - totalExp;
    const liquidity = registers.reduce((s, r) => s + (Number(r.currentBalance) || 0), 0);

    return {
      intent,
      answer: `ملخص آخر 30 يومًا: المبيعات والإصلاحات ${fmt(salesRev + repairRev)}، تكلفة البضائع ${fmt(posCogs)}، المصاريف ${fmt(totalExp)}، وصافي الربح المحاسبي ${fmt(netProfit)}.`,
      metrics: [
        { label: "المبيعات + الإصلاحات", value: fmt(salesRev + repairRev) },
        { label: "تكلفة البضائع (COGS)", value: fmt(posCogs) },
        { label: "المصاريف", value: fmt(totalExp) },
        { label: "صافي الربح المحاسبي", value: fmt(netProfit) },
        { label: "السيولة بالخزائن", value: fmt(liquidity) },
      ],
    };
  }

  if (intent === "anomalies") {
    const soon = new Date(now.getTime() + 30 * 86_400_000);
    const [expiringBatches, overdueRepairs, refundedSales] = await Promise.all([
      can("inventory.view")
        ? prisma.productBatch.findMany({
            where: { tenantId, expiryDate: { lte: soon } },
            include: { product: { select: { name: true } } },
            take: 10,
          })
        : Promise.resolve([]),
      can("repairs.view")
        ? prisma.repair.findMany({
            where: {
              tenantId,
              status: { notIn: ["DELIVERED", "CANCELLED", "UNREPAIRABLE"] },
              dueDate: { lt: now },
            },
            take: 10,
          })
        : Promise.resolve([]),
      can("sales.view")
        ? prisma.sale.findMany({
            where: { tenantId, status: { in: ["REFUNDED", "CANCELLED"] }, createdAt: { gte: since30d } },
            take: 10,
          })
        : Promise.resolve([]),
    ]);

    const rows: (string | number)[][] = [
      ...expiringBatches.map((b) => [
        "صلاحية دفعة",
        b.product?.name ?? b.batchNumber,
        b.expiryDate ? new Date(b.expiryDate).toISOString().slice(0, 10) : "—",
      ]),
      ...overdueRepairs.map((r) => [
        "إصلاح متأخر",
        `${r.ticketNumber} (${r.brand} ${r.model})`,
        r.dueDate ? new Date(r.dueDate).toISOString().slice(0, 10) : "—",
      ]),
      ...refundedSales.map((s) => ["فاتورة مرتجعة/ملغاة", s.invoiceNumber, fmt(s.total)]),
    ];

    return {
      intent,
      answer:
        rows.length > 0
          ? `تم رصد ${rows.length} مؤشرًا غير طبيعي يحتاج متابعة (دفعات قرب الانتهاء، إصلاحات متأخرة، أو مرتجعات).`
          : "لم يتم رصد أي شذوذ أو تأخير غير طبيعي حاليًا.",
      metrics: [
        { label: "دفعات قرب الانتهاء", value: String(expiringBatches.length) },
        { label: "إصلاحات متأخرة", value: String(overdueRepairs.length) },
        { label: "مرتجعات/إلغاءات (30d)", value: String(refundedSales.length) },
      ],
      columns: ["النوع", "العنصر", "التفاصيل"],
      rows,
    };
  }

  if (intent === "expiring_batches") {
    if (!can("inventory.view")) {
      return {
        intent,
        denied: true,
        requiredPermission: "inventory.view",
        answer: "عذرًا، لا تملك صلاحية الاطلاع على المخزون (`inventory.view`).",
        metrics: [],
      };
    }
    const soon = new Date(now.getTime() + 30 * 86_400_000);
    const batches = await prisma.productBatch.findMany({
      where: { tenantId, quantity: { gt: 0 }, expiryDate: { lte: soon } },
      include: { product: { select: { name: true, sku: true } } },
      orderBy: { expiryDate: "asc" },
      take: 25,
    });
    let expiredCount = 0;
    let atRiskValue = 0;
    const rows = batches.map((b) => {
      const expDate = b.expiryDate ? new Date(b.expiryDate) : null;
      const isExpired = expDate ? expDate.getTime() < now.getTime() : false;
      if (isExpired) expiredCount += 1;
      const val = (Number(b.quantity) || 0) * (Number(b.unitCost) || 0);
      atRiskValue += val;
      return [
        b.product?.name ?? b.batchNumber,
        b.batchNumber,
        expDate ? expDate.toISOString().slice(0, 10) : "—",
        isExpired ? "منتهية الصلاحية" : "قريبة الانتهاء",
        b.quantity,
        fmt(val),
      ];
    });
    return {
      intent,
      answer:
        batches.length > 0
          ? `يوجد ${batches.length} دفعة معرضة للخطر خلال 30 يومًا (منها ${expiredCount} منتهية الصلاحية) بقيمة مالية إجمالية ${fmt(atRiskValue)}.`
          : "ممتاز — لا توجد دفعات منتهية أو قريبة من انتهاء الصلاحية خلال 30 يومًا.",
      metrics: [
        { label: "الدفعات المعرضة للخطر", value: String(batches.length) },
        { label: "دفعات منتهية", value: String(expiredCount) },
        { label: "القيمة المعرضة للخطر", value: fmt(atRiskValue) },
      ],
      columns: ["المنتج", "رقم الدفعة", "تاريخ الصلاحية", "الحالة", "الكمية", "القيمة"],
      rows,
    };
  }

  if (intent === "overdue_installments") {
    if (!can("debts.view")) {
      return {
        intent,
        denied: true,
        requiredPermission: "debts.view",
        answer: "عذرًا، متابعة الأقساط المتأخرة تتطلب صلاحية `debts.view`.",
        metrics: [],
      };
    }
    const openInstallments = await prisma.saleInstallment.findMany({
      where: { tenantId, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] } },
      include: { sale: { select: { invoiceNumber: true, customer: { select: { name: true, phone: true } } } } },
      orderBy: { dueDate: "asc" },
      take: 30,
    });
    let overdueCount = 0;
    let overdueTotal = 0;
    let totalRemaining = 0;
    const rows = openInstallments.map((inst) => {
      const rem = Math.max(0, Number(inst.amount) - Number(inst.paidAmount));
      const isLate = inst.status === "OVERDUE" || new Date(inst.dueDate).getTime() < now.getTime();
      totalRemaining += rem;
      if (isLate) {
        overdueCount += 1;
        overdueTotal += rem;
      }
      return [
        inst.sale?.invoiceNumber ?? inst.saleId,
        inst.sale?.customer?.name ?? "عميل",
        `#${inst.installmentNo}`,
        new Date(inst.dueDate).toISOString().slice(0, 10),
        isLate ? "متأخر" : "قادم",
        fmt(rem),
      ];
    });
    return {
      intent,
      answer:
        openInstallments.length > 0
          ? `لديك ${overdueCount} قسطًا متأخرًا بقيمة ${fmt(overdueTotal)}، وإجمالي الأقساط غير المحصّلة ${fmt(totalRemaining)}.`
          : "لا توجد أقساط متأخرة أو مستحقة حاليًا.",
      metrics: [
        { label: "أقساط متأخرة", value: String(overdueCount) },
        { label: "قيمة المتأخرات", value: fmt(overdueTotal) },
        { label: "إجمالي الأقساط المفتوحة", value: fmt(totalRemaining) },
      ],
      columns: ["الفاتورة", "العميل", "القسط", "الاستحقاق", "الحالة", "المتبقي"],
      rows,
    };
  }

  if (intent === "open_quotes") {
    if (!can("sales.view")) {
      return {
        intent,
        denied: true,
        requiredPermission: "sales.view",
        answer: "عذرًا، عرض عروض الأسعار يتطلب صلاحية `sales.view`.",
        metrics: [],
      };
    }
    const quotes = await prisma.salesQuote.findMany({
      where: { tenantId, status: { in: ["DRAFT", "SENT", "ACCEPTED"] } },
      include: { customer: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 25,
    });
    const pipelineValue = quotes.reduce((s, q) => s + (Number(q.total) || 0), 0);
    return {
      intent,
      answer:
        quotes.length > 0
          ? `يوجد ${quotes.length} عرض سعر تجاري مفتوح بقيمة إجمالية محتملة قدرها ${fmt(pipelineValue)}.`
          : "لا توجد عروض أسعار مفتوحة حاليًا.",
      metrics: [
        { label: "عروض الأسعار المفتوحة", value: String(quotes.length) },
        { label: "القيمة الإجمالية المحتملة", value: fmt(pipelineValue) },
      ],
      columns: ["رقم العرض", "العميل", "النوع", "الحالة", "الإجمالي"],
      rows: quotes.map((q) => [
        q.quoteNumber,
        q.customer?.name ?? "عميل عابر",
        q.saleType,
        q.status,
        fmt(q.total),
      ]),
    };
  }

  // Executive overview respecting user's exact permissions
  const [prodCount, custCount, salesCount] = await Promise.all([
    can("inventory.view") ? prisma.product.count({ where: { tenantId } }) : Promise.resolve(0),
    can("customers.view") ? prisma.customer.count({ where: { tenantId } }) : Promise.resolve(0),
    can("sales.view") ? prisma.sale.count({ where: { tenantId, createdAt: { gte: since30d } } }) : Promise.resolve(0),
  ]);

  return {
    intent: "executive_overview",
    answer: `مرحباً بك في المساعد التجاري الذكي. لديك حاليًا ${prodCount} منتجًا و${custCount} عميلًا و${salesCount} فاتورة بيع خلال آخر 30 يومًا. جرّب سؤالي عن أكثر المنتجات ربحًا، المنتجات الراكدة، توصيات إعادة الشراء، أو الديون المستحقة.`,
    metrics: [
      { label: "المنتجات", value: String(prodCount) },
      { label: "العملاء", value: String(custCount) },
      { label: "فواتير 30 يوم", value: String(salesCount) },
    ],
  };
}
