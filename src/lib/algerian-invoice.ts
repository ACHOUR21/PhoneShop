// ============================================================
// PhoneShop Pro - Algerian Legal Invoicing & Fiscal Helpers
// Timbre Fiscal (cash stamp duty per Algerian Finance Law) +
// Arabic & French DZD amount-in-words for Facture / Devis.
// ============================================================

/**
 * Computes Algerian Timbre Fiscal (droit de timbre) for cash payments:
 * 1% of TTC cash amount (min 5 DZD, legal cap 10,000 DZD).
 * Non-cash methods (card, transfer, cheque, BaridiMob, CIB) = 0 DZD.
 */
export function calculateTimbreFiscal(amountTtc: number, paymentMethod: string): number {
  if (paymentMethod !== "cash") return 0;
  const amount = Math.max(0, Number(amountTtc) || 0);
  if (amount < 300) return 0;
  const raw = Math.ceil(amount * 0.01);
  return Math.min(10000, Math.max(5, raw));
}

const FR_ONES = ["", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"];
const FR_TENS = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante", "quatre-vingt", "quatre-vingt"];

function frBelow100(n: number): string {
  if (n < 20) return FR_ONES[n];
  const t = Math.floor(n / 10);
  const u = n % 10;
  if (t === 7 || t === 9) {
    return `${FR_TENS[t]}-${FR_ONES[10 + u]}`;
  }
  if (u === 0) return t === 8 ? "quatre-vingts" : FR_TENS[t];
  if (u === 1 && t !== 8) return `${FR_TENS[t]} et un`;
  return `${FR_TENS[t]}-${FR_ONES[u]}`;
}

function frBelow1000(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (h === 1) parts.push("cent");
  else if (h > 1) parts.push(`${FR_ONES[h]} cent${rem === 0 ? "s" : ""}`);
  if (rem > 0) parts.push(frBelow100(rem));
  return parts.join(" ");
}

export function amountToWordsFr(amount: number): string {
  const n = Math.floor(Math.max(0, Number(amount) || 0));
  if (n === 0) return "zéro dinars algériens";
  const parts: string[] = [];
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  if (millions > 0) parts.push(`${frBelow1000(millions)} million${millions > 1 ? "s" : ""}`);
  if (thousands === 1) parts.push("mille");
  else if (thousands > 1) parts.push(`${frBelow1000(thousands)} mille`);
  if (rest > 0) parts.push(frBelow1000(rest));
  return `${parts.join(" ")} dinars algériens`;
}

const AR_ONES = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة"];
const AR_TENS = ["", "عشرة", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const AR_HUNDREDS = ["", "مائة", "مائتان", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"];

function arBelow1000(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (h > 0) parts.push(AR_HUNDREDS[h]);
  if (rem > 0) {
    if (rem < 10) parts.push(AR_ONES[rem]);
    else if (rem === 10) parts.push("عشرة");
    else if (rem === 11) parts.push("أحد عشر");
    else if (rem === 12) parts.push("اثنا عشر");
    else if (rem < 20) parts.push(`${AR_ONES[rem - 10]} عشر`);
    else {
      const u = rem % 10;
      const t = Math.floor(rem / 10);
      parts.push(u > 0 ? `${AR_ONES[u]} و${AR_TENS[t]}` : AR_TENS[t]);
    }
  }
  return parts.join(" و");
}

export function amountToWordsAr(amount: number): string {
  const n = Math.floor(Math.max(0, Number(amount) || 0));
  if (n === 0) return "صفر دينار جزائري";
  const parts: string[] = [];
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  if (millions === 1) parts.push("مليون");
  else if (millions === 2) parts.push("مليونان");
  else if (millions > 2) parts.push(`${arBelow1000(millions)} مليون`);
  if (thousands === 1) parts.push("ألف");
  else if (thousands === 2) parts.push("ألفان");
  else if (thousands > 2 && thousands <= 10) parts.push(`${arBelow1000(thousands)} آلاف`);
  else if (thousands > 10) parts.push(`${arBelow1000(thousands)} ألف`);
  if (rest > 0) parts.push(arBelow1000(rest));
  return `${parts.join(" و")} دينار جزائري`;
}
