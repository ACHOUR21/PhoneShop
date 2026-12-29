// ============================================================
// Smart ERP Multi-Business Platform — Business Verticals & Modules Catalog
// Pure browser-safe registry (zero DB/Node imports) shared by UI & APIs.
// ============================================================

import { normalizePlanCode, type CanonicalPlanTier } from "@/lib/saas-plans";

export const BUSINESS_TYPE_CODES = [
  "phone_electronics",
  "phone_repair",
  "grocery",
  "apparel",
  "restaurant_cafe",
  "spare_parts",
  "hardware_building",
  "wholesale_retail",
  "custom",
] as const;

export type BusinessTypeCode = (typeof BUSINESS_TYPE_CODES)[number];

export const ERP_MODULE_KEYS = [
  "dashboard",
  "pos",
  "repairs",
  "inventory",
  "transfers",
  "trade_ins",
  "purchasing",
  "suppliers",
  "customers",
  "expenses",
  "treasury",
  "reports",
  "ai_assistant",
  "storefront",
] as const;

export type ErpModuleKey = (typeof ERP_MODULE_KEYS)[number];

export type PosMode =
  | "standard"
  | "barcode_fast"
  | "variants_grid"
  | "restaurant_tables"
  | "wholesale_toggle";

export interface ErpModuleDefinition {
  key: ErpModuleKey;
  minPlan: CanonicalPlanTier; // FREE | SILVER | GOLD
  alwaysEnabled?: boolean;
  route: string;
  label: { ar: string; fr: string; en: string };
  description: { ar: string; fr: string; en: string };
}

