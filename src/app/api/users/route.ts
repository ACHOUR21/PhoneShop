import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireAuth, requirePermissionApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { ALL_VALID_ROLES } from "@/lib/rbac";
import { assertTenantOwnership, assertTenantQuota } from "@/lib/tenant";

// GET ?basic=1 → any authenticated user gets id/name/role (for assignment dropdowns)
// GET (full) / POST → users.manage only
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  if (searchParams.get("basic") === "1") {
    const auth = await requireAuth();
    if (isAuthResponse(auth)) return auth;
    const users = await prisma.user.findMany({
      where: { tenantId: auth.tenantId, active: true },
      select: { id: true, name: true, role: true, branch: true },
      orderBy: { name: "asc" },
    });
    return ok({ users });
  }

  const auth = await requirePermissionApi("users.manage");
  if (isAuthResponse(auth)) return auth;
  const users = await prisma.user.findMany({
    where: { tenantId: auth.tenantId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      customRoleId: true,
      branch: true,
      active: true,
      twoFactorEnabled: true,
      commissionRate: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });
  return ok({ users });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermissionApi("users.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const quota = await assertTenantQuota(auth.tenantId, "user");
    if (!quota.allowed) return fail(quota.message, 403);

    const body = await req.json();
    const { name, email, password, role, customRoleId, branch, commissionRate } = body;
    if (!name || !email || !password) return fail("Name, email and password are required", 422);
    const existing = await prisma.user.findUnique({ where: { email: String(email).toLowerCase() } });
    if (existing) return fail("Email already in use", 409);

    let resolvedCustomRoleId: string | null = null;
    if (typeof customRoleId === "string" && customRoleId.trim()) {
      const cr = await prisma.customRole.findUnique({ where: { id: customRoleId.trim() } });
      if (!cr || !assertTenantOwnership(cr.tenantId, auth.tenantId)) {
        return fail("الدور المخصص غير موجود", 404);
      }
      resolvedCustomRoleId = cr.id;
    }

    const validRoles = (ALL_VALID_ROLES as readonly string[]).filter((r) => r !== "SUPER_ADMIN");
    const branchVal = typeof branch === "string" && branch.trim() ? branch.trim().slice(0, 60) : null;
    const user = await prisma.user.create({
      data: {
        tenantId: auth.tenantId,
        name: String(name),
        email: String(email).toLowerCase(),
        password: await bcrypt.hash(String(password), 10),
        role: validRoles.includes(role) ? role : "CASHIER",
        customRoleId: resolvedCustomRoleId,
        branch: branchVal,
        commissionRate: Math.min(100, Math.max(0, Number(commissionRate) || 0)),
      },
      select: { id: true, name: true, email: true, role: true, customRoleId: true, branch: true, commissionRate: true },
    });
    return ok({ user }, 201);
  } catch (e) {
    console.error("create user error", e);
    return fail("Failed to create user", 500);
  }
}
