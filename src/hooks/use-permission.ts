"use client";

import { useSession } from "next-auth/react";
import { hasAllPermissions, hasAnyPermission, hasPermission, type Permission } from "@/lib/rbac";

export function useRole(): string {
  const { data: session } = useSession();
  return (session?.user as { role?: string } | undefined)?.role ?? "VIEWER";
}

export function usePermission(permission: Permission): boolean {
  const role = useRole();
  return hasPermission(role, permission);
}

export function useAnyPermission(permissions: Permission[]): boolean {
  const role = useRole();
  return hasAnyPermission(role, permissions);
}

export function useAllPermissions(permissions: Permission[]): boolean {
  const role = useRole();
  return hasAllPermissions(role, permissions);
}