export const ERP_MODULES: Record<ErpModuleKey, ErpModuleDefinition> = {
  dashboard: {
    key: "dashboard",
    minPlan: "FREE",
    alwaysEnabled: true,
    route: "/dashboard",
    label: { ar: "لوحة التحكم", fr: "Tableau de bord", en: "Dashboard" },
    description: {
      ar: "مؤشرات الأداء والمبيعات والتنبيهات الفورية",
      fr: "KPIs, ventes et alertes en temps réel",
      en: "Real-time KPIs, sales & alerts",
    },
  },
  pos: {
    key: "pos",
    minPlan: "FREE",
    route: "/sales",
    label: { ar: "المبيعات ونقطة البيع", fr: "Ventes & POS", en: "POS & Sales" },
    description: {
      ar: "فواتير البيع النقدي والآجل والتقسيط والمرتجعات",
      fr: "Facturation, crédit, paiement échelonné et retours",
      en: "Invoicing, cash/credit/installments & returns",
    },
  },
  repairs: {
    key: "repairs",
    minPlan: "FREE",
    route: "/repairs",
    label: { ar: "إدارة التصليحات والصيانة", fr: "Réparations & SAV", en: "Repair Management" },
    description: {
      ar: "دورة صيانة الأجهزة والتشخيص وعروض الأسعار والضمان",
      fr: "Cycle complet de réparation, devis, QC et garantie",
      en: "14-state repair lifecycle, quotes, QC & warranty",
    },
  },
  inventory: {
    key: "inventory",
    minPlan: "FREE",
    route: "/inventory",
    label: { ar: "المنتجات والمخزون", fr: "Produits & Stock", en: "Products & Inventory" },
    description: {
      ar: "المنتجات، المقاسات والألوان، الدفعات والصلاحية، IMEI والجرد",
      fr: "Articles, variantes, lots/péremption, IMEI et inventaire",
      en: "Catalog, variants, batches/expiry, IMEI & stocktake",
    },
  },
  transfers: {
    key: "transfers",
    minPlan: "GOLD",
    route: "/transfers",
    label: { ar: "التحويل بين المخازن والفروع", fr: "Transferts inter-agences", en: "Stock Transfers" },
    description: {
      ar: "نقل البضائع ووصلات التحويل بين المخازن والفروع",
      fr: "Transferts de stock et bons de transfert",
      en: "Inter-branch & inter-warehouse stock transfers",
    },
  },
  trade_ins: {
    key: "trade_ins",
    minPlan: "SILVER",
    route: "/trade-ins",
    label: { ar: "شراء واستبدال الأجهزة المستعملة", fr: "Reprises & Occasion", en: "Trade-Ins & Buyback" },
    description: {
      ar: "شراء الأجهزة المستعملة وتوثيق الهوية والـ IMEI",
      fr: "Reprise d'appareils d'occasion avec suivi IMEI",
      en: "Used device buyback agreements & IMEI provenance",
    },
  },
  purchasing: {
    key: "purchasing",
    minPlan: "SILVER",
    route: "/purchase-orders",
    label: { ar: "المشتريات وأوامر الشراء", fr: "Achats & Commandes", en: "Purchasing & POs" },
    description: {
      ar: "أوامر الشراء، استلام البضائع الجزئي، وتحديث متوسط التكلفة",
      fr: "Bons de commande, réception partielle et coût moyen",
      en: "Purchase orders, partial receipt & weighted cost",
    },
  },
  suppliers: {
    key: "suppliers",
    minPlan: "SILVER",
    route: "/suppliers",
    label: { ar: "الموردون وحساباتهم", fr: "Fournisseurs", en: "Suppliers" },
    description: {
      ar: "ملفات الموردين، الديون المستحقة، والدفعات",
      fr: "Comptes fournisseurs, soldes et règlements",
      en: "Supplier directory, balances & payments",
    },
  },
  customers: {
    key: "customers",
    minPlan: "FREE",
    route: "/customers",
    label: { ar: "العملاء وملفات CRM", fr: "Clients & CRM", en: "Customers & CRM" },
    description: {
      ar: "ملف 360 للعميل، سجل المشتريات والتصليحات والديون",
      fr: "Fiche client 360°, historique et créances",
      en: "Customer 360° profile, history & receivables",
    },
  },
  expenses: {
    key: "expenses",
    minPlan: "FREE",
    route: "/expenses",
    label: { ar: "المصاريف التشغيلية", fr: "Dépenses", en: "Expenses" },
    description: {
      ar: "تصنيف المصاريف ومتابعة التكاليف الشهرية",
      fr: "Suivi et catégorisation des dépenses",
      en: "Expense tracking & category breakdown",
    },
  },
  treasury: {
    key: "treasury",
    minPlan: "SILVER",
    route: "/treasury",
    label: { ar: "الخزينة والصناديق", fr: "Trésorerie & Caisses", en: "Treasury & Cash" },
    description: {
      ar: "الصناديق والخزائن، سندات القبض والدفع، والتدفق النقدي",
      fr: "Caisses, coffres, mouvements et flux de trésorerie",
      en: "Multi-register safes, cash ledger & cashflow",
    },
  },
  reports: {
    key: "reports",
    minPlan: "FREE",
    route: "/reports",
    label: { ar: "التقارير والتحليلات", fr: "Rapports & Analyses", en: "Reports & Analytics" },
    description: {
      ar: "الأرباح والخسائر، أداء الفروع والموظفين، والمنتجات الراكدة",
      fr: "P&L, performance agences/équipe et stock dormant",
      en: "P&L, branch/staff analytics & dead stock",
    },
  },
  ai_assistant: {
    key: "ai_assistant",
    minPlan: "GOLD",
    route: "/ai-assistant",
    label: { ar: "المساعد الذكي AI", fr: "Assistant IA", en: "AI Business Assistant" },
    description: {
      ar: "تحليل الأداء، توقع الطلب، المنتجات الراكدة، واستعلامات باللغة الطبيعية",
      fr: "Analyses IA, prévisions, stock dormant et requêtes naturelles",
      en: "Permission-aware AI analytics, forecasts & NL queries",
    },
  },
  storefront: {
    key: "storefront",
    minPlan: "SILVER",
    route: "/shop",
    label: { ar: "المتجر الإلكتروني المصغّر", fr: "Boutique en ligne", en: "Public Storefront" },
    description: {
      ar: "كتالوج عام للزبائن مع الطلب المباشر عبر واتساب",
      fr: "Catalogue public en ligne avec commande WhatsApp",
      en: "Public online catalog with WhatsApp ordering",
    },
  },
};

export interface BusinessVerticalDefinition {
  code: BusinessTypeCode;
  icon: string;
  accentColor: string;
  posMode: PosMode;
  label: { ar: string; fr: string; en: string };
  description: { ar: string; fr: string; en: string };
  defaultModules: ErpModuleKey[];
  productFeatures: {
    imei: boolean;
    variants: boolean;
    batches: boolean;
    expiry: boolean;
    wholesalePrice: boolean;
    units: boolean;
    modifiers: boolean;
  };
  defaultCategories: string[];
  defaultUnits: string[];
}

