import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { PRODUCT_CATEGORIES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("inventory.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const rawCsv = String(body?.csv ?? "").replace(/^\uFEFF/, "").trim();
    if (!rawCsv) return fail("CSV content is required", 422);

    const lines = rawCsv.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) return fail("CSV must include a header row and at least one product row", 422);

    const headers = parseCSVLine(lines[0]).map((h) => h.toLowerCase());
    const idx = (name: string) => headers.indexOf(name);
    const skuIdx = idx("sku");
    const nameIdx = idx("name");
    if (skuIdx === -1 || nameIdx === -1) {
      return fail("CSV header must contain 'sku' and 'name' columns", 422);
    }

    const catIdx = idx("category");
    const brandIdx = idx("brand");
    const costIdx = idx("costprice");
    const sellIdx = idx("sellprice");
    const qtyIdx = idx("quantity");
    const minIdx = idx("minquantity");

    let created = 0;
    let updated = 0;
    const errors: string[] = [];

    await prisma.$transaction(async (tx) => {
      for (let i = 1; i < Math.min(lines.length, 1001); i++) {
        const cols = parseCSVLine(lines[i]);
        const sku = cols[skuIdx]?.trim();
        const name = cols[nameIdx]?.trim();
        if (!sku || !name) {
          errors.push(`Row ${i + 1}: missing sku or name`);
          continue;
        }
        const rawCat = catIdx >= 0 ? cols[catIdx]?.trim().toLowerCase() : "general";
        const category = (PRODUCT_CATEGORIES as readonly string[]).includes(rawCat) ? rawCat : "general";
        const brand = brandIdx >= 0 ? cols[brandIdx]?.trim() || null : null;
        const costPrice = costIdx >= 0 ? Math.max(0, Number(cols[costIdx]) || 0) : 0;
        const sellPrice = sellIdx >= 0 ? Math.max(0, Number(cols[sellIdx]) || 0) : 0;
        const quantity = qtyIdx >= 0 ? Math.max(0, Math.floor(Number(cols[qtyIdx]) || 0)) : 0;
        const minQuantity = minIdx >= 0 ? Math.max(0, Math.floor(Number(cols[minIdx]) || 5)) : 5;

        const existing = await tx.product.findUnique({ where: { sku } });
        if (existing) {
          if (!assertTenantOwnership(existing.tenantId, auth.tenantId)) {
            errors.push(`Row ${i + 1}: SKU '${sku}' is unavailable`);
            continue;
          }
          await tx.product.update({
            where: { id: existing.id },
            data: { name, category, brand, costPrice, sellPrice, quantity, minQuantity },
          });
          if (quantity !== existing.quantity) {
            await tx.stockMovement.create({
              data: {
                productId: existing.id,
                type: "ADJUSTMENT",
                quantity: quantity - existing.quantity,
                beforeQty: existing.quantity,
                afterQty: quantity,
                reason: "CSV bulk import",
                userId: auth.userId,
              },
            });
          }
          updated += 1;
        } else {
          const p = await tx.product.create({
            data: { tenantId: auth.tenantId, sku, name, category, brand, costPrice, sellPrice, quantity, minQuantity },
          });
          if (quantity > 0) {
            await tx.stockMovement.create({
              data: {
                productId: p.id,
                type: "INITIAL",
                quantity,
                beforeQty: 0,
                afterQty: quantity,
                reason: "CSV bulk import",
                userId: auth.userId,
              },
            });
          }
          created += 1;
        }
      }
    });

    await logAudit({
      userId: auth.userId,
      action: "inventory.csv_import",
      entity: "product",
      details: { created, updated, errorCount: errors.length },
    });

    return ok({ created, updated, errors });
  } catch (e) {
    console.error("csv import error", e);
    return fail("Failed to import CSV", 500);
  }
}
