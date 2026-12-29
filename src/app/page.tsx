"use client";

import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Landmark,
  Layers,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { BUSINESS_VERTICALS, ERP_MODULES, type BusinessTypeCode } from "@/lib/business-verticals";
import { SAAS_PLAN_LIST } from "@/lib/saas-plans";
import { formatCurrency } from "@/lib/utils";

const SHOWCASE_VERTICALS: BusinessTypeCode[] = [
  "phone_repair",
  "grocery",
  "apparel",
  "restaurant_cafe",
  "wholesale_retail",
];

const VERTICAL_PREVIEW: Record<
  BusinessTypeCode,
  {
    ar: { headline: string; summary: string; kpis: { label: string; value: string }[]; workflows: string[] };
    fr: { headline: string; summary: string; kpis: { label: string; value: string }[]; workflows: string[] };
    en: { headline: string; summary: string; kpis: { label: string; value: string }[]; workflows: string[] };
  }
> = {
  phone_repair: {
    ar: {
      headline: "استقبال الهواتف، تتبع IMEI، والصيانة بضمان موثق",
      summary: "سجل الجهاز بصوره وحالته الخارجية، اصرف قطع الغيار من المخزون تلقائياً، وشارك العميل رابط تتبع مباشر.",
      kpis: [
        { label: "أجهزة قيد الصيانة", value: "18" },
        { label: "مبيعات اليوم", value: "142,500 DZD" },
        { label: "أرباح صافية", value: "38,400 DZD" },
      ],
      workflows: ["استلام الهاتف ببطاقة فحص وصور", "عرض سعر وموافقة العميل", "صرف قطع الغيار والفوترة بالضمان"],
    },
    fr: {
      headline: "Réception téléphones, suivi IMEI et atelier sous garantie",
      summary: "Documentez chaque appareil, déduisez automatiquement les pièces du stock et offrez un suivi client en ligne.",
      kpis: [
        { label: "Réparations actives", value: "18" },
        { label: "Ventes du jour", value: "142 500 DZD" },
        { label: "Bénéfice net", value: "38 400 DZD" },
      ],
      workflows: ["Réception avec photos et diagnostic", "Devis et validation client", "Sortie pièces et facture garantie"],
    },
    en: {
      headline: "Device intake, IMEI tracking, and warranty repair workflows",
      summary: "Log device condition with photos, deduct spare parts atomically from stock, and share live repair tracking.",
      kpis: [
        { label: "Active repairs", value: "18" },
        { label: "Daily sales", value: "142,500 DZD" },
        { label: "Net profit", value: "38,400 DZD" },
      ],
      workflows: ["Intake wizard with condition photos", "Quote and customer approval", "Atomic parts dispatch and warranty"],
    },
  },
  phone_electronics: {
    ar: {
      headline: "بيع الهواتف والأجهزة برقم تسلسلي وضمان رسمي",
      summary: "إدارة كاملة للأرقام التسلسلية، بيع نقدي وبالتقسيط، واستبدال الأجهزة المستعملة بعقد شراء موثق.",
      kpis: [
        { label: "أجهزة متوفرة", value: "124" },
        { label: "فواتير اليوم", value: "34" },
        { label: "تحصيل الأقساط", value: "96%" },
      ],
      workflows: ["بيع سريع بالباركود وIMEI", "جدولة الأقساط والدفعات الجزئية", "تتبع ضمان كل جهاز"],
    },
    fr: {
      headline: "Vente téléphones et électronique avec suivi sériel",
      summary: "Gérez les numéros de série, les ventes comptant ou échelonnées et les reprises d'occasion.",
      kpis: [
        { label: "Unités en stock", value: "124" },
        { label: "Factures du jour", value: "34" },
        { label: "Recouvrement", value: "96%" },
      ],
      workflows: ["Encaissement rapide code-barres et IMEI", "Échéanciers et paiements partiels", "Traçabilité garantie"],
    },
    en: {
      headline: "Electronics retail with serialized stock and installments",
      summary: "Manage IMEI numbers, retail and installment sales, and verified trade-in intake.",
      kpis: [
        { label: "Serialized units", value: "124" },
        { label: "Invoices today", value: "34" },
        { label: "Collection rate", value: "96%" },
      ],
      workflows: ["Barcode and IMEI checkout", "Installment schedules", "Per-device warranty lookup"],
    },
  },
  grocery: {
    ar: {
      headline: "نقطة بيع سريعة وتنبيهات انتهاء الصلاحية للدفعات",
      summary: "راقب تواريخ الصلاحية قبل نفادها، بع بالوزن أو الوحدة أو الكرتون، وأخفِ الوحدات غير اللازمة تلقائياً.",
      kpis: [
        { label: "فواتير الصندوق", value: "215" },
        { label: "دفعات قريبة الانتهاء", value: "4" },
        { label: "سيولة الصناديق", value: "385,000 DZD" },
      ],
      workflows: ["مسح الباركود السريع بالكاشير", "تتبع الدفعات وتواريخ الصلاحية", "تنبيهات إعادة الشراء الآلية"],
    },
    fr: {
      headline: "Caisse rapide et alertes de péremption par lot",
      summary: "Surveillez les dates limites, vendez au poids ou à l'unité et masquez automatiquement les modules superflus.",
      kpis: [
        { label: "Tickets encaissés", value: "215" },
        { label: "Lots proches DLUO", value: "4" },
        { label: "Trésorerie active", value: "385 000 DZD" },
      ],
      workflows: ["Encaissement code-barres rapide", "Suivi des lots et péremption", "Alertes de réapprovisionnement"],
    },
    en: {
      headline: "Fast checkout and batch expiry monitoring for grocery",
      summary: "Track lot expiry dates before waste happens, sell by weight or carton, and hide unneeded repair modules.",
      kpis: [
        { label: "Receipts today", value: "215" },
        { label: "Expiring batches", value: "4" },
        { label: "Active liquidity", value: "385,000 DZD" },
      ],
      workflows: ["High-speed barcode POS", "Batch and expiry alerts", "Automated reorder forecasting"],
    },
  },
  apparel: {
    ar: {
      headline: "مصفوفة الألوان والمقاسات مع استبدال وإرجاع مرن",
      summary: "تابع مخزون كل مقاس ولون بدقة، نفذ عمليات الاستبدال الفوري، واطبع ملصقات الباركود لكل قطعة.",
      kpis: [
        { label: "أصناف ومقاسات", value: "640" },
        { label: "مبيعات الموسم", value: "890,000 DZD" },
        { label: "استبدالات اليوم", value: "6" },
      ],
      workflows: ["تتبع الكميات حسب اللون والمقاس", "إرجاع واستبدال فوري مع تسوية المخزون", "ملصقات أسعار وباركود جاهزة"],
    },
    fr: {
      headline: "Matrice tailles et couleurs avec échanges instantanés",
      summary: "Suivez chaque variante de stock, traitez les échanges sans erreur et imprimez vos étiquettes code-barres.",
      kpis: [
        { label: "Variantes actives", value: "640" },
        { label: "Ventes saison", value: "890 000 DZD" },
        { label: "Échanges du jour", value: "6" },
      ],
      workflows: ["Stock précis par couleur et taille", "Retours et échanges liés au stock", "Étiquettes prix et codes-barres"],
    },
    en: {
      headline: "Color and size matrix with instant stock-safe exchanges",
      summary: "Track every color and size variant, process partial returns or exchanges cleanly, and print barcode labels.",
      kpis: [
        { label: "Active variants", value: "640" },
        { label: "Seasonal sales", value: "890,000 DZD" },
        { label: "Exchanges today", value: "6" },
      ],
      workflows: ["Color and size inventory matrix", "Partial returns and exchanges", "Ready-to-print barcode labels"],
    },
  },
  restaurant_cafe: {
    ar: {
      headline: "طلبات الطاولات والسفري والتوصيل مع ضبط المصاريف",
      summary: "سجل الطلبات بسرعة حسب رقم الطاولة أو التوصيل، وراقب حركة الصندوق اليومي والمصاريف بدقة.",
      kpis: [
        { label: "طلبات اليوم", value: "148" },
        { label: "طاولات مشغولة", value: "11" },
        { label: "صافي التدفق النقدي", value: "64,200 DZD" },
      ],
      workflows: ["إدارة طلبات الصالة والسفري والتوصيل", "إغلاق الوردية وتقرير الصندوق", "حساب صافي الربح بعد المصاريف"],
    },
    fr: {
      headline: "Service sur place, à emporter et livraison maîtrisés",
      summary: "Encaissez par table ou livraison, clôturez vos caisses par équipe et suivez la marge quotidienne.",
      kpis: [
        { label: "Commandes du jour", value: "148" },
        { label: "Tables actives", value: "11" },
        { label: "Flux net caisse", value: "64 200 DZD" },
      ],
      workflows: ["Modes sur place, emporter et livraison", "Clôture de caisse Z-Report", "Suivi des charges et marges"],
    },
    en: {
      headline: "Dine-in, takeaway, and delivery orders with shift cash control",
      summary: "Capture table or delivery orders quickly, close shifts with Z-reports, and monitor daily cashflow.",
      kpis: [
        { label: "Orders today", value: "148" },
        { label: "Active tables", value: "11" },
        { label: "Net cashflow", value: "64,200 DZD" },
      ],
      workflows: ["Dine-in, takeaway, and delivery", "Cash shift closing Z-report", "Expense and margin clarity"],
    },
  },
  wholesale_retail: {
    ar: {
      headline: "تسعير الجملة والتجزئة وتعدد المخازن وحسابات العملاء",
      summary: "أصدر فواتير جملة بخصومات مرنة، حوّل البضائع بين المخازن والفروع، وتابع الديون والأقساط المستحقة.",
      kpis: [
        { label: "فروع ومخازن", value: "5" },
        { label: "مستحقات العملاء", value: "420,000 DZD" },
        { label: "أوامر شراء نشطة", value: "9" },
      ],
      workflows: ["تبديل فوري بين سعر الجملة والتجزئة", "تحويلات مخزنية موثقة بين الفروع", "متابعة ذمم العملاء والموردين"],
    },
    fr: {
      headline: "Tarifs gros et détail, multi-entrepôts et comptes clients",
      summary: "Facturez en gros ou détail, transférez vos stocks entre agences et suivez les créances clients.",
      kpis: [
        { label: "Entrepôts actifs", value: "5" },
        { label: "Créances clients", value: "420 000 DZD" },
        { label: "Commandes achat", value: "9" },
      ],
      workflows: ["Prix gros et détail instantanés", "Transferts inter-agences tracés", "Suivi dettes clients et fournisseurs"],
    },
    en: {
      headline: "Wholesale and retail pricing across branches and warehouses",
      summary: "Switch between wholesale and retail pricing, transfer stock between branches, and track receivables.",
      kpis: [
        { label: "Active warehouses", value: "5" },
        { label: "Customer receivables", value: "420,000 DZD" },
        { label: "Open purchase orders", value: "9" },
      ],
      workflows: ["Instant wholesale and retail pricing", "Audited inter-branch transfers", "Customer and supplier ledgers"],
    },
  },
  spare_parts: {
    ar: { headline: "قطع الغيار والمخزون التسلسلي", summary: "إدارة دقيقة لقطع الغيار والموردين.", kpis: [], workflows: [] },
    fr: { headline: "Pièces détachées et fournisseurs", summary: "Gestion précise des pièces.", kpis: [], workflows: [] },
    en: { headline: "Spare parts and suppliers", summary: "Accurate spare parts control.", kpis: [], workflows: [] },
  },
  hardware_building: {
    ar: { headline: "مواد البناء والأدوات الكهربائية", summary: "وحدات قياس متعددة وبيع بالجملة.", kpis: [], workflows: [] },
    fr: { headline: "Quincaillerie et matériaux", summary: "Unités multiples et ventes en gros.", kpis: [], workflows: [] },
    en: { headline: "Hardware and building supplies", summary: "Multi-unit stock and wholesale billing.", kpis: [], workflows: [] },
  },
  custom: {
    ar: { headline: "نشاط تجاري مخصص", summary: "فعّل الوحدات والحقول التي يحتاجها عملك.", kpis: [], workflows: [] },
    fr: { headline: "Activité sur mesure", summary: "Activez exactement vos modules.", kpis: [], workflows: [] },
    en: { headline: "Custom business workflow", summary: "Enable only the modules you need.", kpis: [], workflows: [] },
  },
};