export const BUSINESS_VERTICALS: Record<BusinessTypeCode, BusinessVerticalDefinition> = {
  phone_electronics: {
    code: "phone_electronics",
    icon: "Smartphone",
    accentColor: "#2563eb",
    posMode: "standard",
    label: {
      ar: "بيع الهواتف والأجهزة الإلكترونية",
      fr: "Téléphonie & Électronique",
      en: "Phones & Electronics Retail",
    },
    description: {
      ar: "تتبع IMEI والأرقام التسلسلية، بيع المستعمل Trade-In، والكفالات",
      fr: "Suivi IMEI/séries, reprises occasion et garanties",
      en: "IMEI/serial tracking, trade-ins & warranties",
    },
    defaultModules: [
      "dashboard", "pos", "inventory", "trade_ins", "purchasing", "suppliers",
      "customers", "expenses", "treasury", "reports", "transfers", "ai_assistant", "storefront",
    ],
    productFeatures: { imei: true, variants: false, batches: false, expiry: false, wholesalePrice: true, units: false, modifiers: false },
    defaultCategories: ["phones", "accessories", "audio", "wearables", "parts"],
    defaultUnits: ["piece", "box"],
  },
  phone_repair: {
    code: "phone_repair",
    icon: "Wrench",
    accentColor: "#0ea5e9",
    posMode: "standard",
    label: {
      ar: "صيانة وإصلاح الهواتف والأجهزة",
      fr: "Réparation Téléphones & SAV",
      en: "Phone & Device Repair Shop",
    },
    description: {
      ar: "دورة إصلاح متكاملة (14 حالة)، قطع الغيار، التشخيص، والضمان + POS",
      fr: "Cycle réparation 14 statuts, pièces, devis, QC et garantie + POS",
      en: "Full 14-state repair workshop, spare parts, quotes & warranty + POS",
    },
    defaultModules: [
      "dashboard", "repairs", "pos", "inventory", "trade_ins", "purchasing", "suppliers",
      "customers", "expenses", "treasury", "reports", "transfers", "ai_assistant", "storefront",
    ],
    productFeatures: { imei: true, variants: false, batches: false, expiry: false, wholesalePrice: false, units: false, modifiers: false },
    defaultCategories: ["parts", "phones", "accessories", "tools"],
    defaultUnits: ["piece"],
  },
  grocery: {
    code: "grocery",
    icon: "ShoppingBasket",
    accentColor: "#16a34a",
    posMode: "barcode_fast",
    label: {
      ar: "المواد الغذائية والبقالة والسوبرماركت",
      fr: "Alimentation & Supérette",
      en: "Grocery & Supermarket",
    },
    description: {
      ar: "كاشير سريع بالباركود، إدارة الدفعات وتواريخ الصلاحية، والوحدات (كغ/لتر/علبة)",
      fr: "Caisse rapide code-barres, gestion des lots/péremption et unités",
      en: "Fast barcode POS, batch & expiry tracking, weight/pack units",
    },
    defaultModules: [
      "dashboard", "pos", "inventory", "purchasing", "suppliers",
      "customers", "expenses", "treasury", "reports", "transfers", "ai_assistant", "storefront",
    ],
    productFeatures: { imei: false, variants: false, batches: true, expiry: true, wholesalePrice: true, units: true, modifiers: false },
    defaultCategories: ["dairy", "beverages", "dry_goods", "bakery", "cleaning", "produce"],
    defaultUnits: ["piece", "kg", "g", "liter", "pack", "box"],
  },
  apparel: {
    code: "apparel",
    icon: "Shirt",
    accentColor: "#9333ea",
    posMode: "variants_grid",
    label: {
      ar: "محلات الملابس والأحذية",
      fr: "Prêt-à-porter & Chaussures",
      en: "Apparel & Footwear",
    },
    description: {
      ar: "مصفوفة الألوان والمقاسات (S/M/L/XL/38-45)، الاستبدال السريع، والمواسم",
      fr: "Matrice tailles & couleurs, échanges rapides et saisons",
      en: "Color/size variant matrix, easy exchanges & seasonal stock",
    },
    defaultModules: [
      "dashboard", "pos", "inventory", "purchasing", "suppliers",
      "customers", "expenses", "treasury", "reports", "transfers", "ai_assistant", "storefront",
    ],
    productFeatures: { imei: false, variants: true, batches: false, expiry: false, wholesalePrice: true, units: false, modifiers: false },
    defaultCategories: ["men", "women", "kids", "shoes", "accessories"],
    defaultUnits: ["piece", "pair", "pack"],
  },
  restaurant_cafe: {
    code: "restaurant_cafe",
    icon: "UtensilsCrossed",
    accentColor: "#ea580c",
    posMode: "restaurant_tables",
    label: {
      ar: "المطاعم والمقاهي والوجبات السريعة",
      fr: "Restaurants & Cafés",
      en: "Restaurants & Cafés",
    },
    description: {
      ar: "طلبات الطاولات والسفري، تذاكر المطبخ، الإضافات، ومخزون المكونات وصلاحيتها",
      fr: "Commandes sur place/à emporter, cuisine, suppléments et ingrédients",
      en: "Dine-in/takeaway tables, kitchen tickets, modifiers & ingredients",
    },
    defaultModules: [
      "dashboard", "pos", "inventory", "purchasing", "suppliers",
      "customers", "expenses", "treasury", "reports", "ai_assistant", "storefront",
    ],
    productFeatures: { imei: false, variants: true, batches: true, expiry: true, wholesalePrice: false, units: true, modifiers: true },
    defaultCategories: ["mains", "sandwiches", "drinks", "desserts", "ingredients"],
    defaultUnits: ["piece", "portion", "kg", "liter"],
  },
  spare_parts: {
    code: "spare_parts",
    icon: "Cog",
    accentColor: "#475569",
    posMode: "standard",
    label: {
      ar: "محلات قطع الغيار (سيارات / معدات)",
      fr: "Pièces Détachées Auto & Équipements",
      en: "Auto & Equipment Spare Parts",
    },
    description: {
      ar: "أرقام OEM والبدائل، تتبع الموردين والدفعات، والبيع الآجل للورش",
      fr: "Références OEM, lots, comptes ateliers et crédit",
      en: "OEM references, batch tracking, supplier accounts & workshop credit",
    },
    defaultModules: [
      "dashboard", "pos", "inventory", "purchasing", "suppliers",
      "customers", "expenses", "treasury", "reports", "transfers", "ai_assistant", "storefront",
    ],
    productFeatures: { imei: true, variants: false, batches: true, expiry: false, wholesalePrice: true, units: true, modifiers: false },
    defaultCategories: ["engine", "brakes", "electrical", "filters", "body", "oils"],
    defaultUnits: ["piece", "set", "liter", "box"],
  },
  hardware_building: {
    code: "hardware_building",
    icon: "Hammer",
    accentColor: "#b45309",
    posMode: "wholesale_toggle",
    label: {
      ar: "الأدوات الكهربائية ومواد البناء (Quincaillerie)",
      fr: "Quincaillerie & Matériaux de Construction",
      en: "Hardware & Building Materials",
    },
    description: {
      ar: "وحدات قياس متعددة (متر، كغ، كيس، طن)، بيع بالتقسيط والآجل للمقاولين",
      fr: "Multi-unités (m, kg, sac, tonne), ventes à crédit et échéanciers",
      en: "Multi-unit measures (m, kg, bag, ton), contractor credit & installments",
    },
    defaultModules: [
      "dashboard", "pos", "inventory", "purchasing", "suppliers",
      "customers", "expenses", "treasury", "reports", "transfers", "ai_assistant", "storefront",
    ],
    productFeatures: { imei: false, variants: true, batches: false, expiry: false, wholesalePrice: true, units: true, modifiers: false },
    defaultCategories: ["electrical", "plumbing", "cement_sand", "paint", "tools", "fasteners"],
    defaultUnits: ["piece", "meter", "kg", "bag", "ton", "box", "roll"],
  },
  wholesale_retail: {
    code: "wholesale_retail",
    icon: "Warehouse",
    accentColor: "#0f766e",
    posMode: "wholesale_toggle",
    label: {
      ar: "تجارة الجملة والتجزئة والتوزيع",
      fr: "Gros, Demi-gros & Détail",
      en: "Wholesale & Retail Distribution",
    },
    description: {
      ar: "تسعير مزدوج (جملة/تجزئة)، تعدد المخازن والفروع، والتحويلات والحسابات الآجلة",
      fr: "Tarifs gros/détail, multi-entrepôts, transferts et comptes clients",
      en: "Dual wholesale/retail pricing, multi-warehouse transfers & B2B credit",
    },
    defaultModules: [
      "dashboard", "pos", "inventory", "transfers", "purchasing", "suppliers",
      "customers", "expenses", "treasury", "reports", "ai_assistant", "storefront",
    ],
    productFeatures: { imei: false, variants: true, batches: true, expiry: true, wholesalePrice: true, units: true, modifiers: false },
    defaultCategories: ["general", "wholesale_packs", "retail_units", "promo"],
    defaultUnits: ["piece", "pack", "carton", "pallet", "kg", "liter"],
  },
  custom: {
    code: "custom",
    icon: "Sliders",
    accentColor: "#4f46e5",
    posMode: "standard",
    label: {
      ar: "نشاط تجاري مخصص (قابل للتعديل)",
      fr: "Activité personnalisée",
      en: "Custom Business",
    },
    description: {
      ar: "تفعيل الوحدات والحقول الإضافية بحرية تامة حسب طبيعة مشروعك",
      fr: "Activez librement les modules et champs personnalisés",
      en: "Freely enable any modules and custom fields for your business",
    },
    defaultModules: [
      "dashboard", "pos", "inventory", "purchasing", "suppliers",
      "customers", "expenses", "treasury", "reports", "transfers", "ai_assistant", "storefront",
    ],
    productFeatures: { imei: true, variants: true, batches: true, expiry: true, wholesalePrice: true, units: true, modifiers: false },
    defaultCategories: ["general", "services"],
    defaultUnits: ["piece", "kg", "meter", "liter", "box", "hour"],
  },
};

