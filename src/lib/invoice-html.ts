// ============================================================
// Smart ERP Multi-Business Platform — Branded Invoice HTML Builder
// Used by GET /api/sales/[id]/pdf (print/PDF) and POST /api/sales/[id]/send-email.
// Strictly escapes all interpolated strings against XSS.
// ============================================================

import { amountToWordsAr, amountToWordsFr, calculateTimbreFiscal } from "@/lib/algerian-invoice";

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtMoney(n: number, currency = "DZD"): string {
  return `${Math.round(Number(n || 0)).toLocaleString("en-US")} ${esc(currency)}`;
}

export interface InvoiceDocumentInput {
  sale: {
    id: string;
    invoiceNumber: string;
    createdAt: Date | string;
    subtotal: number;
    discount: number;
    tax: number;
    total: number;
    amountPaid: number;
    paymentMethod: string;
    paymentsJson?: string | null;
    status: string;
    branch?: string | null;
    customer?: { name?: string | null; phone?: string | null; email?: string | null } | null;
    items?: { name: string; quantity: number; unitPrice: number; total: number }[];
    serializedItems?: { imei: string; warrantyUntil?: Date | string | null }[];
  };
  shop: {
    name: string;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    taxId?: string | null;
    primaryColor?: string | null;
    currency?: string | null;
    footer?: string | null;
  };
  lang?: "ar" | "fr" | "en";
  autoPrint?: boolean;
}

