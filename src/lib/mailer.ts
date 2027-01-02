// ============================================================
// Smart ERP Multi-Business Platform — Honest Optional Email Dispatcher
// Supports Resend API (RESEND_API_KEY) or SMTP Webhook (SMTP_WEBHOOK_URL).
// Strictly obeys Master Prompt §13: NEVER fakes success when unconfigured
// or when the upstream mail provider rejects the request.
// ============================================================

export interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
}

export interface EmailDispatchResult {
  ok: boolean;
  configured: boolean;
  provider?: "resend" | "webhook";
  messageId?: string;
  error?: string;
}

export function isMailerConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY || process.env.SMTP_WEBHOOK_URL);
}

export function getMailerConfigStatus(): { configured: boolean; provider: "resend" | "webhook" | null } {
  if (process.env.RESEND_API_KEY) return { configured: true, provider: "resend" };
  if (process.env.SMTP_WEBHOOK_URL) return { configured: true, provider: "webhook" };
  return { configured: false, provider: null };
}

export async function sendEmail(payload: EmailPayload): Promise<EmailDispatchResult> {
  const to = String(payload.to ?? "").trim();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return {
      ok: false,
      configured: isMailerConfigured(),
      error: "عنوان البريد الإلكتروني غير صالح",
    };
  }

  const from = process.env.SMTP_FROM || process.env.MAIL_FROM || "no-reply@phoneshop.local";

  if (process.env.RESEND_API_KEY) {
    try {
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject: payload.subject,
          html: payload.html,
          ...(payload.replyTo ? { reply_to: payload.replyTo } : {}),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!resp.ok || !data.id) {
        return {
          ok: false,
          configured: true,
          provider: "resend",
          error: data.message || `فشل الإرسال من مزود البريد (HTTP ${resp.status})`,
        };
      }
      return { ok: true, configured: true, provider: "resend", messageId: data.id };
    } catch (err) {
      return {
        ok: false,
        configured: true,
        provider: "resend",
        error: err instanceof Error ? err.message : "تعذر الاتصال بمزود البريد الإلكتروني",
      };
    }
  }

  if (process.env.SMTP_WEBHOOK_URL) {
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (process.env.SMTP_WEBHOOK_SECRET) {
        headers["Authorization"] = `Bearer ${process.env.SMTP_WEBHOOK_SECRET}`;
      }
      const resp = await fetch(process.env.SMTP_WEBHOOK_URL, {
        method: "POST",
        headers,
        body: JSON.stringify({ from, to, subject: payload.subject, html: payload.html }),
      });
      const data = (await resp.json().catch(() => ({}))) as { id?: string; messageId?: string; error?: string };
      if (!resp.ok) {
        return {
          ok: false,
          configured: true,
          provider: "webhook",
          error: data.error || `فشل بوابة البريد (HTTP ${resp.status})`,
        };
      }
      return { ok: true, configured: true, provider: "webhook", messageId: data.id || data.messageId || "accepted" };
    } catch (err) {
      return {
        ok: false,
        configured: true,
        provider: "webhook",
        error: err instanceof Error ? err.message : "تعذر الاتصال ببوابة البريد الإلكتروني",
      };
    }
  }

  return {
    ok: false,
    configured: false,
    error: "لم يتم ضبط إعدادات البريد الإلكتروني (RESEND_API_KEY أو SMTP_WEBHOOK_URL) في خادم المنصة بعد.",
  };
}
