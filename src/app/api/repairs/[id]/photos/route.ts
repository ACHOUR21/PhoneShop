import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { deleteRepairPhotoFile, saveRepairPhotoFromDataUrl } from "@/lib/photo-storage";
import { prisma } from "@/lib/prisma";
import { assertBranchAccess } from "@/lib/repair-lifecycle";
import { assertTenantOwnership } from "@/lib/tenant";

const VALID_STAGES = new Set(["INTAKE", "DIAGNOSIS", "WORK", "AFTER"]);

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const repair = await prisma.repair.findUnique({ where: { id } });
    if (!repair || !assertTenantOwnership(repair.tenantId, auth.tenantId)) {
      return fail("ملف الإصلاح غير موجود", 404);
    }
    if (!(await assertBranchAccess(auth, repair.branch))) {
      return fail("غير مصرح لك بالوصول إلى هذا الفرع", 403);
    }

    const body = await req.json();
    const rawDataUrl = String(body?.dataUrl ?? "");
    const stage = VALID_STAGES.has(body?.stage) ? String(body.stage) : "INTAKE";
    const caption = body?.caption ? String(body.caption).slice(0, 200) : null;

    const count = await prisma.repairPhoto.count({ where: { repairId: id } });
    if (count >= 20) {
      return fail("الحد الأقصى 20 صورة لكل ملف إصلاح", 400);
    }

    const storedUrl = await saveRepairPhotoFromDataUrl(id, rawDataUrl);

    const photo = await prisma.repairPhoto.create({
      data: { repairId: id, stage, caption, dataUrl: storedUrl },
    });
    return ok({ photo }, 201);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "INVALID_IMAGE_FORMAT" || msg === "UNSUPPORTED_IMAGE_TYPE") {
      return fail("صيغة الصورة غير مدعومة (JPG/PNG/WebP)", 422);
    }
    if (msg === "IMAGE_TOO_LARGE") {
      return fail("حجم الصورة كبير جداً (الحد الأقصى 2MB)", 413);
    }
    console.error("upload repair photo error", e);
    return fail("فشل رفع الصورة", 500);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const repair = await prisma.repair.findUnique({ where: { id } });
  if (!repair || !assertTenantOwnership(repair.tenantId, auth.tenantId)) {
    return fail("ملف الإصلاح غير موجود", 404);
  }
  if (!(await assertBranchAccess(auth, repair.branch))) {
    return fail("غير مصرح لك بالوصول إلى هذا الفرع", 403);
  }

  const { searchParams } = new URL(req.url);
  const photoId = searchParams.get("photoId");
  if (!photoId) return fail("photoId required", 422);

  const existing = await prisma.repairPhoto.findFirst({ where: { id: photoId, repairId: id } });
  if (!existing) return fail("الصورة غير موجودة", 404);

  await deleteRepairPhotoFile(String(existing.dataUrl));
  await prisma.repairPhoto.delete({ where: { id: photoId } });
  return ok({ deleted: true });
}
