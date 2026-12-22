import { NextRequest } from "next/server";
import { fail, isAuthResponse, ok, requireAuth, requirePermissionApi } from "@/lib/api-helpers";
import { logAudit } from "@/lib/audit";
import { getShopSettings, saveShopSettings, SETTING_KEYS, type ShopSettings } from "@/lib/settings";

export async function GET() {
  const auth = await requireAuth();
  if (isAuthResponse(auth)) return auth;
  const settings = await getShopSettings();
  return ok({ settings });
}

export async function PATCH(req: NextRequest) {
  const auth = await requirePermissionApi("settings.manage");
  if (isAuthResponse(auth)) return auth;

  try {
    const body = await req.json();
    const partial: Partial<ShopSettings> = {};
    for (const key of SETTING_KEYS) {
      if (body[key] !== undefined) {
        partial[key] = String(body[key]);
      }
    }
    const settings = await saveShopSettings(partial);
    await logAudit({
      userId: auth.userId,
      action: "settings.updated",
      entity: "setting",
      details: partial as Record<string, unknown>,
    });
    return ok({ settings });
  } catch (e) {
    console.error("save settings error", e);
    return fail("Failed to save settings", 500);
  }
}
