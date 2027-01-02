import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requireAuth, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

const customFieldSchema = z.object({
  entityType: z.enum(["product", "customer", "sale", "repair", "supplier"]),
  fieldKey: z
    .string()
    .min(2)
    .max(40)
    .regex(/^[a-zA-Z0-9_]+$/, "المفتاح يجب أن يحتوي على حروف إنجليزية وأرقام فقط"),
  label: z.string().min(2).max(80),
  fieldType: z.enum(["text", "number", "date", "select", "boolean"]).default("text"),
  options: z.array(z.string().min(1).max(60)).optional(),
  required: z.boolean().default(false),
});

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const entityType = searchParams.get("entityType") ?? "";
  const where: Record<string, unknown> = { tenantId: auth.tenantId, active: true };
  if (entityType) where.entityType = entityType;

  const fields = await prisma.customFieldDefinition.findMany({
    where,
    orderBy: { createdAt: "asc" },
  });
  return ok({ data: fields });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("settings.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = customFieldSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "بيانات الحقل غير صالحة", 422);
    }

    const existing = await prisma.customFieldDefinition.findFirst({
      where: {
        tenantId: auth.tenantId,
        entityType: parsed.data.entityType,
        fieldKey: parsed.data.fieldKey,
      },
    });
    if (existing) return fail("هذا المفتاح مستخدم مسبقًا لهذا الكيان", 409);

    const field = await prisma.customFieldDefinition.create({
      data: {
        tenantId: auth.tenantId,
        entityType: parsed.data.entityType,
        fieldKey: parsed.data.fieldKey,
        label: parsed.data.label,
        fieldType: parsed.data.fieldType,
        optionsJson: parsed.data.options ? JSON.stringify(parsed.data.options) : null,
        required: parsed.data.required,
        active: true,
      },
    });

    await logAudit({
      userId: auth.userId,
      tenantId: auth.tenantId,
      action: "custom_field.created",
      entity: "customField",
      entityId: field.id,
      afterValue: parsed.data,
    });

    return ok({ field }, 201);
  } catch (e) {
    console.error("create custom field error", e);
    return fail("فشل إنشاء الحقل المخصص", 500);
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requirePermissionApi("settings.manage");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return fail("id required", 422);

  const existing = await prisma.customFieldDefinition.findUnique({ where: { id } });
  if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
    return fail("الحقل غير موجود", 404);
  }

  await prisma.customFieldDefinition.delete({ where: { id } });
  await logAudit({
    userId: auth.userId,
    tenantId: auth.tenantId,
    action: "custom_field.deleted",
    entity: "customField",
    entityId: id,
    beforeValue: { entityType: existing.entityType, fieldKey: existing.fieldKey },
  });

  return ok({ deleted: true });
}