export const BUSINESS_VERTICAL_LIST: BusinessVerticalDefinition[] = BUSINESS_TYPE_CODES.map(
  (code) => BUSINESS_VERTICALS[code],
);

export function getBusinessVertical(code?: string | null): BusinessVerticalDefinition {
  const key = (code || "phone_repair") as BusinessTypeCode;
  return BUSINESS_VERTICALS[key] ?? BUSINESS_VERTICALS.phone_repair;
}

const PLAN_RANK: Record<CanonicalPlanTier, number> = {
  FREE: 0,
  SILVER: 1,
  GOLD: 2,
};

export function isPlanSufficientForModule(planCode: string | null | undefined, moduleKey: ErpModuleKey): boolean {
  const mod = ERP_MODULES[moduleKey];
  if (!mod || mod.alwaysEnabled) return true;
  const tier = normalizePlanCode(planCode);
  return PLAN_RANK[tier] >= PLAN_RANK[mod.minPlan];
}

export function resolveEffectiveModules(
  businessTypeCode: string | null | undefined,
  planCode: string | null | undefined,
  overrides?: { moduleKey: string; enabled: boolean }[] | null,
): ErpModuleKey[] {
  const vertical = getBusinessVertical(businessTypeCode);
  const overrideMap = new Map<string, boolean>();
  for (const ov of overrides ?? []) {
    overrideMap.set(ov.moduleKey, Boolean(ov.enabled));
  }

  const enabled: ErpModuleKey[] = [];
  for (const key of ERP_MODULE_KEYS) {
    const def = ERP_MODULES[key];
    if (def.alwaysEnabled) {
      enabled.push(key);
      continue;
    }
    if (!isPlanSufficientForModule(planCode, key)) continue;
    const isEnabled = overrideMap.has(key)
      ? overrideMap.get(key)!
      : vertical.defaultModules.includes(key);
    if (isEnabled) enabled.push(key);
  }
  return enabled;
}

export const PRODUCT_UNITS = [
  "piece",
  "kg",
  "g",
  "liter",
  "ml",
  "meter",
  "cm",
  "box",
  "pack",
  "carton",
  "pair",
  "set",
  "bag",
  "roll",
  "ton",
  "portion",
  "hour",
] as const;

export type ProductUnit = (typeof PRODUCT_UNITS)[number];
