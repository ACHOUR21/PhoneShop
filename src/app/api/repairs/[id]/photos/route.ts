import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

const MAX_DATA_URL_LEN = 750_000; // ~550KB base64 JPEG after client resize

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const { id } = await params;
    const repair = await prisma.repair.findUnique({ where: { id } });
    if (!repair) return fail("Repair not found", 404);

    const body = await req.json();
    const dataUrl = String(body?.dataUrl ?? "");
    const stage = body?.stage === "AFTER" ? "AFTER" : "INTAKE";
    const caption = body?.caption ? String(body.caption).slice(0, 200) : null;

    if (!dataUrl.startsWith("data:image/")) {
      return fail("Invalid image format", 422);
    }
    if (dataUrl.length > MAX_DATA_URL_LEN) {
      return fail("Image is too large (max ~500KB)", 413);
    }

    const count = await prisma.repairPhoto.count({ where: { repairId: id } });
    if (count >= 12) {
      return fail("Maximum 12 photos per repair ticket", 400);
    }

    const photo = await prisma.repairPhoto.create({
      data: { repairId: id, stage, caption, dataUrl },
    });
    return ok({ photo }, 201);
  } catch (e) {
    console.error("upload repair photo error", e);
    return fail("Failed to upload photo", 500);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const photoId = searchParams.get("photoId");
  if (!photoId) return fail("photoId required", 422);

  const existing = await prisma.repairPhoto.findFirst({ where: { id: photoId, repairId: id } });
  if (!existing) return fail("Photo not found", 404);

  await prisma.repairPhoto.delete({ where: { id: photoId } });
  return ok({ deleted: true });
}
