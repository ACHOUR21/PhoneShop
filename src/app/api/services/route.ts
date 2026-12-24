import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { DEVICE_TYPES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { assertTenantOwnership } from "@/lib/tenant";

const serviceSchema = z.object({
  name: z.string().min(2).max(200),
  deviceType: z.enum(DEVICE_TYPES as unknown as [string, ...string[]]).default("phone"),
  defaultPrice: z.coerce.number().min(0).default(0),
  defaultWarrantyDays: z.coerce.number().int().min(0).max(3650).default(30),
  estimatedMinutes: z.coerce.number().int().min(5).max(10000).default(60),
});

export async function GET() {
  const auth = await requirePermissionApi("repairs.view");
  if (isAuthResponse(auth)) return auth;

  const services = await prisma.repairService.findMany({
    where: { tenantId: auth.tenantId, active: true },
    orderBy: { name: "asc" },
  });
  return ok({ data: services });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const parsed = serviceSchema.safeParse(body);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input", 422);

    const service = await prisma.repairService.create({
      data: {
        ...parsed.data,
        tenantId: auth.tenantId,
      },
    });
    return ok({ service }, 201);
  } catch (e) {
    console.error("create repair service error", e);
    return fail("Failed to create service preset", 500);
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requirePermissionApi("repairs.edit");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return fail("id required", 422);

  try {
    const existing = await prisma.repairService.findUnique({ where: { id } });
    if (!existing || !assertTenantOwnership(existing.tenantId, auth.tenantId)) {
      return fail("Service not found", 404);
    }
    await prisma.repairService.delete({ where: { id } });
    return ok({ deleted: true });
  } catch {
    return fail("Failed to delete service", 500);
  }
}
