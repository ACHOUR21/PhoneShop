// ============================================================
// Smart ERP Multi-Business Platform - Granular RBAC
// Supports 10 standard ERP roles + tenant-scoped Custom Roles
// while keeping full backward compatibility with legacy 5 roles.
// ============================================================

import type { Role } from "./constants";

export const PERMISSIONS = [
  "dashboard.view",
  "repairs.view",
  "repairs.create",
  "repairs.edit",
  "repairs.status",
  "repairs.delete",
  "customers.view",
  "customers.create",
  "customers.edit",
  "customers.delete",
  "sales.view",
  "sales.create",
  "sales.refund",
  "sales.approve",
  "sales.cancel",
  "inventory.view",
  "inventory.edit",
  "purchasing.view",
  "purchasing.manage",
  "expenses.view",
  "expenses.manage",
  "treasury.view",
  "treasury.manage",
  "profits.view",
  "debts.view",
  "reports.view",
  "reports.export",
  "reports.print",
  "ai.use",
  "users.manage",
  "roles.manage",
  "settings.manage",
  "notifications.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ERP_ROLES = [
  "SUPER_ADMIN",
  "OWNER",
  "BUSINESS_MANAGER",
  "BRANCH_MANAGER",
  "SALESPERSON",
  "CASHIER",
  "TECHNICIAN",
  "INVENTORY_MANAGER",
  "ACCOUNTANT",
  "VIEWER",
] as const;

export type ErpRole = (typeof ERP_ROLES)[number];

export const ALL_VALID_ROLES = [
  "ADMIN",
  "MANAGER",
  "TECHNICIAN",
  "CASHIER",
  "VIEWER",
  "SUPER_ADMIN",
  "OWNER",
  "BUSINESS_MANAGER",
  "BRANCH_MANAGER",
  "SALESPERSON",
  "INVENTORY_MANAGER",
  "ACCOUNTANT",
] as const;

const ALL: Permission[] = [...PERMISSIONS];

// Legacy 5-role map (kept exact length 5 for existing RBAC contract compatibility)
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  ADMIN: ALL,
  MANAGER: ALL.filter((p) => p !== "users.manage" && p !== "roles.manage" && p !== "settings.manage"),
  TECHNICIAN: [
    "dashboard.view",
    "repairs.view",
    "repairs.create",
    "repairs.edit",
    "repairs.status",
    "customers.view",
    "customers.create",
    "customers.edit",
    "inventory.view",
    "notifications.view",
  ],
  CASHIER: [
    "dashboard.view",
    "repairs.view",
    "customers.view",
    "customers.create",
    "customers.edit",
    "sales.view",
    "sales.create",
    "inventory.view",
    "expenses.view",
    "treasury.view",
    "debts.view",
    "reports.print",
    "notifications.view",
  ],
  VIEWER: ["dashboard.view", "repairs.view", "customers.view", "sales.view", "inventory.view", "notifications.view"],
};

// Full 10-role Smart ERP matrix
export const ERP_ROLE_PERMISSIONS: Record<ErpRole, Permission[]> = {
  SUPER_ADMIN: ALL,
  OWNER: ALL,
  BUSINESS_MANAGER: ALL.filter((p) => p !== "roles.manage" && p !== "settings.manage"),
  BRANCH_MANAGER: ALL.filter(
    (p) => p !== "users.manage" && p !== "roles.manage" && p !== "settings.manage",
  ),
  SALESPERSON: [
    "dashboard.view",
    "sales.view",
    "sales.create",
    "customers.view",
    "customers.create",
    "customers.edit",
    "inventory.view",
    "repairs.view",
    "reports.print",
    "notifications.view",
  ],
  CASHIER: ROLE_PERMISSIONS.CASHIER,
  TECHNICIAN: ROLE_PERMISSIONS.TECHNICIAN,
  INVENTORY_MANAGER: [
    "dashboard.view",
    "inventory.view",
    "inventory.edit",
    "purchasing.view",
    "purchasing.manage",
    "reports.view",
    "reports.export",
    "reports.print",
    "ai.use",
    "notifications.view",
  ],
  ACCOUNTANT: [
    "dashboard.view",
    "sales.view",
    "repairs.view",
    "customers.view",
    "inventory.view",
    "purchasing.view",
    "purchasing.manage",
    "expenses.view",
    "expenses.manage",
    "treasury.view",
    "treasury.manage",
    "profits.view",
    "debts.view",
    "reports.view",
    "reports.export",
    "reports.print",
    "ai.use",
    "notifications.view",
  ],
  VIEWER: ROLE_PERMISSIONS.VIEWER,
};

export function resolveRolePermissions(
  role: string | undefined | null,
  customPermissions?: string[] | null,
): Permission[] {
  if (Array.isArray(customPermissions) && customPermissions.length > 0) {
    return customPermissions.filter((p): p is Permission =>
      (PERMISSIONS as readonly string[]).includes(p),
    );
  }
  if (!role) return [];
  const legacy = ROLE_PERMISSIONS[role as Role];
  if (legacy) return legacy;
  const erp = ERP_ROLE_PERMISSIONS[role as ErpRole];
  return erp ?? [];
}

export function hasPermission(
  role: string | undefined | null,
  permission: Permission,
  customPermissions?: string[] | null,
): boolean {
  const perms = resolveRolePermissions(role, customPermissions);
  return perms.includes(permission);
}

export function hasAnyPermission(
  role: string | undefined | null,
  permissions: Permission[],
  customPermissions?: string[] | null,
): boolean {
  return permissions.some((p) => hasPermission(role, p, customPermissions));
}

export function hasAllPermissions(
  role: string | undefined | null,
  permissions: Permission[],
  customPermissions?: string[] | null,
): boolean {
  return permissions.every((p) => hasPermission(role, p, customPermissions));
}

// Route -> required permission mapping (used by layout guards)
export const ROUTE_PERMISSIONS: Record<string, Permission> = {
  "/dashboard": "dashboard.view",
  "/repairs": "repairs.view",
  "/customers": "customers.view",
  "/sales": "sales.view",
  "/inventory": "inventory.view",
  "/transfers": "inventory.view",
  "/trade-ins": "inventory.view",
  "/purchase-orders": "purchasing.view",
  "/suppliers": "purchasing.view",
  "/expenses": "expenses.view",
  "/treasury": "treasury.view",
  "/reports": "reports.view",
  "/ai-assistant": "ai.use",
  "/settings": "settings.manage",
  "/users": "users.manage",
  "/billing": "settings.manage",
  "/notifications": "notifications.view",
};

export function permissionForRoute(pathname: string): Permission | null {
  const match = Object.keys(ROUTE_PERMISSIONS)
    .sort((a, b) => b.length - a.length)
    .find((route) => pathname === route || pathname.startsWith(route + "/"));
  return match ? ROUTE_PERMISSIONS[match] : null;
}

export class ForbiddenError extends Error {
  status = 403;
  constructor(message = "Forbidden: insufficient permissions") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export function requirePermission(
  role: string | undefined | null,
  permission: Permission,
  customPermissions?: string[] | null,
): void {
  if (!hasPermission(role, permission, customPermissions)) {
    throw new ForbiddenError();
  }
}
