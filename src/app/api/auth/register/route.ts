import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { getSetting } from "@/lib/settings";
import { registerSchema } from "@/lib/validators";

export async function POST(req: NextRequest) {
  try {
    const ip = clientIpFromHeaders(req.headers);
    const rl = checkRateLimit(`register:${ip}`, 5, 15 * 60 * 1000);
    if (!rl.allowed) {
      return fail("Too many registration attempts. Please try again later.", 429);
    }

    const body = await req.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Invalid input", 422);
    }
    const { name, email, password, phone } = parsed.data;
    const normalizedEmail = email.toLowerCase().trim();

    const userCount = await prisma.user.count();
    const allowPublic =
      process.env.ALLOW_PUBLIC_REGISTRATION === "true" ||
      (await getSetting("allow_public_registration")) === "true";

    // Only allow open registration when DB has 0 users (first admin setup) or when explicitly enabled by admin
    if (userCount > 0 && !allowPublic) {
      return fail("Public registration is disabled. Ask an administrator to create your account.", 403);
    }

    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) return fail("Email already registered", 409);

    const hashed = await bcrypt.hash(password, 10);
    const isFirstUser = userCount === 0;
    const user = await prisma.user.create({
      data: {
        name,
        email: normalizedEmail,
        password: hashed,
        phone: phone || null,
        role: isFirstUser ? "ADMIN" : "VIEWER",
        // Non-initial self-registered users require admin activation before accessing shop data
        active: isFirstUser,
      },
      select: { id: true, name: true, email: true, role: true, active: true },
    });

    await logAudit({
      userId: user.id,
      action: "auth.register",
      entity: "user",
      entityId: user.id,
      details: { role: user.role, active: user.active },
      ip,
    });

    return ok({ user, pendingApproval: !isFirstUser }, 201);
  } catch (e) {
    console.error("register error", e);
    return fail("Registration failed", 500);
  }
}