export default function LandingPage() {
  const { t, language, dir } = useTranslation();
  const [selectedVertical, setSelectedVertical] = useState<BusinessTypeCode>("phone_repair");
  const [cycle, setCycle] = useState<"MONTHLY" | "YEARLY">("MONTHLY");
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const langKey = language === "fr" ? "fr" : language === "en" ? "en" : "ar";
  const preview = VERTICAL_PREVIEW[selectedVertical][langKey];
  const ArrowIcon = dir === "rtl" ? ArrowLeft : ArrowRight;

  const copy = {
    ar: {
      heroTitle: "منصة ERP واحدة تتكيف مع نشاطك التجاري",
      heroSub: "أدر المبيعات والمخزون والصيانة والخزينة والفروع بقاعدة بيانات معزولة لكل مؤسسة، مع مساعد ذكي يحترم الصلاحيات.",
      ctaPrimary: "أطلق مؤسستك مجاناً",
      navFeatures: "الأنشطة",
      navFinance: "المالية والذكاء",
      navPricing: "الباقات",
      navTrack: "تتبع صيانة",
      verticalsTitle: "نظام يظهر فقط ما يحتاجه عملك",
      verticalsSub: "اختر نشاطك لتشاهد كيف يعيد النظام تشكيل القوائم والمؤشرات وسير العمل تلقائياً دون ازدحام.",
      financeTitle: "افصل بوضوح بين المبيعات والتدفق النقدي والربح الصافي",
      financeBody: "المبيعات ليست ربحاً صافياً. توفر المنصة دفتر خزينة وصناديق غير قابل للتعديل يفصل بين الفواتير المصدرة، السيولة الفعلية، وتكلفة البضاعة مع إخفاء هوامش الربح تلقائياً عن غير المخولين.",
      aiTitle: "مساعد ذكي يجيب من أرقام مؤسستك الحقيقية",
      aiBody: "اسأل بالعربية أو الفرنسية أو الإنجليزية عن المنتجات الأكثر ربحية، المخزون الراكد، الديون المستحقة، أو توصيات إعادة الشراء. كل إجابة تحترم صلاحيات المستخدم وعزل المؤسسة بالكامل.",
      aiPrompt: "ما هي أكثر المنتجات ربحاً هذا الشهر؟",
      aiAnswer: "شاشات OLED الأصلية (ربح 145,000 DZD) وشواحن GaN السريعة (ربح 68,400 DZD) تمثل 64% من صافي هامش الربح.",
      pricingTitle: "باقات واضحة تنمو مع عدد فروعك وفريقك",
      pricingSub: "ابدأ مجاناً ببيئة معزولة بالكامل وانتقل إلى الباقات المتقدمة عند الحاجة إلى تعدد الفروع والذكاء الاصطناعي.",
      monthly: "شهري",
      yearly: "سنوي (وفر 17%)",
      startPlan: "ابدأ بهذه الباقة",
      footerNote: "منصة إدارة تجارية متعددة الأنشطة والمؤسسات",
      securityTitle: "عزل كامل للبيانات وصلاحيات دقيقة على مستوى الخادم",
      securityPoints: [
        "10 أدوار قياسية مع إمكانية إنشاء أدوار مخصصة بصلاحيات دقيقة لكل عملية",
        "سجل تدقيق شامل يحفظ القيمة السابقة والجديدة والمستخدم والتاريخ",
        "عزل صارم لبيانات كل مؤسسة في قاعدة البيانات وواجهات API والنسخ الاحتياطي",
      ],
    },
    fr: {
      heroTitle: "Un seul ERP qui s'adapte à votre métier",
      heroSub: "Pilotez ventes, stocks, réparations, trésorerie et agences dans un espace isolé avec un assistant IA respectant vos rôles.",
      ctaPrimary: "Lancer votre entreprise gratuitement",
      navFeatures: "Métiers",
      navFinance: "Finance & IA",
      navPricing: "Tarifs",
      navTrack: "Suivi atelier",
      verticalsTitle: "L'interface affiche uniquement ce dont votre activité a besoin",
      verticalsSub: "Sélectionnez un secteur pour voir comment les modules, indicateurs et flux s'adaptent sans surcharge.",
      financeTitle: "Séparez chiffre d'affaires, trésorerie réelle et bénéfice net",
      financeBody: "Les ventes facturées ne sont pas un bénéfice. Le grand livre de trésorerie multi-caisses distingue encaissements réels, coût d'achat et marge nette, masquée aux profils non autorisés.",
      aiTitle: "Un assistant IA connecté à vos données réelles",
      aiBody: "Interrogez vos performances en français, arabe ou anglais : produits les plus rentables, stock dormant, créances clients ou alertes de réapprovisionnement, dans le strict respect des permissions.",
      aiPrompt: "Quels produits génèrent le plus de marge ce mois-ci ?",
      aiAnswer: "Les écrans OLED (+145 000 DZD) et chargeurs GaN (+68 400 DZD) représentent 64 % de la marge nette.",
      pricingTitle: "Des formules claires qui suivent votre croissance",
      pricingSub: "Démarrez gratuitement puis activez le multi-agences, les rôles personnalisés et l'assistant IA selon vos besoins.",
      monthly: "Mensuel",
      yearly: "Annuel (-17%)",
      startPlan: "Choisir cette formule",
      footerNote: "Plateforme ERP commerciale multi-entreprises et multi-activités",
      securityTitle: "Isolation totale des entreprises et contrôle serveur strict",
      securityPoints: [
        "10 rôles standards et création de rôles personnalisés par permission",
        "Journal d'audit complet avec valeurs avant/après et utilisateur",
        "Cloisonnement strict entre organisations sur toutes les API et sauvegardes",
      ],
    },
    en: {
      heroTitle: "One ERP that adapts to how your business runs",
      heroSub: "Run sales, inventory, repairs, treasury, and branches in an isolated workspace with a permission-aware AI analyst.",
      ctaPrimary: "Launch your workspace free",
      navFeatures: "Industries",
      navFinance: "Finance & AI",
      navPricing: "Pricing",
      navTrack: "Track repair",
      verticalsTitle: "Every business sees only the tools it actually uses",
      verticalsSub: "Switch sectors below to preview how modules, metrics, and workflows reshape cleanly without clutter.",
      financeTitle: "Separate billed sales, real cashflow, and net accounting profit",
      financeBody: "Revenue is not profit. Our immutable multi-register treasury tracks actual liquidity, cost of goods sold, and net margins while hiding profit figures from unauthorized roles.",
      aiTitle: "An AI analyst grounded in your live company ledger",
      aiBody: "Ask in Arabic, French, or English about top-margin products, dead stock, customer receivables, or reorder forecasts. Every answer enforces role permissions and strict tenant isolation.",
      aiPrompt: "Which products generated the highest profit this month?",
      aiAnswer: "Original OLED displays (+145,000 DZD) and GaN chargers (+68,400 DZD) account for 64% of net margin.",
      pricingTitle: "Transparent plans built to scale across branches",
      pricingSub: "Start free with full tenant isolation and upgrade when your team needs multi-branch transfers and AI analysis.",
      monthly: "Monthly",
      yearly: "Yearly (Save 17%)",
      startPlan: "Start with this plan",
      footerNote: "Multi-tenant, multi-business commercial ERP platform",
      securityTitle: "Tenant isolation and server-enforced access control",
      securityPoints: [
        "10 built-in ERP roles plus custom permission sets per organization",
        "Immutable audit trail recording before/after values and actor identity",
        "Strict tenant boundaries across every API route, export, and backup",
      ],
    },
  }[langKey];

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Sticky Single-Line Architectural Header */}
      <header
        className={`fixed inset-x-0 top-0 z-40 transition-[background-color,border-color,backdrop-filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          scrolled
            ? "border-b border-border/80 bg-background/90 backdrop-blur-md"
            : "border-b border-transparent bg-transparent"
        }`}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
          <Link href="/" className="flex min-w-0 items-center gap-2 shrink">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground sm:size-9">
              <Smartphone className="size-4" />
            </span>
            <span className="truncate text-base font-extrabold tracking-tight sm:text-xl">{t("app.name")}</span>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-muted-foreground md:flex">
            <a href="#verticals" className="transition-colors duration-150 hover:text-foreground">
              {copy.navFeatures}
            </a>
            <a href="#finance" className="transition-colors duration-150 hover:text-foreground">
              {copy.navFinance}
            </a>
            <a href="#pricing" className="transition-colors duration-150 hover:text-foreground">
              {copy.navPricing}
            </a>
            <Link href="/tracking" className="transition-colors duration-150 hover:text-foreground">
              {copy.navTrack}
            </Link>
          </nav>

          <div className="flex items-center gap-1 shrink-0 sm:gap-1.5">
            <LanguageSwitcher />
            <div className="hidden sm:block">
              <ThemeToggle />
            </div>
            <Link href="/login">
              <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs whitespace-nowrap sm:ms-1 sm:h-9 sm:px-3.5 sm:text-sm">
                {t("landing.login")}
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Full-Bleed Architectural Hero Bleeding to y = 0 */}
      <section className="relative overflow-hidden pt-28 pb-16 sm:pt-36 sm:pb-24">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            backgroundImage:
              "radial-gradient(ellipse 80% 55% at 50% 0%, oklch(0.44 0.135 252 / 0.11), transparent 70%)",
          }}
        />
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-4xl text-center animate-rise">
            <h1
              className="font-extrabold tracking-tight text-foreground"
              style={{
                fontSize: "clamp(2.35rem, 5.6vw, 4.5rem)",
                lineHeight: 1.08,
                letterSpacing: "-0.025em",
              }}
            >
              {copy.heroTitle}
            </h1>
            <p className="mx-auto mt-6 max-w-[58ch] text-base leading-relaxed text-muted-foreground sm:text-lg">
              {copy.heroSub}
            </p>
            <div className="mt-8 flex justify-center">
              <Link href="/onboarding">
                <Button
                  size="lg"
                  className="h-12 px-7 text-base font-semibold transition-[transform,background-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5"
                >
                  {copy.ctaPrimary}
                  <ArrowIcon className="size-4 ms-2" />
                </Button>
              </Link>
            </div>
          </div>

          {/* Wide Art-Directed Editorial Visual Stage Visible Above the Fold */}
          <div className="mt-12 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_20px_50px_rgba(15,23,42,0.08)] sm:mt-16">
            <div className="relative w-full overflow-hidden bg-muted">
              <div className="aspect-[16/9] w-full overflow-hidden">
                <img
                  src="/images/smart-erp-hero.jpg"
                  alt="Smart ERP Multi-Business Workspace"
                  className="h-full w-full object-cover object-center"
                />
              </div>
              <div className="border-t border-border/80 bg-card p-5 text-foreground sm:absolute sm:inset-x-0 sm:bottom-0 sm:border-t-0 sm:bg-gradient-to-t sm:from-slate-950/80 sm:via-slate-950/35 sm:to-transparent sm:p-8 sm:text-white">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <p className="text-sm font-medium text-muted-foreground sm:text-slate-200">{t("nav.pos")}</p>
                    <p className="mt-0.5 text-base font-bold tabular-nums sm:text-lg" dir="ltr">POS · IMEI · Batches</p>
                  </div>
                  <div>
                    <p className="text-sm font-medium text-muted-foreground sm:text-slate-200">{t("nav.treasury")}</p>
                    <p className="mt-0.5 text-base font-bold tabular-nums sm:text-lg" dir="ltr">Sales ≠ Cashflow ≠ Profit</p>
                  </div>
                  <div>
                    <p className="text-sm font-medium text-muted-foreground sm:text-slate-200">{t("nav.aiAssistant")}</p>
                    <p className="mt-0.5 text-base font-bold tabular-nums sm:text-lg" dir="ltr">RBAC-Enforced Insights</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Multi-Business Stage */}
      <section id="verticals" className="border-t border-border/70 bg-muted/30 py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
              {copy.verticalsTitle}
            </h2>
            <p className="mt-3 max-w-[60ch] text-base leading-relaxed text-muted-foreground">
              {copy.verticalsSub}
            </p>
          </div>

          {/* Connected Segmented Control (Non-button wall) */}
          <div
            role="tablist"
            aria-label={copy.navFeatures}
            className="mt-8 inline-flex max-w-full flex-wrap rounded-xl border border-border/90 bg-background p-1"
          >
            {SHOWCASE_VERTICALS.map((code) => {
              const v = BUSINESS_VERTICALS[code];
              const active = selectedVertical === code;
              const label = v.label[langKey];
              return (
                <button
                  key={code}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setSelectedVertical(code)}
                  className={`rounded-lg px-4 py-2 text-sm font-medium transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Live Adaptive Preview Surface (No nested card-in-card cages) */}
          <div className="mt-8 grid gap-8 border-t border-border/80 pt-8 lg:grid-cols-12">
            <div className="lg:col-span-5 space-y-5">
              <h3 className="text-2xl font-bold tracking-tight text-foreground">{preview.headline}</h3>
              <p className="max-w-[55ch] text-base leading-relaxed text-muted-foreground">{preview.summary}</p>
              <ul className="space-y-3 pt-2 text-base text-foreground">
                {preview.workflows.map((wf) => (
                  <li key={wf} className="flex items-start gap-2.5">
                    <Check className="mt-1 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>{wf}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-7">
              <div className="rounded-2xl border border-border/80 bg-card p-6 sm:p-8">
                <div className="grid gap-6 sm:grid-cols-3">
                  {preview.kpis.map((kpi) => (
                    <div key={kpi.label} className="border-s-2 border-primary/40 ps-4">
                      <p className="text-sm text-muted-foreground">{kpi.label}</p>
                      <p
                        dir="ltr"
                        className="mt-1.5 inline-block whitespace-nowrap text-xl font-bold tracking-tight tabular-nums text-foreground sm:text-2xl"
                      >
                        {kpi.value}
                      </p>
                    </div>
                  ))}
                </div>
                <div className="mt-8 border-t border-border/70 pt-6">
                  <p className="text-sm font-medium text-muted-foreground">
                    {langKey === "ar"
                      ? "الوحدات المفعلة افتراضياً لهذا النشاط"
                      : langKey === "fr"
                        ? "Modules activés par défaut pour ce secteur"
                        : "Modules enabled by default for this business"}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-foreground">
                    {BUSINESS_VERTICALS[selectedVertical].defaultModules.map((mod) => (
                      <span key={mod} className="inline-flex items-center gap-1.5">
                        <Layers className="size-3.5 text-primary" />
                        {ERP_MODULES[mod]?.label[langKey] ?? mod}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Asymmetric Architectural Showcase: Treasury Separation + AI Assistant */}
      <section id="finance" className="border-t border-border/70 py-20 sm:py-28">
        <div className="mx-auto max-w-6xl space-y-20 px-4 sm:px-6">
          {/* Finance & Treasury Row */}
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <div className="lg:col-span-6 space-y-4">
              <Landmark className="size-7 text-primary" />
              <h2 className="text-3xl font-bold tracking-tight text-foreground">{copy.financeTitle}</h2>
              <p className="max-w-[60ch] text-base leading-relaxed text-muted-foreground">{copy.financeBody}</p>
            </div>
            <div className="lg:col-span-6">
              <div className="divide-y divide-border/80 rounded-2xl border border-border/80 bg-card">
                <div className="flex items-center justify-between gap-4 p-5">
                  <span className="text-base font-medium text-muted-foreground">
                    {langKey === "ar" ? "إجمالي المبيعات المفوترة" : langKey === "fr" ? "Chiffre d'affaires facturé" : "Total billed sales"}
                  </span>
                  <span dir="ltr" className="whitespace-nowrap text-xl font-bold tabular-nums text-foreground">
                    1,240,000 DZD
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4 p-5">
                  <span className="text-base font-medium text-muted-foreground">{t("treasury.netCashflow")}</span>
                  <span dir="ltr" className="whitespace-nowrap text-xl font-bold tabular-nums text-primary">
                    +985,500 DZD
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4 bg-emerald-500/5 p-5">
                  <span className="text-base font-semibold text-foreground">{t("treasury.accountingProfit")}</span>
                  <span dir="ltr" className="whitespace-nowrap text-xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                    +312,800 DZD
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* AI Assistant Row */}
          <div className="grid items-center gap-10 border-t border-border/70 pt-20 lg:grid-cols-12">
            <div className="order-2 lg:order-1 lg:col-span-6">
              <div className="rounded-2xl border border-border/80 bg-muted/40 p-6 sm:p-8 space-y-5">
                <div className="border-s-2 border-primary ps-4">
                  <p className="text-sm font-medium text-muted-foreground">
                    {langKey === "ar" ? "سؤال المدير" : langKey === "fr" ? "Question gérant" : "Manager question"}
                  </p>
                  <p className="mt-1 text-base font-semibold text-foreground">{copy.aiPrompt}</p>
                </div>
                <div className="border-t border-border/70 pt-5">
                  <p className="text-sm font-medium text-primary">{t("ai.title")}</p>
                  <p className="mt-1.5 text-base leading-relaxed text-foreground tabular-nums">{copy.aiAnswer}</p>
                </div>
              </div>
            </div>
            <div className="order-1 lg:order-2 lg:col-span-6 space-y-4">
              <Sparkles className="size-7 text-primary" />
              <h2 className="text-3xl font-bold tracking-tight text-foreground">{copy.aiTitle}</h2>
              <p className="max-w-[60ch] text-base leading-relaxed text-muted-foreground">{copy.aiBody}</p>
            </div>
          </div>

          {/* Security & Governance Band */}
          <div className="grid gap-8 border-t border-border/70 pt-20 lg:grid-cols-12">
            <div className="lg:col-span-5 space-y-3">
              <ShieldCheck className="size-7 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-3xl font-bold tracking-tight text-foreground">{copy.securityTitle}</h2>
            </div>
            <ul className="lg:col-span-7 divide-y divide-border/70 border-y border-border/70 text-base text-foreground">
              {copy.securityPoints.map((pt) => (
                <li key={pt} className="flex items-start gap-3 py-4">
                  <Check className="mt-1 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* SaaS Pricing Section (FREE / SILVER / GOLD) */}
      <section id="pricing" className="border-t border-border/70 bg-muted/30 py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl">
              <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                {copy.pricingTitle}
              </h2>
              <p className="mt-3 max-w-[58ch] text-base leading-relaxed text-muted-foreground">
                {copy.pricingSub}
              </p>
            </div>
            <div
              role="tablist"
              className="inline-flex self-start rounded-xl border border-border/90 bg-background p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={cycle === "MONTHLY"}
                onClick={() => setCycle("MONTHLY")}
                className={`rounded-lg px-4 py-2 text-sm font-medium transition-[background-color,color] duration-150 ${
                  cycle === "MONTHLY" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {copy.monthly}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={cycle === "YEARLY"}
                onClick={() => setCycle("YEARLY")}
                className={`rounded-lg px-4 py-2 text-sm font-medium transition-[background-color,color] duration-150 ${
                  cycle === "YEARLY" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {copy.yearly}
              </button>
            </div>
          </div>

          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {SAAS_PLAN_LIST.map((p) => {
              const price = cycle === "YEARLY" ? p.yearlyPriceDzd : p.monthlyPriceDzd;
              const featured = p.tier === "GOLD";
              return (
                <div
                  key={p.code}
                  className={`flex flex-col justify-between rounded-2xl border p-7 ${
                    featured
                      ? "border-primary bg-card shadow-[0_12px_32px_rgba(15,23,42,0.08)]"
                      : "border-border/80 bg-card"
                  }`}
                >
                  <div>
                    <h3 className="text-xl font-bold text-foreground">{p.tier}</h3>
                    <p className="mt-4 text-3xl font-extrabold tracking-tight tabular-nums text-foreground">
                      {price === 0 ? t("saas.free") : formatCurrency(price)}
                      {price > 0 && (
                        <span className="ms-1 text-sm font-normal text-muted-foreground">
                          / {cycle === "YEARLY" ? t("saas.year") : t("saas.month")}
                        </span>
                      )}
                    </p>
                    <ul className="mt-6 space-y-3 border-t border-border/70 pt-6 text-base text-foreground">
                      <li className="flex items-center gap-2.5">
                        <Building2 className="size-4 text-primary shrink-0" />
                        <span>
                          {t("saas.branches")}: {p.maxBranches === null ? t("saas.unlimited") : p.maxBranches}
                        </span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="size-4 text-emerald-600 shrink-0" />
                        <span>
                          {t("nav.users")}: {p.maxUsers === null ? t("saas.unlimited") : p.maxUsers}
                        </span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Wrench className="size-4 text-primary shrink-0" />
                        <span>
                          {t("saas.monthlyRepairs")}: {p.maxMonthlyRepairs === null ? t("saas.unlimited") : p.maxMonthlyRepairs}
                        </span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className={`size-4 shrink-0 ${p.customRoles ? "text-emerald-600" : "text-muted-foreground/35"}`} />
                        <span className={p.customRoles ? "" : "text-muted-foreground"}>{t("erp.rolesTab")}</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Sparkles className={`size-4 shrink-0 ${p.aiAssistant ? "text-emerald-600" : "text-muted-foreground/35"}`} />
                        <span className={p.aiAssistant ? "" : "text-muted-foreground"}>{t("nav.aiAssistant")}</span>
                      </li>
                    </ul>
                  </div>

                  <div className="mt-8">
                    <Link href="/onboarding" className="block">
                      <Button className="w-full" variant={featured ? "default" : "outline"}>
                        {copy.startPlan}
                      </Button>
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Clean Architectural Footer */}
      <footer className="border-t border-border/80 bg-background py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-sm text-muted-foreground sm:flex-row sm:px-6">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Smartphone className="size-4 text-primary" />
            <span>{t("app.name")}</span>
          </div>
          <p>
            {copy.footerNote} · © {new Date().getFullYear()}
          </p>
        </div>
      </footer>
    </div>
  );
}
