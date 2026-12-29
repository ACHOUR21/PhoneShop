// Server-side API helpers: session, tenant context, super-admin & RBAC enforcement

import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "./auth";
import { resolveEffectiveModules, type ErpModuleKey } from "./business-verticals";
import { prisma } from "./prisma";
import { hasPermission, type Permission } from "./rbac";

export interface AuthContext {
  userId: string;
  email: string;
  role: string;
  name: string;
  tenantId: string;
  isSuperAdmin: boolean;
  sessionId?: string | null;
  customPermissions?: string[] | null;
}

export async function requireAuth(): Promise<AuthContext | NextResponse> {
  const session = await getServerSession(authOptions);
  const user = session?.user as
    | {
        id?: string;
        email?: string;
        role?: string;
        name?: string;
        tenantId?: string;
        isSuperAdmin?: boolean;
        sessionId?: string | null;
      }
    | undefined;
  if (!user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return {
    userId: user.id,
    email: user.email ?? "",
    role: user.role ?? "VIEWER",
    name: user.name ?? "",
    tenantId: user.tenantId ?? "default-tenant",
    isSuperAdmin: Boolean(user.isSuperAdmin),
    sessionId: user.sessionId ?? null,
  };
}

async function loadUserCustomPermissions(userId: string, tenantId: string): Promise<string[] | null> {
  try {
    const dbUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { customRoleId: true },
    });
    if (!dbUser?.customRoleId) return null;
    const customRole = await prisma.customRole.findUnique({
      where: { id: String(dbUser.customRoleId) },
    });
    if (!customRole || customRole.tenantId !== tenantId) return null;
    const parsed = JSON.parse(String(customRole.permissionsJson || "[]"));
    return Array.isArray(parsed) ? parsed.map(String) : null;
  } catch {
    return null;
  }
}

export async function requirePermissionApi(permission: Permission): Promise<AuthContext | NextResponse> {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const customPerms = await loadUserCustomPermissions(auth.userId, auth.tenantId);
  auth.customPermissions = customPerms;
  if (!hasPermission(auth.role, permission, customPerms)) {
    return NextResponse.json({ error: "Forbidden: insufficient permissions" }, { status: 403 });
  }
  return auth;
}

export async function requireModuleApi(
  moduleKey: ErpModuleKey,
  permission?: Permission,
): Promise<AuthContext | NextResponse> {
  const auth = permission ? await requirePermissionApi(permission) : await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const [tenant, overrides] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: auth.tenantId } }),
    prisma.tenantModule.findMany({ where: { tenantId: auth.tenantId } }),
  ]);
  const enabled = resolveEffectiveModules(
    tenant?.businessTypeCode as string | undefined,
    tenant?.planCode as string | undefined,
    overrides as { moduleKey: string; enabled: boolean }[],
  );
  if (!enabled.includes(moduleKey)) {
    return NextResponse.json(
      { error: `الوحدة (${moduleKey}) غير مفعلة لهذا النشاط أو الباقة الحالية` },
      { status: 403 },
    );
  }
  return auth;
}

export async function requireSuperAdminApi(): Promise<AuthContext | NextResponse> {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  if (!auth.isSuperAdmin && auth.role !== "ADMIN" && auth.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Forbidden: super-admin access required" }, { status: 403 });
  }
  // Strict super-admin check when super-admins exist; fallback allows default-tenant ADMIN for bootstrap
  if (!auth.isSuperAdmin && auth.tenantId !== "default-tenant") {
    return NextResponse.json({ error: "Forbidden: super-admin access required" }, { status: 403 });
  }
  return auth;
}

export function isAuthResponse(value: AuthContext | NextResponse): value is NextResponse {
  return value instanceof NextResponse;
}

export function ok(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}
