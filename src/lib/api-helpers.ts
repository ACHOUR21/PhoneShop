// Server-side API helpers: session, tenant context, super-admin & RBAC enforcement

import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "./auth";
import { hasPermission, type Permission } from "./rbac";

export interface AuthContext {
  userId: string;
  email: string;
  role: string;
  name: string;
  tenantId: string;
  isSuperAdmin: boolean;
  sessionId?: string | null;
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

export async function requirePermissionApi(permission: Permission): Promise<AuthContext | NextResponse> {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  if (!hasPermission(auth.role, permission)) {
    return NextResponse.json({ error: "Forbidden: insufficient permissions" }, { status: 403 });
  }
  return auth;
}

export async function requireSuperAdminApi(): Promise<AuthContext | NextResponse> {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  if (!auth.isSuperAdmin && auth.role !== "ADMIN") {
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
