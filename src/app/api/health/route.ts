import { fail, ok } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const dbOk = prisma.ping();
    if (!dbOk) return fail("Database unreachable", 503);
    return ok({
      ok: true,
      db: "ok",
      app: "PhoneShop Pro",
      version: "0.3.0",
      time: new Date().toISOString(),
    });
  } catch (e) {
    console.error("[health] db check failed:", e);
    return fail("Database health check failed", 503);
  }
}