export function buildSaleInvoiceHtml(input: InvoiceDocumentInput): string {
  const { sale, shop, autoPrint = false } = input;
  const lang = input.lang ?? "ar";
  const dir = lang === "ar" ? "rtl" : "ltr";
  const currency = shop.currency || "DZD";
  const primary = shop.primaryColor && /^#[0-9a-fA-F]{6}$/.test(shop.primaryColor) ? shop.primaryColor : "#1e3a8a";

  let splitPayments: { method: string; amount: number; reference?: string | null }[] = [];
  if (sale.paymentsJson) {
    try {
      const parsed = JSON.parse(sale.paymentsJson);
      if (Array.isArray(parsed)) splitPayments = parsed;
    } catch {
      splitPayments = [];
    }
  }

  const timbre = calculateTimbreFiscal(Number(sale.total || 0), sale.paymentMethod);
  const balance = Math.max(0, Number(sale.total || 0) - Number(sale.amountPaid || 0));
  const amountWords = lang === "ar" ? amountToWordsAr(sale.total) : amountToWordsFr(sale.total);
  const createdStr = new Date(sale.createdAt).toLocaleString(lang === "ar" ? "ar-DZ" : "fr-DZ");

  const itemsRows = (sale.items ?? [])
    .map(
      (it, idx) => `
      <tr>
        <td class="num">${idx + 1}</td>
        <td>${esc(it.name)}</td>
        <td class="num">${Number(it.quantity)}</td>
        <td class="num">${fmtMoney(it.unitPrice, currency)}</td>
        <td class="num strong">${fmtMoney(it.total, currency)}</td>
      </tr>`,
    )
    .join("");

  const serialBlock =
    (sale.serializedItems ?? []).length > 0
      ? `<div class="box">
          <div class="box-title">${lang === "ar" ? "الأرقام التسلسلية والضمان (IMEI)" : "Numéros IMEI & Garantie"}</div>
          ${(sale.serializedItems ?? [])
            .map(
              (s) =>
                `<div class="row-line"><span dir="ltr">IMEI: ${esc(s.imei)}</span><span>${
                  s.warrantyUntil ? new Date(s.warrantyUntil).toLocaleDateString() : "—"
                }</span></div>`,
            )
            .join("")}
        </div>`
      : "";

  const splitBlock =
    splitPayments.length > 0
      ? `<div class="box">
          <div class="box-title">${lang === "ar" ? "تفصيل الدفع المتعدد" : "Détail des paiements"}</div>
          ${splitPayments
            .map(
              (p) =>
                `<div class="row-line"><span>${esc(p.method)}${p.reference ? ` (${esc(p.reference)})` : ""}</span><span class="num">${fmtMoney(
                  p.amount,
                  currency,
                )}</span></div>`,
            )
            .join("")}
        </div>`
      : "";

  return `<!DOCTYPE html>
<html lang="${esc(lang)}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${esc(sale.invoiceNumber)} — ${esc(shop.name)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, "Segoe UI", Tahoma, Arial, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 24px; }
    .sheet { max-width: 780px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid ${primary}; padding-bottom: 16px; margin-bottom: 20px; gap: 16px; }
    .brand h1 { margin: 0 0 4px; font-size: 22px; color: ${primary}; }
    .muted { color: #64748b; font-size: 12px; margin: 2px 0; }
    .inv-meta { text-align: end; }
    .inv-num { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 16px; font-weight: 700; color: #0f172a; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 20px; font-size: 13px; }
    .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; margin-bottom: 14px; font-size: 12px; }
    .box-title { font-weight: 700; margin-bottom: 6px; color: #334155; }
    .row-line { display: flex; justify-content: space-between; gap: 8px; padding: 3px 0; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 13px; }
    th { background: #f1f5f9; color: #334155; text-align: start; padding: 10px 8px; border-bottom: 1px solid #cbd5e1; font-weight: 600; }
    td { padding: 9px 8px; border-bottom: 1px solid #e2e8f0; }
    .num { font-variant-numeric: tabular-nums; text-align: end; }
    .strong { font-weight: 700; }
    .totals { max-width: 320px; margin-inline-start: auto; font-size: 13px; }
    .totals .grand { font-size: 16px; font-weight: 800; color: ${primary}; border-top: 2px solid #cbd5e1; padding-top: 8px; margin-top: 6px; }
    .words { margin-top: 12px; padding: 10px 12px; background: #f1f5f9; border-radius: 6px; font-size: 12px; color: #334155; }
    .footer { margin-top: 24px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 12px; }
    .toolbar { max-width: 780px; margin: 0 auto 12px; display: flex; justify-content: flex-end; gap: 8px; }
    .btn { background: ${primary}; color: #fff; border: 0; border-radius: 6px; padding: 8px 16px; font-size: 13px; cursor: pointer; font-weight: 600; }
    @media print {
      body { background: #fff; padding: 0; }
      .sheet { border: 0; border-radius: 0; padding: 0; max-width: 100%; }
      .toolbar { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="btn" onclick="window.print()">${lang === "ar" ? "طباعة / حفظ كـ PDF" : "Imprimer / PDF"}</button>
  </div>
  <div class="sheet">
    <div class="header">
      <div class="brand">
        <h1>${esc(shop.name)}</h1>
        ${shop.address || shop.city ? `<p class="muted">${esc([shop.address, shop.city].filter(Boolean).join(" — "))}</p>` : ""}
        ${shop.phone ? `<p class="muted" dir="ltr">${esc(shop.phone)}</p>` : ""}
        ${shop.taxId ? `<p class="muted" dir="ltr">NIF / RC: ${esc(shop.taxId)}</p>` : ""}
      </div>
      <div class="inv-meta">
        <div class="inv-num" dir="ltr">${esc(sale.invoiceNumber)}</div>
        <p class="muted">${esc(createdStr)}</p>
        ${sale.branch ? `<p class="muted">${esc(sale.branch)}</p>` : ""}
      </div>
    </div>

    <div class="grid-2">
      <div class="box" style="margin-bottom:0">
        <div class="box-title">${lang === "ar" ? "بيانات العميل" : "Client"}</div>
        <div>${esc(sale.customer?.name || (lang === "ar" ? "زبون عابر" : "Client comptoir"))}</div>
        ${sale.customer?.phone ? `<div class="muted" dir="ltr">${esc(sale.customer.phone)}</div>` : ""}
        ${sale.customer?.email ? `<div class="muted" dir="ltr">${esc(sale.customer.email)}</div>` : ""}
      </div>
      <div class="box" style="margin-bottom:0">
        <div class="box-title">${lang === "ar" ? "معلومات الدفع" : "Paiement"}</div>
        <div>${lang === "ar" ? "الطريقة:" : "Mode:"} <strong>${esc(sale.paymentMethod)}</strong></div>
        <div>${lang === "ar" ? "الحالة:" : "Statut:"} <strong>${esc(sale.status)}</strong></div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="num">#</th>
          <th>${lang === "ar" ? "المنتج / الخدمة" : "Désignation"}</th>
          <th class="num">${lang === "ar" ? "الكمية" : "Qté"}</th>
          <th class="num">${lang === "ar" ? "سعر الوحدة" : "P.U."}</th>
          <th class="num">${lang === "ar" ? "المجموع" : "Total"}</th>
        </tr>
      </thead>
      <tbody>${itemsRows}</tbody>
    </table>

    ${serialBlock}
    ${splitBlock}

    <div class="totals">
      <div class="row-line"><span>${lang === "ar" ? "المجموع الفرعي" : "Sous-total"}</span><span class="num">${fmtMoney(sale.subtotal, currency)}</span></div>
      ${Number(sale.discount || 0) > 0 ? `<div class="row-line"><span>${lang === "ar" ? "الخصم" : "Remise"}</span><span class="num">-${fmtMoney(sale.discount, currency)}</span></div>` : ""}
      ${Number(sale.tax || 0) > 0 ? `<div class="row-line"><span>${lang === "ar" ? "الضريبة" : "TVA"}</span><span class="num">${fmtMoney(sale.tax, currency)}</span></div>` : ""}
      ${timbre > 0 ? `<div class="row-line"><span>${lang === "ar" ? "الطابع الجبائي (1%)" : "Timbre fiscal (1%)"}</span><span class="num">${fmtMoney(timbre, currency)}</span></div>` : ""}
      <div class="row-line grand"><span>${lang === "ar" ? "المجموع الإجمالي" : "Total TTC"}</span><span class="num">${fmtMoney(sale.total, currency)}</span></div>
      <div class="row-line"><span>${lang === "ar" ? "المدفوع" : "Payé"}</span><span class="num">${fmtMoney(sale.amountPaid, currency)}</span></div>
      ${balance > 0 ? `<div class="row-line" style="color:#b91c1c;font-weight:700"><span>${lang === "ar" ? "المتبقي" : "Reste à payer"}</span><span class="num">${fmtMoney(balance, currency)}</span></div>` : ""}
    </div>

    <div class="words">${esc(amountWords)}</div>

    ${shop.footer ? `<div class="footer">${esc(shop.footer)}</div>` : `<div class="footer">${esc(shop.name)} — ${esc(sale.invoiceNumber)}</div>`}
  </div>
  ${autoPrint ? `<script>window.addEventListener("load", () => { setTimeout(() => window.print(), 250); });</script>` : ""}
</body>
</html>`;
}
