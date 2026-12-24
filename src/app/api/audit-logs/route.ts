import { NextRequest } from "next/server";
import { isAuthResponse, ok, requirePermissionApi } from "@/lib/api-helpers";
import { toCSV } from "@/lib/csv";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const auth = await requirePermissionApi("users.manage");
  if (isAuthResponse(auth)) return auth;

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit")) || 25));
  const entity = (searchParams.get("entity") ?? "").trim();
  const search = (searchParams.get("search") ?? "").trim();
  const from = (searchParams.get("from") ?? "").trim();
  const to = (searchParams.get("to") ?? "").trim();
  const format = (searchParams.get("format") ?? "").trim();

  const where: Record<string, unknown> = {};
  if (!auth.isSuperAdmin) {
    where.tenantId = auth.tenantId;
  }
  if (entity) where.entity = entity;
  if (search) {
    where.OR = [
      { action: { contains: search } },
      { entity: { contains: search } },
      { details: { contains: search } },
      { user: { name: { contains: search } } },
    ];
  }
  if (from || to) {
    const range: Record<string, Date> = {};
    if (from) range.gte = new Date(from);
    if (to) {
      const end = new Date(to);
      end.setHours(23, 59, 59, 999);
      range.lte = end;
    }
    where.createdAt = range;
  }

  if (format === "csv") {
    const rows = await prisma.auditLog.findMany({
      where,
      include: { user: { select: { name: true, email: true, role: true } } },
      orderBy: { createdAt: "desc" },
      take: 5000,
    });
    const csv = toCSV(
      rows.map((l) => ({
        date: new Date(l.createdAt).toISOString(),
        user: l.user?.name ?? "System",
        email: l.user?.email ?? "",
        action: l.action,
        entity: l.entity,
        entityId: l.entityId ?? "",
        details: l.details ?? "",
        ip: l.ip ?? "",
      }))
    );
    const dateStr = new Date().toISOString().slice(0, 10);
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="phoneshop-audit-logs-${dateStr}.csv"`,
      },
    });
  }

  const [total, logs] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: { user: { select: { name: true, email: true, role: true } } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return ok({ data: logs, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
}
