import { NextRequest } from "next/server";
import { runErpAiQuery } from "@/lib/ai-analyst";
import { fail, isAuthResponse, ok, requireModuleApi } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const auth = await requireModuleApi("ai_assistant", "ai.use");
  if (isAuthResponse(auth)) return auth;

  const base = { tenantId: auth.tenantId, role: auth.role, customPermissions: auth.customPermissions };
  const [deadStock, reorder, anomalies, financial, history] = await Promise.all([
    runErpAiQuery({ ...base, prompt: "dead stock" }),
    runErpAiQuery({ ...base, prompt: "reorder" }),
    runErpAiQuery({ ...base, prompt: "anomalies" }),
    runErpAiQuery({ ...base, prompt: "financial summary" }),
    prisma.aiQueryLog.findMany({
      where: { tenantId: auth.tenantId, userId: auth.userId },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
  ]);

  return ok({
    insights: { deadStock, reorder, anomalies, financial },
    history,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireModuleApi("ai_assistant", "ai.use");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const prompt = String(body?.prompt ?? "").trim();
    if (prompt.length < 2) return fail("يرجى كتابة سؤال واضح", 422);

    const result = await runErpAiQuery({
      tenantId: auth.tenantId,
      role: auth.role,
      customPermissions: auth.customPermissions,
      prompt,
    });

    await prisma.aiQueryLog.create({
      data: {
        tenantId: auth.tenantId,
        userId: auth.userId,
        prompt: prompt.slice(0, 500),
        intent: result.intent,
        responseSummary: result.answer.slice(0, 500),
      },
    });

    return ok({ result });
  } catch (e) {
    console.error("ai ask error", e);
    return fail("تعذر تنفيذ التحليل الذكي", 500);
  }
}
