import { NextRequest } from "next/server";
import { fail, isAuthResponse, requirePermissionApi } from "@/lib/api-helpers";
import { readRepairPhotoFile } from "@/lib/photo-storage";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ repairId: string; filename: string }> }
) {
  const auth = await requirePermissionApi("repairs.view");
  if (isAuthResponse(auth)) return auth;

  const { repairId, filename } = await params;
  const repair = await prisma.repair.findUnique({
    where: { id: repairId },
    select: { id: true, tenantId: true },
  });
  if (!repair || !assertTenantOwnership(repair.tenantId, auth.tenantId)) {
    return fail("Photo not found", 404);
  }
  const file = await readRepairPhotoFile(repairId, filename);
  if (!file) return fail("Photo not found", 404);

  return new Response(new Uint8Array(file.buffer), {
    headers: {
      "Content-Type": file.mime,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
